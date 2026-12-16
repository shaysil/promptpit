# Shared database and basic sign-in (Phase 1 change)

> Superseded by `docs/SPEC.md` §8 and `docs/DB-ARCHITECTURE.md`; kept as the history of the 2026-12-04 decision.

| | |
|---|---|
| Status | Draft for owner approval, 2026-12-04 |
| Changes | `docs/SPEC.md` §3.2, §6.2, §6.4, §6.9, §6.11, §6.13, §8.3–§8.8, §10.3, §11, §12, §13.1 |
| Build state when written | M0, M1 done. M2.1 (types/schemas) and M2.2 (repository interfaces, Dexie skeleton) committed (`99fc154`). M2.3+ paused. |

## 1. Intent

The owner wants PromptPit to stop being a per-device demo now and become a **shared app that classmates can sign into and use together**, while still feeling full on day one thanks to seeded dummy content. Sign-in is deliberately basic for now; richer sign-in, media uploads and a separate clean production environment come later.

Success: a classmate opens the deployed URL, signs up with the cohort invite code, sees a lively feed of seeded classmates and posts, and their own posts, likes, comments and friend requests are visible to everyone else on any device.

## 2. Decisions

### 2.1 Made by the owner (2026-12-04)
1. **A real shared database in Phase 1.** This overrides §13.1 "Phase 1: mock data only, no database".
2. **Neon Postgres**, with sign-in handled by a library running inside our own `api/` functions. Not Supabase.
3. **Sign-in is email + password, for now.** Google, GitHub or email links may come later.
4. **No stored images or videos.** No uploads of any kind.
5. **One environment for now:** a single database seeded with dummy people and posts; real users add their own content alongside it. A separate clean production database may come later.
6. **Docker runs the database only** for local development and tests: one Postgres container (`docker compose`), matching Neon's Postgres major version. Node, Vite and Playwright stay on the host. Production stays Vercel + Neon.
7. **New users get a welcome package:** at sign-up, a few seeded people become their friends and one sends them a pending friend request, so the Friends tab and Alerts are alive from the first minute. These rows are marked as seed content (removable with the rest of the seed). Seeded people never act on their own after that.

### 2.2 Proposed by the orchestrator (owner may correct while reviewing this doc)
1. **Invite code at sign-up**, checked on the server (`INVITE_CODE` env var), so a found URL isn't enough to join. The code is rotated by changing the env var (admin UI for it stays Phase 2, §6.12).
2. **Forgotten passwords:** no email service, so the admin resets a password from an admin-only screen and passes it on by hand. Self-service reset comes with an email service later.
3. **Domain rules run on the server** (notifications and grouping, friend-request state machine, counters, cascades, permissions), behind the unchanged §8.3 interfaces. The pure rule functions planned for M2.3 move to `shared/rules/` so the server uses them and they stay unit-tested.
4. **The browser keeps only local conveniences:** UI prefs (already `localStorage`) and composer drafts. Dexie is dropped unless drafts need it.
5. **Demo tools** (Act as, Simulate activity, Reset demo data, §6.11) would let anyone tamper with real people's data, so they become **dev-only** (local development against a local database, never against the shared one). Storage-used and install help stay in Settings.
6. **Offline (§6.13):** the app shell opens offline; data screens show a clear "You're offline" state instead of stale data. No offline writes.
7. **Deploy earlier:** a shared app is only useful online, so the Vercel deploy moves up to right after the core loop works (end of M3), with the owner's Vercel and Neon accounts.
8. **Admin:** the owner's own account becomes admin via an `ADMIN_EMAILS` env var checked at sign-up/sign-in. Seeded people never sign in (no passwords).
9. **Account removal is out for now.** If someone misbehaves, the admin deletes their posts and comments, resets their password and rotates the invite code. Disabling or deleting accounts (with session invalidation and cascades) comes later.
10. **The §8.5 proxy routes** (GitHub, link preview, embed check) **require a signed-in session**, so strangers can't spend `GITHUB_TOKEN` or use the server to fetch arbitrary URLs.
11. **Database credentials are set for Production only** on Vercel. Preview deployments can't reach the shared database (and so can't run the data screens); the deploy checkpoint says so.

## 3. Goals, non-goals, anti-goals

