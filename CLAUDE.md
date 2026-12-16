# PromptPit

A private, bilingual (English/Hebrew), Facebook-style PWA where AI-dev course students share prompts and the GitHub projects they built. Phase 1 uses a shared Postgres database behind session-checked `api/` routes, seeded with dummy people and posts. Post images and avatars live in a private AWS S3 bucket (free tier only, behind `BlobStore`; later the Neon `media_blobs` table), and posts and comments carry `@mentions`.

Spec: `docs/SPEC.md` (cite §). Plan and task state: `docs/PLAN.md`. Database design: `docs/DB-ARCHITECTURE.md`. Superseded history (the build prompt, earlier designs) is in `docs/archive/`.
Visual reference: `docs/design/NETWORK.md` with mockups `docs/design/network.html` (owner decision 2026-12-09, the network layout; it wins where SPEC differs), on top of `CLEAN-PASS.md` and `COMMUNITY-LOOK.md` for what it does not change; SPEC §7. Use the `promptpit-design` skill (`.claude/skills/promptpit-design/`) for any UI work: it summarizes this design and how to build and check a screen.

## Answers to the user
Write all chat replies to the user in ASD-STE100 Simplified Technical English. This rule is not for code, commit messages, file contents, UI copy or docs.
- Use approved STE words, one word for one meaning. Keep code, commands, paths and technical names unchanged.
- 20 words maximum in an instruction sentence, 25 in a description sentence. One instruction or one topic in each sentence.
- Instructions are imperatives. Use the active voice and simple tenses (present, past, future). No "-ing" verb forms, idioms or contractions.
- One topic in each paragraph, 6 sentences maximum. Use vertical lists for complex text.
- Warnings: give the command first, then the risk.

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on :5173 (plus the `api/` bridge, `vite/api-dev-plugin.ts`, §8.7) |
| `npm start` | production server (`node server/index.ts`, built-in type stripping): serves `dist/` and the two `api/` entries from one origin on `PORT` (default 3000). Run `npm run build` first. Render runs this. |
| `npm run preview` | `vite preview`: serves the existing `dist/` build with Vite (no `api/`; `npm start` is the full production server) |
| `npm run preview:e2e` | `vite build`, then `node server/index.ts`: the production server over the e2e database; the PWA specs (`e2e:pwa`) run against it |
| `npm run dev:e2e` | Vite in `e2e` mode on :5174 (`.env.e2e`: the local `promptpit_e2e` database; GitHub, embed-check and link-preview answered from server fixtures, `PP_GITHUB_FIXTURES=1`, refused when deployed). One e2e run at a time: every run resets that one database |
| `npm run typecheck` | `tsc -b` (TypeScript 7) |
| `npm run lint` | oxlint (`.oxlintrc.json`) |
| `npm run test` | Vitest, three projects (a fourth, `s3`, exists only under `npm run test:s3`): `web` (jsdom, `src/**`), `server` (node, no Docker: `api/**`, `shared/**`, `vite/**`, `server/**`, `scripts/**`) and `db` (needs the container: `api/**/*.db.test.ts`, `server/**/*.db.test.ts` (the real `ws` upgrade tests), `scripts/db-*.test.ts`). `npx vitest run --project server` runs without Docker (it includes `lambda/**/*.test.ts`, so it needs `npm run lambda:install` once) |
| `npm run db:up` / `db:down` | start / stop the local Postgres container (`docker compose`, service `db`) |
| `npm run db:check` | fails with "start Docker: docker compose up -d db" when the container is down |
| `npm run db:generate` | drizzle-kit: write the next `drizzle/NNNN_*.sql` (+ `meta/`) from `api/_db/schema.ts` |
| `npm run db:migrate` | apply `drizzle/*.sql` to the local database (`--remote` is for the owner only) |
| `npm run db:seed [-- --remote]` | inserts the idempotent seed world (people, posts, market listings); with the S3 settings in the environment it also writes the seed images. `--remote` is for the owner only |
| `npm run db:unseed [-- --remote]` | removes the seed world and leaves real people's rows (and, with S3 settings, the seed images' objects) |
| `npm run db:reset [name]` | rebuilds a LOCAL database from nothing (drop schema `public`, migrate, seed); the optional name is for the e2e database; refuses a non-local `DATABASE_URL`, never takes `--remote` |
| `npm run db:befriend -- --email <address> [--count N] [--remote]` | owner script: makes the real account with that address friends with seed people until it has N of them (default 5, at most all seed people), in `id` order, skipping blocked ones; deletes any pending request between the pair, creates no alert, is idempotent ("already friends"). The friendships are seed rows, so `db:unseed` removes them. Refuses an unknown or seed address, an account with no profile, and a database with no seed (run `db:seed`). Prints counts and seed names only. `--remote` (owner only) targets production; restart the server afterwards so presence knows the new friends |
| `npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address>` | dry run of the AWS S3 setup (buckets, IAM user, zero-spend budget, the thumbnail Lambda and its trigger; run `npm run lambda:build` first); add `--apply` to run it, `--verify` to check it, `--profile <name>` and `--region` (default `eu-central-1`; the owner's account allows only `eu-north-1`); without `--dev` it sets up production (`--origin` needed). Owner only; secrets go to `.env.local` and are never printed |
| `npm run test:s3` | live S3 tests (`*.s3.test.ts`, Vitest project `s3`) on the `-test` bucket; needs the dev keys in `.env.local` from `npm run aws:setup -- --dev`; never prints values. Part of `verify` |
| `npm run cn:build` | rewrites `src/lib/cn-tables.ts`, the `cn` merge tables compiled for the Tailwind classes in `src/`. Run it after you add a new class group (a new utility, type role, radius or shadow in a `className`); the drift test `scripts/cn-build.test.ts` fails `check` until you do. |
| `npm run check` | db:check + typecheck + lint + test. Fast, never modifies files. Run constantly. |
| `npm run e2e` | Playwright, Chromium, `phone` 390×844 and `desktop` 1280×800 projects |
| `npm run build` | production build |
| `npm run deps:check` | supply-chain check of every npm package (registry, hashes, signatures, audit, reviewed direct deps), for the root and `lambda/thumbnails/` lockfiles |
| `npm run lambda:install` | install the thumbnail Lambda's own packages (`sharp`, `@aws-sdk/client-s3`) into `lambda/thumbnails/node_modules` (git-ignored). **Run it once in every new clone or worktree:** without it `npm run check`, the `server` project and `deps:check` fail |
| `npm run lambda:build` | zip the thumbnail Lambda for AWS (Linux arm64 binaries) into `lambda/thumbnails/dist/thumbnails.zip`; the AWS setup uploads it |
| `npm run media:orphans [-- [--delete] [--remote]]` | owner script, a dry run unless `--delete`: lists S3 objects under `uploads/`, `media/` and `thumbs/` that no `media` row owns, and rows never attached after 24 h, then deletes them with `--delete`. Reads S3 only (`BLOB_STORE` unset or `s3`). `--remote` (owner only) targets production |
| `npm run media:export -- --from s3 --to db [--remote] [--dry-run] [--max-bytes N]` | owner script: copies every image and thumbnail between the S3 bucket and the Neon `media_blobs` store (either direction) and checks the target against the `media` rows and every source object against the target (size and SHA-256); exit 1 on any difference; deletes nothing. `--to db` refuses more than 350 MB. **Owner procedure, to leave AWS S3 before the Free plan ends:** `npm run db:migrate -- --remote` (production needs `0006_media_blobs`), export with `--remote`, add `BLOB_STORE=db` in the Render dashboard (not in `render.yaml`), export again (it copies the uploads made in between and must say OK), then empty the bucket |
| `npm run e2e:pwa` | Playwright against the production build (`playwright.pwa.config.ts`): service worker, manifest, offline |
| `npm run size` | bundle budget for the feed route (`scripts/check-bundle.mjs`, SPEC §10.2); run after `npm run build` |
| `npm run check:secrets` | fails when `dist/` holds a server-only variable name or value, a token or a postgres URL (`scripts/check-secrets.mjs`); run after `npm run build` |
| `npm run pwa:assets` | regenerates the PWA icons with `@vite-pwa/assets-generator` (`pwa-assets.config.ts`) |
| `npm run verify` | check + test:s3 + deps:check + e2e + e2e:pwa + build + size + check:secrets: the milestone gate |

A single test file: `npx vitest run src/path/to/file.test.ts`. A single e2e spec: `npx playwright test tests/e2e/x.spec.ts --project=phone`.

## Architecture rules (Phase 2 and the bilingual UI depend on these)
- **Data-layer boundary (§8.3):** only `src/data/` may call `fetch` for `/api/data/*` or `/api/auth/*`, touch `localStorage` for drafts or session state, or use the TanStack Query client for app data. The UI uses `useData()` and the hooks in `src/data/hooks.ts` (the ones the first-paint chunk needs) and in the lazy-only `chat-hooks.ts`, `screen-hooks.ts`, `github-hooks.ts` and `market-hooks.ts`, which lazy chunks import directly (`@/data/screen-hooks`), never through the `@/data` barrel; the shell, the feed and the post card never import them (`src/architecture.test.ts`). Nothing may import `dexie` or touch `indexedDB`. Domain types and schemas live in `shared/domain/`, and the pure domain rules (notification grouping, friend state machine, permissions, feed filters, handles, avatars, text direction) in `shared/rules/`. The server applies the data rules (counters, cascades, authorization); components never implement them.
- **i18n only (§9):** every UI string goes through i18next, with matching keys in `src/i18n/en.json` and `src/i18n/he.json`. Hebrew plurals use `_one` / `_two` / `_other`. Hebrew copy is impersonal (no gendered imperatives). The one exception is the dev-only gallery `src/app/dev/`, which is excluded from production builds and may use literal English demo labels; shared components rendered there still use i18n. **Lazy strings:** `en.json` is bundled in the feed entry (225 KB gzip budget), so the strings of a lazy screen of the code market (the Code and listing parts of the composer, the market page and its overlays) live in `src/i18n/market.en.json` and `market.he.json` (same keys, same rules, tested), merge into the same namespace, and load through `ensureMarketStrings()` (`src/i18n/market.ts`) in a lazy loader module (`src/features/composer/load.ts`) before the screen renders. A string that the feed, the shell, the nav or alerts show stays in `en.json`; `src/i18n/i18n.test.ts` fails when code outside the lazy screens asks for a key that is not in `en.json`.
- **Tokens only (§7.1):** colors and radii come from design tokens. No hex literals in `.tsx` outside `src/design/` and `src/app/dev/`. Solid violet `--brand` is only for the one primary action of a view, card, tile or row, and the unread badge; secondary buttons are neutral. Three radii (pill, 16, 12). Shadows only on white cards, the phone tab bar and dialogs. lucide icons only, no emoji or text arrows. No gradients, no ALL-CAPS labels.
- **Logical CSS (§9):** `ms`/`me`, `ps`/`pe`, `start`/`end`, `text-start`. Never `ml`/`mr`/`pl`/`pr`/`left`/`right`/`text-left`. Direction icons flip with `rtl:-scale-x-100`; logos, media controls, code and the prompt board never mirror.
- **Direction attributes:** rendered user text (captions, comments, bios, outputs) sets `dir` from the letter-counting rule in `shared/rules/` (§9), never `dir="auto"`; inputs keep `dir="auto"` while typing. Prompts, code, file paths, repo names and URLs get `dir="ltr"`.
- **Images and mentions (§6.4.5, §6.4.6, §8.5):** file bytes are reached only through `BlobStore` (`api/_lib/blob-store.ts`; `S3BlobStore`, or `DbBlobStore` with `BLOB_STORE=db`), never with the AWS SDK from a route. The app server never decodes an image (it reads 64 header bytes); only `lambda/thumbnails/` uses `sharp`. The browser uploads through `MediaRepo` in `src/data/` (`XMLHttpRequest` only there). Mentions are stored as `<@USER_ID>` tokens and shown with the person's current handle (`shared/rules/mentions.ts`, `MentionText`); never print a token raw. A test fails when `src/` imports `@aws-sdk`, reads `process.env` or names an AWS key or bucket variable (`src/architecture.test.ts`). MB means 1,048,576 bytes.
- **Realtime and chat (§6.14, §8.5 "Live link"):** the one socket server is `server/realtime.ts`, the **only** file (besides tests and `api/_test/` helpers) that imports `ws`; the one browser socket is `src/data/realtime.ts`, the **only** file in `src/` that uses `WebSocket` (tests in `src/data/` excepted; even the word stays out of other `src/`, `shared/` and `public/` files, comments included: `src/architecture.test.ts`). Writes stay HTTP; the socket only pushes (the client sends only `typing` and `ping`). The hub (`api/_realtime/hub.ts`) is a `globalThis` singleton, in memory, for one process. Components never touch the socket: they use `useData().chat`, `useConnectionState()` and `useLive()`, and events only reach the Query cache. Membership-period visibility lives in `shared/rules/chat.ts` and its one SQL mirror (`api/_data/repos/chat-visible.ts`); the admin has no chat access: chat code never reads the admin role (`user.role`, `ADMIN_EMAILS`) and has no admin route or admin delete; the only role it reads is the group seat's `owner`/`member`. A route that sees a conversation the caller cannot read answers `not_found`. Do not add `bufferutil` or `utf-8-validate`.
- **Server routes (§8.5):** the only entries are `api/data/index.ts` and `api/auth/index.ts`; data routes go through the small router `api/_data/router.ts` (route modules in `api/_data/routes/`). Each handler is Web-standard `Request -> Response`, zod-validated input, JSON `{ data }` or `{ error: { code, message } }`. Shared zod schemas live in `shared/`. `GITHUB_TOKEN` is server-only, never `VITE_`-prefixed, never read in `src/`.
- Imports: `@/*` → `src/*`, `@shared/*` → `shared/*`. `api/`, `shared/`, `vite/`, `tests/` and root configs are type-checked with `module: nodenext` (`tsconfig.node.json`), so their relative imports need explicit extensions (`./http.ts`). `src/` uses bundler resolution. React Router 8: import from `react-router` (only `RouterProvider` from `react-router/dom`); never install `react-router-dom`. MSW 3 handlers come from `msw/http`.
- shadcn (CLI 4, Base UI primitives, `cn` package): add components with `npx shadcn@latest add <name> --yes`, then restyle them with the design tokens (`src/design/tokens.css`).

## Where things live
```
server/         production Node server for Render (`node:http`, no framework): static files, routing to the `api/` entries, security headers (`server/headers.ts`), the `/api/ws` upgrade (`server/realtime.ts`); `render.yaml` is the Render Blueprint
api/            handlers (Request → Response); the only entries are `api/data/index.ts` and `api/auth/index.ts` (`api/_lib/entries.test.ts` guards it); api/_lib/ helpers (env.ts, http.ts); api/_data/ data router and routes; api/_db/ Drizzle client, schema, migrate; api/_realtime/ the hub, the publisher and its `Outbox`, the database loaders behind the hub's caches; api/_test/ msw/node setup and test-database harness
lambda/         `lambda/thumbnails/`: the S3-triggered thumbnail Lambda (`sharp`, its own `package.json` and lockfile, `build.mjs` makes the zip); the only code that decodes images
infra/          `infra/s3/`: the Lambda role policy (`iam-lambda-policy.json`) and the owner's deploy steps (`README.md`); bucket, IAM user and budget setup is `scripts/aws-setup*.mjs`
drizzle/        drizzle-kit migrations `NNNN_name.sql` + `meta/` (applied by `migrateDb` in filename order, tracked in `_migrations`)
.gitattributes  `drizzle/** text eol=lf` (migration hashes also ignore CRLF)
docker-compose.yml  local Postgres 18 (service `db`, 512 MB cap)
shared/         zod schemas + types shared by api/ and src/
vite/           dev-only Vite plugin that serves api/*.ts during `npm run dev`
src/app/        router, providers, layouts, overlays, dev gallery (/dev/ui)
src/design/     tokens.css, fonts, theme
src/i18n/       i18next setup, en.json, he.json
src/data/       repository interfaces, http/ implementation (chat, presence, the send queue), hooks, drafts, polling, `realtime.ts` (the socket client)
src/components/ shadcn ui/ (restyled), shared components
src/features/   one folder per feature (feed, post-card, composer, github, ...)
src/lib/        URL parsers, formatting, image processing, api client
src/test/       jsdom setup (jest-dom, browser API stubs)
tests/e2e/      Playwright specs
scripts/        cross-platform Node scripts (lint-changed.mjs hook, checks)
```
The full file map is in `docs/PLAN.md`.

## How to verify
- Logic (data rules, parsers, routes): write the failing Vitest test first, then implement.
- UI: component tests for each state the spec names; e2e for flows, in English and Hebrew.
- Before reporting a task done: `npm run check` green, plus the e2e specs for the area.
- **Dependencies:** after any change to dependencies (`npm install/update/uninstall`, `npx shadcn add`, editing package.json), run `npm run deps:check` and follow the `dependency-check` skill (`.claude/skills/dependency-check/SKILL.md`). A new direct dependency must be vetted and added to `scripts/deps-policy.json` before its task is done. Never edit the policy just to make the check pass.
- Milestone gate: `npm run verify`, then a ui-verifier pass across phone/desktop × light/dark × en/he.
- Report "working" only with evidence from this session (command + result, or a screenshot path). Never skip, weaken or delete a test to get green.
- Commits: `feat(M3.2): <summary> (§6.4)`, on branch `phase-1`.

## Machine limits (Windows 11, ~8 GB RAM, often <1.5 GB free)
- **Delegate to subagents whenever possible (owner rule 2026-12-15):** the main session orchestrates; implementation, review, research, UI checks and long test runs go to subagents (`implementer`, `spec-reviewer`, `ui-verifier`, `Explore`, ...). Do work inline only when it is a few quick commands or a step a subagent cannot do (owner-only steps, merges).
- At most 3 subagents at a time. At most 2 implementers, each in its own git worktree and only for tasks that share no files; otherwise one implementer.
- One dev server, started in the background and shared. One Playwright browser at a time, closed after use.
- Vitest `maxWorkers: 2`, Playwright `workers: 2` (set in config; don't raise them).
- Scripts are cross-platform Node (no bash-only commands in npm scripts).
- The PostToolUse hook runs `scripts/lint-changed.mjs` on each edited `.ts/.tsx/.js/.mjs` file; it exits 2 on lint errors.

## Local database (Docker)
- One container, `db` (postgres:18-alpine, same major as Neon), memory capped at 512 MB, run with `fsync=off`, `synchronous_commit=off` and `full_page_writes=off` (local throwaway data; after a crash recover with `docker compose down -v`, `npm run db:up`, `npm run db:migrate` and re-seed). `npm run db:up` before database work or `npm run check`; `npm run db:down` and quit Docker Desktop when not developing.
- Tests never touch the shared database. Any test that needs Postgres is named `*.db.test.ts` (it joins the `db` project; `scripts/db-*.test.ts` too). The `db` project's globalSetup (`api/_test/global-db.ts`) gives the run an id, sweeps old unused `pp_test_*` leftovers of crashed runs (no FORCE, skips databases in use) and migrates `pp_test_tpl_<id>`; `createTestDb()` clones it into `pp_test_<id>_*` per call (`{ migrated: false }` clones an empty `template0`) and `drop()` removes it. Teardown drops only this run's databases, so concurrent runs are safe. Both refuse a non-local admin URL, and the test process refuses a non-local `DATABASE_URL` whatever the opt-ins say (`VERCEL`, `RENDER` and `PP_ALLOW_REMOTE_DB` are removed from its env, `api/_test/guard.ts`; the `server` project runs the same guard). `getDb()` throws under Vitest: server code takes an injected `Db`, and tests pass the handle from `createTestDb()`.
- Migrations: edit `api/_db/schema.ts`, run `npm run db:generate` (add `--name short_snake_name`), review the SQL, then `npm run db:migrate`. Never edit an applied migration or hand-edit `drizzle/meta/`; `migrateDb` (not drizzle-kit) applies the `drizzle/*.sql` files by name and refuses an edited one. `api/_db/generate.test.ts` fails `check` when the schema has no matching migration. **Runner limits** (header of `api/_db/migrate.ts`): one transaction per run, so no `BEGIN`/`COMMIT` in a file (use `SET LOCAL`); `CREATE INDEX CONCURRENTLY`, `VACUUM` and `ALTER TYPE ... ADD VALUE` plus a use of the value are not supported yet; a `*.sql` that is not `NNNN_snake_case.sql`, an applied migration with no file, and a new file sorting before an applied one are errors. drizzle-kit is dev-only and only ever sees the local database; its esbuild install scripts stay off (owner-approved 2026-12-04, `.npmrc` `ignore-scripts=true`).
- Local `npm run dev` refuses a non-local `DATABASE_URL` unless `PP_ALLOW_REMOTE_DB=1`. Only the owner runs `db:*` with `--remote`. Under Neon's pooler (PgBouncer, transaction mode) avoid `SET`, `LISTEN`/`NOTIFY`, SQL-level `PREPARE` and session advisory locks in app code.
- No S3 container: route tests use `MemoryBlobStore` (`api/_test/memory-blob-store.ts`), and only `*.s3.test.ts` call AWS (`npm run test:s3`). The AWS dev keys live in `.env.local`.

## Secrets
`GITHUB_TOKEN` and the other server-only variables (`.env.example` lists them) live only in `.env.local` (local) and the Render dashboard (production), owner-managed; the owner's production values for `db:* --remote` are in `.env.production.local`, never in `.env`. All git-ignored. Never ask for it in chat, never print it, never read `.env*` files other than `.env.example` and `.env.e2e`. The image storage variables (`AWS_REGION`, `S3_BUCKET`, `S3_TEST_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `BLOB_STORE`) are server-only too: the dev keys are in `.env.local`, the production ones in the Render dashboard (and `.env.production.local` for the owner's scripts); the AWS account is on the Free plan and is never upgraded. Code in `src/` reads no `process.env` and names no server secret (`src/architecture.test.ts`).
