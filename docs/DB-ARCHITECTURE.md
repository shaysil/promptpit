# PromptPit database architecture

| | |
|---|---|
| Status | Describes the database as built, 2026-12-14 (migrations `0000`–`0006`, branch `phase-1`) |
| Source of truth | `api/_db/schema.ts` (tables), `drizzle/*.sql` (applied DDL), `api/_data/repos/*` (how rows change) |
| Related | SPEC §8.3–§8.8; `docs/superpowers/specs/2026-12-04-shared-database-design.md` (why a shared DB), `2026-12-11-images-and-mentions-design.md` (IM-spec), `2026-12-11-realtime-and-chat-design.md` (RC-spec) |

This document explains how the data is stored and why. When it and the code disagree, the code wins; update this file in the same commit as the schema change.

## 1. Overview

```
 browser (src/data/ only)          ── HTTP ──>   api/data/index.ts, api/auth/index.ts
                                                   │ session check, zod validation, Origin check
                                                   ▼
                                                 api/_data/routes/*  ──>  api/_data/repos/*  (domain rules in transactions)
                                                                              │ Drizzle (node-postgres Pool)
                                                                              ▼
                                         Postgres 18 ── local: Docker `db`   │  production: Neon (pooled URL)
                                                                              │
                                         S3 (image bytes, `media/<id>`) ◄─────┘  only ids and metadata live in Postgres
                                         (BLOB_STORE=db: the bytes go to `media_blobs` instead, §4.7)
                                         Realtime hub ◄── Outbox, flushed after COMMIT
```

- **One database, one schema (`public`).** Better Auth's tables and the app's tables live side by side; app tables reference `user.id`.
- **The server owns every rule.** Counters, cascades, alert grouping, the friend-request state machine and permissions are applied in `api/_data/repos/*` inside a transaction. The browser never writes rows directly (SPEC §8.3).
- **Drizzle is a query builder, not the migration runner.** `drizzle-kit generate` writes SQL; our own `migrateDb` applies it (§7).

## 2. Environments

| Environment | Database | URL source | Who migrates |
|---|---|---|---|
| Local dev | `promptpit` in the Docker container `db` (postgres:18-alpine, 512 MB, `fsync=off`) | `DATABASE_URL` default | developer, `npm run db:migrate` |
| e2e | `promptpit_e2e` in the same container, reset by every run | `.env.e2e` | the e2e setup |
| Tests (`db` Vitest project) | `pp_test_<runId>_*`, cloned per call from the template `pp_test_tpl_<runId>` | `createTestDb()` (`api/_test/`) | the global setup migrates the template once |
| Production | Neon free, Frankfurt | Render: `DATABASE_URL` (pooled). Owner only: `DATABASE_URL_UNPOOLED` (direct) | owner, `db:migrate -- --remote` after each schema change; builds never migrate |

Guards that keep the environments apart:
- `getDb()` throws under Vitest; code under test takes an injected `Db` (`api/_db/client.ts`).
- The test process and `npm run dev` refuse a non-local `DATABASE_URL` (dev allows it only with `PP_ALLOW_REMOTE_DB=1`).
- Dev routes (`/api/data/dev/*`) answer 404 unless the server runs locally against a local database.

## 3. Conventions