**Goals:** every §6 feature that doesn't depend on uploads, shared across users and devices; real accounts; a seeded, lively demo world; near-zero cost (free tiers); the §8.3 screens-don't-change property.

**Non-goals (now):** media uploads; Google/GitHub/magic-link sign-in; email of any kind (verification, reset); push notifications; realtime sockets; a separate production database; data export/migration.

**Anti-goals:**
- Secrets or database credentials reaching the browser.
- Authorization done only in the browser (any write must be checked on the server).
- Tests or local development writing to the shared database.
- Passwords stored or logged in plain text.
- Seeded data that can't be told apart from real data (it must be removable later).

## 4. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Supabase (Postgres + auth + storage + realtime) | Fewest moving parts and least code; another vendor dashboard; free projects sleep after ~a week idle; low built-in email limits | Not chosen |
| **B** | **Neon Postgres + an auth library in our `api/` functions** | More code we own (sign-in, rules); everything stays in Vercel + Neon; database scales to zero rather than sleeping | **Chosen by the owner**, without Vercel Blob |
| C | Firebase / other non-SQL stores | Poor fit for relational data (friendships, likes, counters); the spec already points to Postgres | Dropped |

Sign-in options considered: GitHub OAuth (orchestrator's pick: fits the audience, gives avatars), Google OAuth, email + password, email magic link. **Owner chose email + password for now.**

## 5. Product changes (to fold into `docs/SPEC.md`)

- **Post types (§6.4.1):** Text, Video (YouTube/Vimeo links only), Link, Prompt. **Image posts, output screenshots and uploaded videos are removed.** The type switcher and validation follow. Captions, prompts, outputs, repos and link previews are unchanged.
- **Avatars (§6.9):** the square initials plate, or the GitHub avatar (`https://github.com/<username>.png`) when a GitHub username is set. Nothing is stored. Seeded people use initials (or real GitHub avatars only if their seeded GitHub usernames are real, public accounts; otherwise initials).
- **Sign-in screens (§6.2), now real:**
  - `/welcome`: wordmark, one-line description, **Sign in** (email, password) and a link to **Create account**. Language toggle stays.
  - Create account: name, email, password, invite code. Then `/onboarding` (handle, bio, GitHub username, language), as before.
  - Signed-out visitors to any app route go to `/welcome`, then back to where they were.
  - `/welcome/check-email` and `/invite` routes are removed or folded into Create account.
  - "Forgot password?" explains that the admin can reset it.
- **Settings (§6.11):** Profile, Language, Theme, Alerts, Install the app, plus **Change password** and **Sign out**. Demo tools appear only in local development. Admin sees an **Accounts** section with "Reset password" (sets a new password the admin passes on).
- **Feed live updates (§6.3):** new posts by others appear behind the "New posts" pill via polling (when the tab is visible), not via a local database subscription.
- **Admin (§6.12):** unchanged powers (delete any post/comment), plus password reset.

## 6. Technical design

- **Data flow:** screens → `useData()` (§8.3 interfaces, unchanged) → an **HTTP implementation** of the repositories that calls our `api/` routes → server repositories → Neon. TanStack Query caches and refetches; mutations update the cache optimistically where the spec asks (likes).
- **Server routes:** `api/data/*` (or similar) for posts, comments, likes, friends, notifications, users, prefs; `api/auth/*` for the auth library. **This changes §8.5's "all routes are GET"** for data routes: mutations use POST/PATCH/DELETE. Inputs and outputs are zod-validated with the existing `shared/`/`src/data` schemas (move what the server needs to `shared/`). Responses keep the `{ data }` / `{ error: { code, message } }` shape.
- **Auth:** an auth library (Better Auth expected, pending version check) mounted under `api/auth/`, email + password, no email verification, session cookie on the same origin (`HttpOnly`, `Secure`, `SameSite=Lax`). Every data route reads the session server-side; mutations also check the `Origin` header. Built-in rate limiting on sign-in/sign-up; a simple per-user limit on posting and commenting.
- **Database:** Neon Postgres via its serverless driver from Vercel functions. Tables follow §8.4 (minus media), plus the auth library's tables, an `is_seed` flag on seeded rows, and indexes for the feed (`created_at`, author, type) and notifications. Multi-row changes (like + counter + notification; delete cascades) run in a transaction.
- **Migrations and seed:** versioned migrations in the repo; `npm run db:migrate` and an idempotent `npm run db:seed` that inserts the §8.4 seed world (minus image posts), marked `is_seed`. A later `db:unseed` can remove it.
- **Environment:** `DATABASE_URL`, `BETTER_AUTH_SECRET` (or equivalent), `INVITE_CODE`, `ADMIN_EMAILS`, `GITHUB_TOKEN` (existing). All server-only, never `VITE_`-prefixed. `.env.example` lists them.
- **Local development and tests:** never touch the shared database.
  - `docker compose up -d db` starts a local Postgres (same major version as Neon, small memory limits, a named volume). `npm run db:migrate` and `npm run db:seed` target it by default.
  - Route and repository tests run against that container, in a separate test database recreated per run (or per file), so they never see dev data. Pure-rule tests need no database.
  - `npm run dev` uses the local database by default; pointing it at the shared Neon database is an explicit opt-in.
  - e2e runs the app against a local seeded database.
  - The machine has ~8 GB RAM and Docker Desktop's VM costs 1.5–2.5 GB: keep one Postgres container, cap its memory, and stop Docker when not developing. `npm run check` needs the container running for the database tests; the check script should fail with a clear "start Docker: docker compose up -d db" message rather than a stack trace.
- **Implementation facts (researched 2026-12-04):**
  - Neon free tier: 1 GB storage per project, 100 CU-hours/month, scale to zero after 5 min idle (can't be disabled), no credit card. The Vercel integration injects `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (use for migrations).
  - Neon serverless driver: HTTP queries from Vercel functions; `sql.transaction([...])` gives one non-interactive transaction per request (enough when all statements are known up front); interactive transactions need `Pool` over WebSocket inside one handler.
  - Better Auth 1.7: email + password; Web `Request → Response` handler (`api/auth/[...all].ts`); a `before` hook to check the invite code on `/sign-up/email`; the `admin()` plugin provides `setUserPassword` (admin reset without email); rate limiting needs `storage: 'database'` on serverless.
  - Drizzle ORM 0.45 + drizzle-kit 0.31 (the stable pair Better Auth supports). drizzle-kit's compatibility with TypeScript 7 is unconfirmed: the first task proves `drizzle-kit generate` works, else falls back to plain SQL migrations with Kysely or the driver.
  - None of these packages needs install scripts (we keep `ignore-scripts=true`); every new dependency goes through the dependency-check skill.
- **What carries over:** M2.1 schemas (minus media types for uploads), M2.2 interfaces and provider, all M1 UI, and the M2.3 pure rules (moved to `shared/`). The Dexie skeleton is removed (or kept only for drafts).

## 7. Plan impact

- **M2 is rewritten:** Docker Postgres + query layer (proving drizzle-kit on TS 7) → shared rules → DB schema, migrations and seed → auth (sign-up with invite code and welcome package, sign-in, session, admin reset) → server repositories with rule tests → HTTP client layer → dev-only demo tools.
- **Owner setup steps** (when needed): start Docker Desktop for local development; later, create the Neon database through Vercel, and set `BETTER_AUTH_SECRET`, `INVITE_CODE`, `ADMIN_EMAILS` and `GITHUB_TOKEN` yourself (secrets never pass through chat).
- **M3:** unchanged except image posts and media tools are removed from the composer and cards.
- **M5, M8:** profile avatars (initials/GitHub), Settings additions (change password, sign out, admin reset).
- **M9:** sign-in screens are done in M2 (real now); M9 keeps PWA, install, offline (as changed above), accessibility, performance and security headers.
- **M10 deploy** moves to right after M3 (owner checkpoint: Vercel + Neon accounts, env vars).
- **§13.1** gets a dated entry recording the owner's decisions in §2.1.

## 8. Left to the builder

- Query layer (Drizzle, Kysely or plain SQL), subject to TypeScript 7 compatibility.
- Exact route shapes and pagination cursors.
- Polling intervals and when to pause polling.
- Which seeded people form the welcome package and how many (a handful, mixed English and Hebrew names).
- Password rules within the auth library's defaults (minimum length at least 8).
- Exact cache TTLs and rate-limit numbers.