| Topic | Rule |
|---|---|
| Ids | `text`. ULIDs for real rows (`shared/domain/ids.ts`), fixed readable strings for seed rows (`u-maya`, `p-01`). ULIDs are time-ordered, so messages use the id as the paging cursor. |
| Time | `timestamptz` everywhere. Chat timestamps are stamped from one JS `Date` (never SQL `now()`), so Postgres compares the same milliseconds that `shared/rules/chat.ts` compares. |
| Enumerations | `text` + a `CHECK (... in (...))` constraint, not Postgres enums (`ALTER TYPE ... ADD VALUE` cannot run in the migration transaction). |
| Limits | Length and count limits that the UI also enforces come from `shared/rules/*` constants (`MEDIA_LIMITS`, `CHAT_LIMITS`) and are baked into `CHECK` constraints. |
| Seed rows | Every content table has `is_seed boolean not null default false`. A seed person is a `profiles` row with `is_seed = true` (Better Auth's `user` has no flag). |
| Deletes | Hard deletes with `ON DELETE CASCADE` from `user` and `posts` downward; the exceptions are listed in §5. Chat messages are soft-deleted (`deleted_at`). |
| `updated_at` | Auto-updated only on Better Auth tables. App tables set their times explicitly (marking an alert read must not move it in the list). |
| Naming | snake_case tables and columns, indexes `<table>_<cols>_idx`, checks `<table>_<rule>`. |

## 4. Tables

### 4.1 Entity-relationship diagram

```mermaid
erDiagram
  user ||--o{ session : has
  user ||--o{ account : has
  user ||--|| profiles : "1:1"
  user ||--o| alert_prefs : "1:1"
  user ||--o{ media : owns
  profiles }o--o| media : "avatar_media_id"
  user ||--o{ posts : writes
  posts ||--o{ comments : has
  posts ||--o{ likes : has
  posts ||--o{ post_images : has
  media ||--o| post_images : "used once"
  user ||--o{ friend_requests : "from / to"
  user ||--o{ friendships : "user_a / user_b"
  user ||--o{ notifications : receives
  posts ||--o{ notifications : about
  comments ||--o{ notifications : about
  friend_requests ||--o{ notifications : about
  user ||--o{ mentions : "is mentioned"
  conversations ||--o{ conversation_members : "membership periods"
  user ||--o{ conversation_members : joins
  conversations ||--o{ messages : contains
  messages ||--o{ message_images : has
  media ||--o| message_images : "used once"
  conversations ||--o{ notifications : about
  messages ||--o{ notifications : about
```

### 4.2 Auth (Better Auth 1.7.x, with the `admin()` plugin)

| Table | Purpose | Notes |
|---|---|---|
| `user` | account identity: name, email (unique), `role`, `banned`, `ban_reason`, `ban_expires` | never returned to other members (no email in the public `User`) |
| `session` | session tokens | `token` unique; cascade from `user`; `impersonated_by` from the admin plugin |
| `account` | one row per sign-in method (password, GitHub, Google) | `password` holds Better Auth's hash; OAuth tokens are never sent to the browser |
| `verification` | short-lived verification values | index on `identifier` |
| `rate_limit` | Better Auth's sign-in / sign-up rate limit buckets | `key` unique |

Column names follow Better Auth's field names exactly; re-check them with its CLI on every Better Auth upgrade.

### 4.3 People and social graph

| Table | Key | Purpose and rules |
|---|---|---|
| `profiles` | `user_id` (PK, FK `user`) | public profile: `handle` (unique, `CHECK` lowercase), `bio`, `github_username`, `website`, `locale` (`en`/`he`), `show_online`, `onboarded_at`, `avatar_media_id` (FK `media`, `SET NULL`). The profile row is also the **per-person lock** (`lockPerson`). |
| `alert_prefs` | `user_id` | one boolean per alert type; a missing row means all on |
| `friend_requests` | `id` | `status` ∈ pending / accepted / declined / cancelled. A partial unique index allows **one pending request per (from, to)**; history rows stay. |
| `friendships` | (`user_a`, `user_b`) | one row per pair, `CHECK user_a < user_b` with `COLLATE "C"` (the same byte order as `pairOf` in `shared/rules/friends.ts`); second index on `user_b` for "my friends" from either side |

### 4.4 Content

| Table | Key | Purpose and rules |
|---|---|---|
| `posts` | `id` | `type` ∈ text / video / link / prompt / image; `caption`; `body jsonb` = the type-specific part of `PostBody` minus `type` and `images` (`PostBodyJson`); `has_repo` (denormalized filter); `like_count`, `comment_count` (server-maintained, `CHECK >= 0`); `edited_at` |
| `comments` | `id` | `body` text; cascade from the post and the author |
| `likes` | (`post_id`, `user_id`) | the PK makes liking idempotent (`ON CONFLICT DO NOTHING`) |
| `post_images` | (`post_id`, `position`) | position `0 .. maxImages-1`, `alt` length check; `media_id` unique (one image on one post only) |
| `mentions` | (`source_type`, `source_id`, `user_id`) | who a post, comment or message mentions (`<@USER_ID>` tokens). No FK on `source_id` (it points at three tables); `sweepMentions` cleans up. Edits diff against it so only newly added people are alerted. |

Why `jsonb` for the post body: the four post shapes differ (video ids, link preview, repo snapshot, prompt/output), are always read whole with the post, and are validated by zod in `shared/` on the way in and out (`api/_db/mappers.ts`). Columns that queries filter on (`type`, `has_repo`, `author_id`, `created_at`) are real columns.

### 4.5 Alerts

| Table | Key | Purpose and rules |
|---|---|---|
| `notifications` | `id` | `type` ∈ like / comment / friend_request / friend_accept / friend_post / mention; `actor_ids text[]` (newest first); optional FKs to `post`, `request`, `comment`, `conversation`, `message` (all cascade, so an alert disappears with its subject); `group_key`; `updated_at` = latest activity; `read_at` |

Grouping (SPEC §6.10, `shared/rules/notifications.ts`): likes and comments on one post share `group_key = '<type>:<postId>'`. A partial unique index on (`recipient_id`, `group_key`) **where unread** guarantees at most one open group; a new actor is moved to the front of `actor_ids` and `updated_at` moves (`addActor`). Once read, the next event starts a new row. Unlike / comment delete removes the actor (`removeActor`, `retract`).

### 4.6 Chat (RC-spec)

| Table | Key | Purpose and rules |
|---|---|---|
| `conversations` | `id` | `kind` direct / group. `CHECK conversations_shape`: a direct one has `direct_key` (`minId:maxId`, unique) and no name; a group has a name (1..`nameMax`) and no key. `created_by` is `SET NULL` when that account goes. `last_message_at` orders the list. |
| `conversation_members` | `id` | **one row per membership period**: leaving sets `left_at`, rejoining inserts a new row. Partial unique index: one open period per (conversation, user). `last_read_message_id` is a ULID cursor (no FK). `role` owner / member, `muted`. |
| `messages` | `id` (ULID) | `author_id` `SET NULL` (system lines and deleted accounts); `client_id` + unique (`author_id`, `client_id`) makes a send retry idempotent; `body`, `code_text`/`code_label`, `shared_post_id` (no FK: a deleted post shows "no longer available"), `system jsonb`; `CHECK` that a system line has no content; soft delete via `deleted_at` |
| `message_images` | (`message_id`, `position`) | as `post_images`, `media_id` unique |

Visibility: a message is visible to a person when its `created_at` lies in one of their periods (`joined_at <= t < left_at`). The SQL `EXISTS` in `api/_data/repos/chat.ts` mirrors `visibleIn` in `shared/rules/chat.ts`, and `chat.db.test.ts` runs one table of cases against both. Filtering happens in the paging query, never in JavaScript afterwards.

### 4.7 Media (IM-spec)

| Table | Key | Purpose and rules |
|---|---|---|
| `media` | `id` | metadata only; bytes are in the blob store at `media/<id>` (S3, or `media_blobs`; thumbnails by a Lambda, none under `BLOB_STORE=db`). `kind` post / avatar / message, `mime` webp / gif, size checks, `status` pending → ready, `thumb` unknown → ready / none, `attached_at` (null = unattached, swept after 24 h) |
| `media_uploads` | `id` | append-only ledger of accepted upload tickets, **no FK on purpose**: it outlives the media row and the person, so the cohort's monthly cap holds even for discarded uploads. Rows older than 40 days are pruned on insert. |

| `media_blobs` | `key` | the file bytes (`bytea`) of every object, **only under `BLOB_STORE=db`** (the free-for-good second store, `DbBlobStore`, IM.24); empty under S3. One row per object key (`uploads/<id>`, `media/<id>`, `thumbs/<id>.webp`) with `content_type` and `state` (S3's `state` tag as a column; `CHECK` attached / unattached). No foreign keys: like S3 it knows keys, not media rows, so `media:orphans` and `media:export` work by key. Only `api/_lib/db-blob-store.ts` reads `body`; unattached rows older than 24 h are swept when an upload is presigned. The cohort cap is 350 MB (`DB_STORE_TOTAL_CAP`) because Neon free holds 0.5 GB. Index `media_blobs_state_created_at_idx` serves the sweep. |

Upload flow: ticket inserts a `pending` row → browser posts to `uploads/<id>` with a presigned POST → `complete` checks the object, copies it to `media/<id>` (an ETag-guarded copy), sets `ready` → a post / avatar / message attaches it (`attached_at`). `post_images.media_id` and `message_images.media_id` cascade from `media` because deleting a person removes their posts and media in one statement, and Postgres fires the two cascades in no fixed order.

### 4.8 Bookkeeping

| Table | Purpose |
|---|---|
| `app_meta` | key/value; holds `seed_version` (`api/_db/seed/version.ts`) so a deployed database knows whether the seed needs a refresh |
| `_migrations` | created by `migrateDb`: applied file name, content hash, time. Not in `schema.ts`. |

## 5. Delete behaviour

| When this goes | Cascades | Kept / set null |
|---|---|---|
| a `user` | sessions, accounts, profile, prefs, media (→ post/message images), posts (→ comments, likes, images, alerts), their comments and likes, requests, friendships, alerts, mentions, membership periods | `conversations.created_by` and `messages.author_id` → null (the conversation lives on for others); `media_uploads` rows stay |
| a `post` | comments, likes, `post_images`, alerts about it | `messages.shared_post_id` stays (dangling by design); `mentions` swept by code |
| a `comment` | alerts about it | `posts.comment_count` recounted by code in the same transaction |
| a `media` row | its `post_images` / `message_images` row | `profiles.avatar_media_id` → null. The stored files (S3 objects or `media_blobs` rows) are not cascaded: code deletes them after the commit, and a failed delete or an account delete leaves them for `npm run media:orphans` (S3 only) |
| a `conversation` | members, messages (→ images), alerts | — |

Cascades do not touch counters. Any code path that deletes likes or comments indirectly (for example `unseed`) recounts the affected posts in the same transaction.

## 6. Concurrency and integrity

- **Every multi-row change is one transaction** (like + counter + alert; post delete + media; friend accept + friendship + alerts).
- **Counters are recounted, not incremented.** `recountLikes` / `recountComments` set the column from `count(*)` while the post row is locked (`lockPost`, `FOR NO KEY UPDATE`, which does not block other writers' FK checks). The counter always equals the rows.
- **Fixed lock order, to rule out deadlocks** (`api/_data/repos/locks.ts`, `friends.ts`, `media.ts`):
  1. person (`lockPerson`, the `profiles` row) before post (`lockPost`);
  2. two people in `pairOf` order (friend actions, crossing requests);
  3. a person's media rows in id order, one statement (`lockMedia`), with a 3 s `lock_timeout` that becomes a retryable `conflict`.
- **Rate limits are counted under the person lock**, so two tabs cannot both slip under the limit (`RATE` in `events.ts`: posts 10 / 10 min, comments 30 / 10 min, friend requests 20 / 10 min, messages 60 / min, uploads 30 / 10 min).
- **Idempotency in the schema:** the `likes` PK, the pending-request partial index, the unread-group partial index, the active-membership partial index and (`author_id`, `client_id`) on messages. Retries and double taps converge instead of duplicating.
- **Realtime after commit only.** Repositories collect events in an `Outbox` during the transaction and `flushOutbox` publishes them after `COMMIT`, so a rollback publishes nothing (`api/_realtime/publisher.ts`).
- **Neon pooler (PgBouncer, transaction mode):** app code avoids session state: no `SET` (use `SET LOCAL` inside a transaction), no `LISTEN`/`NOTIFY`, no SQL `PREPARE`, no session advisory locks. The migrator uses a transaction-scoped advisory lock on the direct URL.

## 7. Indexes and the queries they serve

| Query | Index |
|---|---|
| Home feed, newest first, keyset cursor `(created_at, id) < (…)` | `posts_created_at_id_idx (created_at desc, id desc)` |
| A profile's posts | `posts_author_created_at_idx` |
| Feed filter by type | `posts_type_idx` |
| Comments of a post in order; a person's recent comments (rate limit) | `comments_post_created_at_idx`, `comments_author_created_at_idx` |
| Posts a person liked | `likes_user_id_idx` (PK covers per-post) |
| Incoming requests | `friend_requests_to_status_idx` |
| Friends from either side | PK (`user_a`, …) + `friendships_user_b_idx` |
| Alerts list; open group lookup | `notifications_recipient_updated_at_idx`; `notifications_unread_group_idx` |
| Who is mentioned where | `mentions_user_id_idx` |
| My conversations; members of one | `conversation_members_user_left_idx`; `conversation_members_conversation_user_idx` |
| Message page by ULID | `messages_conversation_id_idx (conversation_id, id desc)` |
| Upload quota and cleanup | `media_owner_attached_idx`, `media_uploads_*_created_at_idx` |
| Sessions / accounts by user | `session_user_id_idx`, `account_user_id_idx` |

The feed cursor carries `created_at` at microsecond precision (`to_char(... 'US')`), so it equals the stored value exactly.

## 8. Migrations

1. Edit `api/_db/schema.ts`.
2. `npm run db:generate -- --name short_snake_name` writes `drizzle/NNNN_short_snake_name.sql` and `drizzle/meta/`.
3. Review the SQL, then `npm run db:migrate` (local). The owner runs `-- --remote` for Neon.

`migrateDb` (`api/_db/migrate.ts`) rules:
- All pending files and the `_migrations` rows commit or roll back as **one transaction**; no `BEGIN`/`COMMIT` in a file.
- Not supported yet: `CREATE INDEX CONCURRENTLY`, `VACUUM`, `CREATE DATABASE`, `ALTER TYPE ... ADD VALUE` plus a use of the value.
- Errors: a badly named file, an applied file that was edited (SHA-256, CRLF normalized) or deleted, a new file that sorts before an applied one.
- `api/_db/generate.test.ts` fails `npm run check` when `schema.ts` has no matching migration.
- Never edit an applied migration or hand-edit `drizzle/meta/`.

History:

| File | Change |
|---|---|
| `0000_app_meta` | `app_meta` |
| `0001_schema_core` | Better Auth tables, profiles, posts, comments, likes, friends, notifications, alert prefs |
| `0002_comments_author_idx` | index for the per-person comment rate limit |
| `0003_media_and_mentions` | `media`, `media_uploads`, `post_images`, `mentions`, avatar column, `image` post type, `mention` alerts |
| `0004_chat` | conversations, members, messages, message images, chat links on notifications, `show_online` |
| `0005_chat_no_time_defaults` | drop SQL defaults on chat times (stamped from JS) |
| `0006_media_blobs` | `media_blobs` (file bytes for `BLOB_STORE=db`) |

## 9. Seed data

- `npm run db:seed` (idempotent, `api/_db/seed/`) inserts ~16 people, ~36 posts of every type in both languages, likes, comments, friendships, demo requests and alerts, and, when the S3 settings are in the environment, writes the small seed images (`api/_db/seed/media/`) to the bucket and adds six image posts, three avatars and mentions (`media` rows with `is_seed`, `ready`, `thumb = 'ready'`, attached); every row has `is_seed = true` and fixed ids.
- The **welcome package** (`seed/welcome.ts`) gives each new account a few seed friends and one pending request, also flagged `is_seed`.
- `npm run db:unseed` (`api/_db/unseed.ts`) deletes all seed rows and seed people in one transaction, lets the FKs cascade, recounts real posts that lost seed likes or comments, sweeps mentions and repairs conversations left without an owner.
- `app_meta.seed_version` tells a deployed database when the seed content changed.

## 10. Testing

- `*.db.test.ts` (Vitest project `db`) run against a fresh clone of a migrated template per `createTestDb()` call; teardown drops only that run's databases, so parallel runs are safe.
- `api/_db/schema.db.test.ts` checks the constraints themselves (checks, partial uniques, cascades).
- Rules that exist both in SQL and in `shared/rules/` (chat visibility, unread) are tested against one shared table of cases.
- Pure rules need no database (`server` project).

## 11. Known limits and next steps

- Every content row is hard-deleted except chat messages; there is no audit trail or undo.
- `mentions.source_id` and `messages.shared_post_id` have no FK; cleanup relies on code (`sweepMentions`) and the UI's "no longer available" state.
- File bytes are outside the foreign keys: deleting a person cascades their `media` rows but not their files, so stray files wait for `npm run media:orphans`. Under `BLOB_STORE=db` the bytes sit in Neon (`media_blobs`, capped at 350 MB), which counts against the free plan's 0.5 GB.
- Counters are recounted under a row lock; this serializes writers of one post, which is fine at cohort scale (tens of users) but would need a different scheme at large scale.
- The migrator has no non-transactional escape hatch; add one when a migration needs `CREATE INDEX CONCURRENTLY`.
- No read replicas, no partitioning, no full-text search index yet.
