# PromptPit Phase 1 Implementation Plan

> **For agentic workers:** this plan is executed with superpowers:subagent-driven-development as configured in `PROMPT.md`. Implementers run one task each; the orchestrator ticks a task's box after review and checks pass. Task IDs (`M3.2`) appear in commit messages.

**Goal:** Build PromptPit Phase 1, a bilingual (English/Hebrew), installable cohort social network with real accounts (email + password, invite code) and one shared Postgres database, seeded with a lively demo world (§1, §13.1 2026-12-04).

**Architecture:**
- Vite + React SPA. Screens use only the async repository interfaces in `src/data/` (§8.3). Their implementation calls our own `api/` routes over HTTP, cached by TanStack Query with polling for live updates. The browser keeps only UI prefs and composer drafts (`localStorage`).
- Web-standard `Request → Response` Vercel functions in `api/`:
  - `api/data/index.ts`: one function (vercel.json rewrites `/api/data/:path*` to it, M2.6) with a small router for all data routes (server repositories in `api/_data/`, domain rules from `shared/rules/` applied in transactions);
  - `api/auth/[...all].ts`: Better Auth (email + password, invite-code hook, admin plugin);
  - the proxy routes for GitHub previews, link previews and embed checks.
  All of them require a signed-in session except the auth routes. zod schemas, domain types and pure rules are shared via `shared/`.
- Neon Postgres in production; one local Postgres container (Docker, database only) for development, tests and e2e. Drizzle ORM over `pg`, versioned migrations in `drizzle/`, an idempotent seed marked `is_seed`.
- The Pit Board design tokens are applied over restyled shadcn/ui components.

**Tech stack:** Vite 8, React 19, TypeScript 7, Tailwind 4, shadcn CLI 4, React Router 8, TanStack Query 5, zod 4, i18next + react-i18next, lucide-react 1 + simple-icons 16, react-markdown 10, Shiki 4, vite-plugin-pwa 2, open-graph-scraper 6, Neon Postgres (local: Docker `postgres`, same major), Drizzle ORM 0.45 + drizzle-kit 0.31, `pg`, Better Auth 1.7, Vitest 5, Testing Library, Playwright, MSW 3.

**Spec:** `docs/SPEC.md` (cite §). Design for the 2026-12-04 change: `docs/superpowers/specs/2026-12-04-shared-database-design.md`. Visual reference: `docs/design/visual-directions.html`, column A. Orchestration: `PROMPT.md`.

**Order of delivery:** M0, M1, M2, M3, **MS (GitHub and Google sign-in)**, **MW (sign-in pages and Pit)**, **MP (Pit in the app)**, **M10.1–M10.2 (first deploy)**, M4, M5, M6, M7, M8, M9, **M10.3 (final redeploy and device test)** (§11).

## Global constraints
- Node ≥ 22.22 (this machine: 24.14). Package majors as in §8.1. Never install `react-router-dom`; import from `react-router` / `react-router/dom`. No `baseUrl` in tsconfig.
- **Data-layer boundary (§8.3):** only `src/data/` may call `fetch` for `/api/data/*` or `/api/auth/*`, touch `localStorage` for drafts or session state, or import the TanStack Query client for app data. The UI uses `useData()` and the hooks in `src/data/hooks.ts`. Dexie is gone after M2.10; nothing may import `dexie`, `dexie-react-hooks` or touch `indexedDB`.
- **Domain rules run on the server** (§8.3): notifications and grouping, the friend-request state machine, counters, cascades and permissions live in `shared/rules/` (pure) and `api/_data/` (applied in transactions). The browser never decides whether a write is allowed.
- **The acting user comes only from the session cookie.** Server code never reads an actor id from the URL, query or body. Every route except `/api/auth/*` requires a session (401 `unauthenticated`). Every changing request (POST, PUT, PATCH, DELETE) also needs an `Origin` equal to the app's origin (403 `bad_origin`).
- **Never touch the shared database from tests or local development.** Tests use per-file databases on the local container and refuse any non-local `DATABASE_URL`. Local `npm run dev` refuses a non-local URL unless `PP_ALLOW_REMOTE_DB=1`. Only the owner runs `db:*` scripts against Neon, with `--remote`.
- **Secrets are server-only:** `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `BETTER_AUTH_SECRET`, `INVITE_CODE`, `ADMIN_EMAILS`, `GITHUB_TOKEN`. Never `VITE_`-prefixed, never read in `src/`, never printed, logged or put in an error message. Never read `.env*` files other than `.env.example` and `.env.e2e`. Secrets never pass through chat; the owner sets them.
- **Docker:** one container, `db` only, memory capped at 512 MB. Start it with `npm run db:up` before a task that needs the database; stop it (`npm run db:down`) and Docker Desktop when not developing.
- Every UI string goes through i18next, with matching keys in `src/i18n/en.json` and `src/i18n/he.json`. Hebrew plurals add `_two` alongside `_one`/`_other`.
- `<html lang dir>` follows the active language.
  - User text (captions, comments, bios, outputs) gets `dir="auto"`.
  - Prompts, code, file paths, repo names, handles, emails and URLs get `dir="ltr"`.
  - Use only logical CSS (`ms`/`me`, `ps`/`pe`, `start`/`end`, `text-start`).
  - Direction-bearing icons (chevrons, back arrows, drawer slide direction) flip in RTL (`rtl:-scale-x-100`).
  - Logos, media controls, code and the prompt board never mirror.
- Colors come only from tokens (§7.1), with no hex literals in `.tsx` outside `src/design/` and `src/app/dev/`.
  - Radii: 4 px (buttons, inputs, prompt board), 6 px (posts, repo cards, dialogs), 8 px (avatar plates), pill (tabs, chips).
  - No drop shadows, except one subtle shadow on dialogs. No gradients.
- Fonts: Archivo (wdth 62–125, wght 100–900) + Heebo for Hebrew + Red Hat Mono, self-hosted, Latin + Hebrew subsets.
- Copy: sentence case, no ALL-CAPS labels, no "→" in buttons, no middle-dot meta. Action and result echo each other ("Post" → "Posted", "Copy prompt" → "Copied").
- Limits: caption 5,000; prompt 20,000; output 20,000; model 60; comment 2,000; bio 160; display name 60; handle 3–30; password ≥ 8. Text limits count code points with `charCount`. **No uploads:** no image posts, output screenshots, uploaded videos or avatar uploads (§6.4.1).
- Server routes:
  - Proxy routes (GitHub, link preview, embed check): GET only, zod-validated queries, session required.
  - Data routes: GET for reads; POST/PUT/PATCH/DELETE for changes; zod-validated params, query and JSON body; `Cache-Control: no-store`.
  - JSON `{ data }` or `{ error: { code, message } }`, with `ApiErrorCode` from `shared/http.ts`.
- Accessibility: WCAG 2.2 AA, touch targets ≥ 44×44 px, `prefers-reduced-motion` respected.
- Machine limits: Vitest `maxWorkers: 2`, Playwright `workers: 2`, Chromium only, one Postgres container.
- Every new dependency goes through the `dependency-check` skill and `scripts/deps-policy.json`. No package may need install scripts (`ignore-scripts=true` stays).

## Review focus
These are input classes the spec implies but no feature test would naturally hit. Each one has a pinning test in the owning task.
1. **Mixed-direction text:** a Hebrew caption containing English words, URLs or emoji above an English prompt. Each block follows its own direction, and the prompt stays LTR. Tests in **M3.2**; Hebrew e2e in **M3.5**.
2. **Long unbroken content:** a 300-character URL, a 6,000-character prompt, long repo names. These wrap or scroll inside their block with no horizontal page scroll at 390 px. Seed in **M2.5**; test in **M3.5**.
3. **Session expiry mid-action:** the session expires (or is revoked by a password reset) while someone is writing a post or comment. The request fails with 401, nothing half-saves, the typed text stays in the draft, and the person lands on `/welcome` and comes back to where they were. Tests in **M2.10**, **M2.11** and **M3.6**.
4. **GitHub degraded:** rate-limited, missing, renamed or empty repos (no README, empty tree). The card and viewers degrade to a clear state with "Open on GitHub". Tests in **M6.3**, **M6.5** and **M6.6**.
5. **Rapid repeated actions:** a double-tapped Like, double-submitted Post or comment, or a request accepted twice from two places. Results are idempotent and counts stay correct. Tests in **M2.8**, **M2.9** and **M3.6**.
6. **Concurrent double-like from two devices:** two signed-in devices of the same person like the same post at the same moment. One like row, `likeCount` 1, one actor in the alert group. Test in **M2.8**.
7. **Sign-up races:** two people with the same name sign up at once (distinct handles), the same email twice at once (one account), a wrong, empty or just-rotated invite code (no user row). Tests in **M2.7**.
8. **Cold start:** the first request after Neon has idled can take seconds. Reads keep their loading state, time out at 15 s and retry once; changes are never retried automatically (no double post). Tests in **M2.10**.
9. **Acting on another person's resource:** editing or deleting someone else's post or comment, patching another profile, accepting or cancelling a request that isn't yours, marking another person's notification read, an admin endpoint called by a member, a dev route called on a deployed server. Each is refused with no change. Tests in **M2.7**, **M2.8**, **M2.9** and **M2.12**.

## How every task runs
1. Read the cited § sections and the task's Interfaces block.
2. For tasks that need the database (M2.3 onward, any route or repository test, e2e): `npm run db:up` first.
3. Write the listed tests, run them and watch them fail.
4. Implement.
5. Run the tests until they pass, then run `npm run check` (database check + typecheck + lint + unit, never modifies files) and the e2e specs for the area.
6. Commit as `feat(<ID>): <summary> (§x)`.

The **Interfaces blocks are binding**. Names and types must match across tasks exactly. If a task truly needs to change one, the implementer says so in its report, and the orchestrator updates this plan before the next task.

Parallelism: one implementer at a time (shared working tree). The spec-reviewer for task N may run while task N+1 is implemented.

## File map
```
docker-compose.yml           local Postgres only (service `db`)
drizzle.config.ts            drizzle-kit config (schema api/_db/schema.ts, out drizzle/)
drizzle/                     versioned SQL migrations (+ meta/ journal)
api/                         Vercel functions, Web Request → Response
  auth/[...all].ts           Better Auth handler (GET, POST)
  data/index.ts              all data routes through api/_data/router.ts (GET, POST, PUT, PATCH, DELETE); vercel.json rewrites /api/data/:path* to it
  github/ repo.ts tree.ts file.ts readme.ts
  embed-check.ts  link-preview.ts
  _lib/ env.ts http.ts cache.ts safe-fetch.ts frame-policy.ts github.ts live-url.ts readme-html.ts og.ts
  _db/  client.ts schema.ts migrate.ts seed/ (users, posts, social, repos, welcome, index) unseed.ts
  _auth/ auth.ts session.ts invite.ts admin-emails.ts
  _data/ router.ts routes/ (me, admin, posts, comments, likes, users, friends, notifications, prefs, dev)
         repos/ (posts, comments, likes, users, friends, notifications, prefs, demo)
  test/ setup.ts db.ts global-db.ts factories.ts request.ts fixtures/
shared/
  http.ts                    ApiErrorCode, error envelope schema
  api.ts                     proxy-route schemas (M6.1)
  data-api.ts                data-route paths, wire schemas (FeedPageWire, SessionInfo, …)
  domain/ types.ts schemas.ts limits.ts ids.ts errors.ts lang.ts
  rules/ notifications.ts friends.ts permissions.ts feed.ts handles.ts avatar.ts
vite/api-dev-plugin.ts       serves api/**/*.ts (all methods; a path with no file of its own runs the nearest ancestor index.ts) during `npm run dev`
src/
  app/        router, providers, layouts/ (AppLayout, BottomNav, IconRail, SideNav, RightRail, AuthLayout),
              overlay.ts, overlay-registry.ts, OverlayHost.tsx, NotFoundPage.tsx, dev/UiGallery.tsx
  design/     tokens.css, fonts.ts, theme.tsx
  i18n/       index.ts, en.json, he.json
  data/       types.ts schemas.ts limits.ts ids.ts errors.ts (re-exports of shared/domain), ui-prefs.ts,
              repos.ts provider.tsx hooks.ts online.ts index.ts
              http/ (client, keys, layer, session, users, posts, comments, likes, friends, notifications,
                     prefs, admin, demo, device, drafts)
  components/ ui/ (shadcn, restyled), Avatar.tsx, ConfirmDialog.tsx
  features/   auth-ui/ feed/ post-card/ composer/ engagement/ post-detail/ people/ profile/ github/
              link-preview/ alerts/ settings/ pwa/
  lib/        urls.ts format.ts api-client.ts
  config/     models.ts
  mocks/      handlers.ts browser.ts fixtures/   (proxy routes only)
  test/       setup.ts
tests/e2e/    Playwright specs + fixtures.ts + global-setup.ts     tests/e2e-pwa/  specs against the production preview
scripts/      lint-changed.mjs check-deps.mjs deps-hook.mjs db-check.mjs db-migrate.mjs db-seed.mjs db-unseed.mjs
              db-reset.mjs check-bundle.mjs check-secrets.mjs
```
Removed by M2.10: `src/data/dexie/`, `fake-indexeddb` setup, `public/seed/`.

---

## M0: Repo, tooling, scaffolding (orchestrator, PROMPT.md Step 3)
**Done when:** git initialized; Vite + React + TS + Tailwind + shadcn run; lint, typecheck, Vitest and Playwright wired; cross-platform scripts; `.env.example` exists.

- [x] **M0.1 Repository and scaffold** (§8.1, §8.2)
  1. git init, `.gitignore` (per PROMPT.md, plus `!.env.e2e`), initial commit, branch `phase-1`.
  2. docs-researcher confirms current setup steps for: Vite 8 react-ts, `@tailwindcss/vite`, shadcn CLI 4 for Vite (TS 7 without `baseUrl`, `@/*` alias, RTL option), React Router 8, Vitest 5, Playwright, MSW 3, Fontsource variable packages (Archivo with the `wdth` axis, Heebo, Red Hat Mono), i18next + react-i18next, ulidx, fake-indexeddb.
  3. Scaffold in `../promptpit-scaffold`, copy into the root, delete the temp folder.
  4. Install runtime deps: react, react-dom, react-router, @tanstack/react-query, dexie, dexie-react-hooks, zod, i18next, react-i18next, lucide-react, simple-icons, ulidx, sonner.
  5. Install dev deps: tailwindcss, @tailwindcss/vite, vitest, @testing-library/react, @testing-library/user-event, @testing-library/jest-dom, jsdom, fake-indexeddb, @playwright/test, msw, @types/node. Later tasks add their own deps.
  6. tsconfig paths: `@/*` → `src/*`, `@shared/*` → `shared/*`. Include `api`, `shared` and `vite` in the node-side config.
  7. `npx shadcn@latest init` (Vite, default primitives, RTL on).
  - Check: `npm run dev` serves a page that says "PromptPit".
- [x] **M0.2 Test and quality tooling** (§10.3, §4)
  - `vitest.config.ts`, both projects with `maxWorkers: 2`:
    - `web`: jsdom; `src/**/*.test.{ts,tsx}`. Setup `src/test/setup.ts` imports `fake-indexeddb/auto` and jest-dom, and stubs `matchMedia`, `IntersectionObserver`, `ResizeObserver`, `URL.createObjectURL`/`revokeObjectURL`, `navigator.clipboard`.
    - `server`: node; `api/**/*.test.ts`, `shared/**/*.test.ts`, `vite/**/*.test.ts`. Setup `api/_test/setup.ts` with an msw/node `setupServer`.
  - `playwright.config.ts`:
    - Chromium only (`npx playwright install chromium`).
    - Projects `phone` (390×844, `hasTouch`) and `desktop` (1280×800); `workers: 2`.
    - `webServer`: `npm run dev:e2e` = `vite --mode e2e --port 5174 --strictPort`, `reuseExistingServer: true`, baseURL `http://localhost:5174`.
  - `.env.e2e`: `VITE_MOCK_API=1` (committed; no secrets).
  - npm scripts: `dev`, `dev:e2e`, `typecheck`, `lint`, `test`, `check` (typecheck + lint + test, no `--fix`, no snapshot updates), `e2e`, `build`, `verify` (check + e2e + build; extended in M9).
  - Smoke tests: `src/app/smoke.test.tsx` renders the app; `tests/e2e/smoke.spec.ts` opens `/` and sees "PromptPit".
- [x] **M0.3 Claude Code setup and the green gate** (PROMPT.md Step 3.5–3.9)
  1. `CLAUDE.md`, `.claude/agents/*.md` (from PROMPT.md appendix), `scripts/lint-changed.mjs`, `.env.example` (`GITHUB_TOKEN=`).
  2. Owner approvals: settings.json, Playwright MCP, restart.
  3. `npm run verify` green; commit.

## M1: Design system, app shell, i18n/RTL, themes
**Done when:** tokens and fonts are in place; phone, tablet and desktop layouts have navigation; language and theme switching work; every route has a placeholder page; `/dev/ui` shows every restyled component in light/dark and LTR/RTL.

- [x] **M1.1 Tokens, fonts, theme and UI prefs** (§7.1, §7.2, §6.11 theme)
  - **Files:** `src/design/tokens.css`, `src/design/fonts.ts`, `src/design/theme.tsx`, `src/data/ui-prefs.ts`, `src/index.css`. Tests: `src/design/theme.test.tsx`, `src/data/ui-prefs.test.ts`.
  - **Produces:**
    - CSS variables `--brand --signal --ink --muted --bg --panel --line --like --nav-on --danger --focus`, with light values on `:root` and dark values on `.dark`, exactly as in §7.1.
    - Mapped to shadcn: `--background: var(--bg)`, `--foreground: var(--ink)`, `--card: var(--panel)`, `--primary: var(--brand)`, `--primary-foreground: #fff`, `--border: var(--line)`, `--input: var(--line)`, `--ring: var(--focus)`, `--destructive: var(--danger)`, `--muted-foreground: var(--muted)`.
    - Tailwind colors `brand signal ink muted bg panel line like nav-on danger`.
    - `font-sans` = Archivo, Heebo, system-ui; `font-mono` = Red Hat Mono.
    - Utilities `.wdth-100 .wdth-108 .wdth-115 .wdth-125` (`font-variation-settings: "wdth" N`).
    - Type scale tokens (px): 12.5, 13.5, 15 (16 at ≥1024), 17, 20, 24, 30.
    - `src/data/ui-prefs.ts`:
      ```ts
      export type Lang = 'en' | 'he'
      export type ThemePref = 'system' | 'light' | 'dark'
      export interface UiPrefs { language?: Lang; theme: ThemePref; visits: number; iosSheetDismissed: boolean; installBannerDismissed: boolean }
      export function readUiPrefs(): UiPrefs            // localStorage 'pp.ui'; defaults {theme:'system', visits:0, iosSheetDismissed:false, installBannerDismissed:false}; corrupt JSON → defaults
      export function writeUiPrefs(patch: Partial<UiPrefs>): UiPrefs
      ```
    - `src/design/theme.tsx`:
      ```ts
      export function resolveTheme(pref: ThemePref, prefersDark: boolean): 'light' | 'dark'
      export function ThemeProvider(props: { children: React.ReactNode }): JSX.Element   // toggles 'dark' class on <html>, persists via writeUiPrefs
      export function useTheme(): { pref: ThemePref; resolved: 'light' | 'dark'; setPref(p: ThemePref): void }
      ```
  - **Tests:**
    - `resolveTheme('system', true) === 'dark'`; `resolveTheme('light', true) === 'light'`.
    - `setPref('dark')` adds the `dark` class and persists it.
    - With pref `system`, a `matchMedia` change flips the class.
    - `readUiPrefs()` returns defaults when `pp.ui` holds `"{oops"`.
- [x] **M1.2 i18n and direction** (§9)
  - **Files:** `src/i18n/index.ts`, `src/i18n/en.json`, `src/i18n/he.json`. Test: `src/i18n/i18n.test.ts`.
  - **Produces:**
    ```ts
    export function detectLanguage(langs: readonly string[]): Lang   // first entry starting 'he' → 'he', else 'en'
    export function dirFor(lang: Lang): 'ltr' | 'rtl'
    export function initI18n(lang: Lang): Promise<void>
    export function setLanguage(lang: Lang): Promise<void>            // changeLanguage + <html lang dir> + writeUiPrefs({language})
    ```
    Keys are dot-namespaced (`nav.feed`, `feed.tabs.friends`, …).
  - **Tests:**
    - `detectLanguage(['he-IL','en']) === 'he'`; `(['en-US']) === 'en'`; `([]) === 'en'`.
    - `setLanguage('he')` → `document.documentElement.dir === 'rtl'` and `lang === 'he'`.
    - Key parity: the same base keys in both files. Where `en` has `x_one`/`x_other`, `he` has `x_one`, `x_two` and `x_other`.
- [x] **M1.3 Restyled components, avatar plates, confirm dialog, dev gallery** (§7.3, §7.4)
  - **Files:**
    - `src/components/ui/*`, via shadcn add: button, input, textarea, dialog, sheet, drawer, dropdown-menu, tabs, toggle-group, command, popover, badge, skeleton, switch, select, tooltip, scroll-area, sonner.
    - `src/components/AvatarPlate.tsx`, `src/components/ConfirmDialog.tsx`, `src/app/dev/UiGallery.tsx` (route `/dev/ui`, only when `import.meta.env.DEV`).
    - Tests: `AvatarPlate.test.tsx`, `ConfirmDialog.test.tsx`.
  - **Produces:**
    ```ts
    export function initialsOf(name: string): string    // first letter of the first two words
    export function AvatarPlate(p: { name: string; src?: string; size?: 'sm' | 'md' | 'lg'; tone?: 'ink' | 'brand' }): JSX.Element  // 32/38/96 px, radius 8
    export function ConfirmDialog(p: { open: boolean; title: string; body?: string; confirmLabel: string; tone?: 'danger' | 'default'; onConfirm(): void | Promise<void>; onOpenChange(open: boolean): void }): JSX.Element
    ```
    - Button variants: `primary` (brand fill, white text), `secondary` (1.5 px ink outline), `ghost`, `danger`; radius 4.
    - Tabs and toggle-group as pills; the active pill is ink with white text.
    - Dialog, sheet and drawer transitions run 150–220 ms; under `prefers-reduced-motion`, fade only.
    - The gallery has theme and language toggles.
  - **Tests:**
    - `initialsOf('Maya Rosen') === 'MR'`; `initialsOf('יעל כהן') === 'יכ'`; `initialsOf('Omar') === 'O'`.
    - AvatarPlate renders an `<img alt={name}>` when `src` is set, initials otherwise.
    - ConfirmDialog calls `onConfirm` once on confirm and not on cancel.
    - The gallery renders without errors.
- [x] **M1.4 App shell, routes, overlays, e2e fixture** (§6.1)
  - **Files:**
    - `src/app/router.tsx`, `src/app/providers.tsx` (QueryClient, ThemeProvider, i18n, Toaster).
    - `src/app/layouts/{AppLayout,BottomNav,IconRail,SideNav,RightRail,AuthLayout}.tsx`.
    - `src/app/overlay.ts`, `src/app/overlay-registry.ts`, `src/app/OverlayHost.tsx`, `src/app/NotFoundPage.tsx`, placeholder pages in each `src/features/*/`.
    - Tests: `src/app/overlay.test.tsx`, `tests/e2e/fixtures.ts`, `tests/e2e/shell.spec.ts`.
  - **Produces:**
    - Routes exactly per the §6.1 table, plus `/dev/ui`.
    - Breakpoints: < 640 px top bar + BottomNav; 640–1023 IconRail; ≥ 1024 SideNav + RightRail (placeholder).
    - Nav order: Feed, People, Post, Alerts, Profile. **Post** navigates to `/compose` on phones and opens the `compose` overlay otherwise.
    - Overlay API:
      ```ts
      export type OverlayView = 'compose' | 'likers' | 'code' | 'live' | 'lightbox'
      export interface OverlayState { view: OverlayView; postId?: string; type?: string; path?: string; index?: number }
      export function useOverlay(): { overlay: OverlayState | null; open(o: OverlayState): void; close(): void }
      // open() pushes search params view/post/type/path/i; close() goes back when this session pushed the entry, else replaces without the params
      export const overlayRegistry: Partial<Record<OverlayView, React.ComponentType<{ overlay: OverlayState; onClose(): void }>>>
      ```
    - e2e fixture: `test` with options `lang: 'en' | 'he'` (default `'en'`) and `theme`. An init script writes `pp.ui` before load; M2.7 and M9.1 extend it with `pp.session`.
  - **Tests:**
    - `open({view:'code', postId:'p1'})` → `location.search` has `view=code&post=p1`.
    - `close()` after `open` → back to no params.
    - Loading `/?view=code&post=p1` directly, then `close()` → replaced, history length unchanged.
    - e2e `shell.spec` (phone + desktop):
      - The phone shows 5 bottom-nav items; the desktop shows the side nav.
      - Switching to Hebrew sets `html[dir=rtl]`, and the Feed nav item sits at the right edge.
      - An unknown route shows the not-found page with a link to the feed.
      - Opening a gallery dialog through `useOverlay` and pressing Back closes it.
- [x] **M1.5 Shared 44 px hit areas and correct measurement** (§10.1; closes the open M1.3 findings in Notes)
  - **Files:** `src/index.css` (one `@utility hit-area`: a centred `::after` with `min-width`/`min-height: 44px` that ignores borders), `src/components/ui/{button,input-group,switch,toggle}.tsx`, the sonner rules in `src/index.css`, `tests/e2e/gallery-a11y.spec.ts`, `src/components/ui/a11y-classes.test.tsx`, `src/components/ConfirmDialog.test.tsx`.
  - **Tests:** e2e measures every small control's hit area from the padding box (`clientWidth`/`clientHeight` minus insets) and asserts ≥44×44. The contrast helper blends alpha, asserts opaque backgrounds and fails on unparsed colours. ConfirmDialog gets a backdrop-dismiss control test.
- **Owner checkpoint (after M1):** screenshots of `/dev/ui` and the shell (phone and desktop, light/dark, en/he) and how to open it. End the turn and wait.

## MR: Show and Tell redesign (owner decision 2026-12-07)

Re-skins the M1 build from Pit Board to Show and Tell (SPEC §7; `docs/design/SHOW-AND-TELL.md`; mockups `docs/design/show-and-tell.html`). **Runs next, before M2.6**, and must be done before M2.11 and M3, which build screens on it. Behaviour, routes, data and i18n keys are unchanged except where noted. Items SPEC marks *proposed* use the owner's answers to SHOW-AND-TELL.md §9 (recorded in Notes before MR.1 starts). The M2 database and server work is not affected.

- [x] **MR.1 Tokens and fonts** (§7.1, §7.2, §6.13 theme colour)
  - **First:** add the font packages through the dependency-check skill: `@fontsource-variable/rubik` and `@fontsource/dm-mono` (5.3.1, researched 2026-12-07: OFL-1.1, Fontsource repo, registry signatures and provenance). Add both to `scripts/deps-policy.json` with the vetting notes. Remove `@fontsource-variable/{archivo,heebo,red-hat-mono}` from `package.json` and the policy once nothing imports them. `npm run deps:check` green.
  - **Files:** `src/design/tokens.css`, `src/design/fonts.css`, `src/index.css`, `public/theme-boot.js` and `index.html` (theme colours, if they hard-code Pit Board values), `shared/rules/avatar.ts` (+ test), `scripts/deps-policy.json`, `package.json`. Tests: `src/design/theme.test.tsx`, token and contrast tests that assert Pit Board values.
  - **Produces:**
    - The §7.1 tokens on `:root` and `.dark`, exactly as in SPEC: `--bg --panel --surface --ink --muted --line --line-strong --brand --brand-foreground --brand-text --like --nav-on --unread --success --focus --danger`, and the four `--tint-*`. Removed: `--signal --signal-foreground --plate --plate-foreground`.
    - shadcn mapping: `--primary: var(--ink)`, `--primary-foreground: var(--bg)`, `--secondary`/`--muted`/`--accent: var(--surface)`, `--border: var(--line)`, `--input: var(--line-strong)`, `--ring: var(--focus)`, `--destructive: var(--danger)`. Tailwind colours for every token.
    - Fonts: hand-written `@font-face` rules for Rubik Variable (Latin and Hebrew `wght` woff2 files only, `font-weight: 300 900`) and DM Mono 400/500 (Latin). `font-sans` = 'Rubik Variable', system-ui; `font-mono` = 'DM Mono', then 'Rubik Variable' for Hebrew. Remove the `wdth-*` utilities and the Hebrew heading-weight override.
    - The §7.2 type scale and §7.3 radii as tokens (pill, 20, 18, 14, 12–16 px).
    - `tintFor(key: string): 'butter' | 'sky' | 'mint' | 'blush'` in `shared/rules/avatar.ts`: deterministic from a handle or repo name.
  - **Tests:** a contrast test computes every text/background pair listed in §7.1 for both themes and fails under 4.5:1 (3:1 for large text and non-text marks); `tintFor` is stable, spreads across all four tints for the seed handles, and is case-insensitive; no `--signal`/`--plate` left anywhere (architecture test); fonts.css references only Latin and Hebrew files; theme tests still pass.

- [x] **MR.2 Restyled components and the round avatar** (§7.3, §7.4)
  - **Files:** `src/components/ui/*` (button, badge, tabs, toggle, toggle-group, input, input-group, textarea, dialog, sheet, drawer, dropdown-menu, select, switch, tooltip, skeleton, sonner), `src/components/AvatarPlate.tsx` → `src/components/Avatar.tsx` (rename and update every import), `src/components/PageHeader.tsx`, `src/components/ConfirmDialog.tsx`. Tests: `Avatar.test.tsx` (from `AvatarPlate.test.tsx`), `a11y-classes.test.tsx`, `ConfirmDialog.test.tsx`.
  - **Produces:**
    - Button variants: `primary` (ink pill), `secondary` (`--bg` fill, `--line-strong` border), `accent` (`--brand`, only for Post and New post), `text` (`--brand-text`, weight 600), `destructive` (`--danger` text or outline, never filled), plus icon sizes. Pills are 34 px tall inside the shared 44 px hit area (M1.5 utility).
    - Pill tabs (active ink fill with `--bg` text), pill chips, 48 px / 14 px-radius inputs, dialogs with the one allowed shadow (on `--surface` in dark, per the owner's answer).
    - `Avatar`: round, initials (weight 600) on `tintFor(handle)` with `#15171C` text, or the GitHub avatar falling back to initials; sizes 20, 38, 44, 76; an `ink` variant for the current user in the top bar.
  - **Tests:** each Button variant renders its token classes and keeps a 44 px hit area; `destructive` has no fill class; Avatar picks the tint from the handle, shows initials when the image fails, and is round at every size; the confirm dialog's destructive action uses the `destructive` variant.

- [x] **MR.3 App shell: four tabs, floating New post, desktop nav and right rail** (§6.1, §7.4)
  - **Files:** `src/app/layouts/{BottomNav,IconRail,SideNav,RightRail,NavItem,Wordmark,CurrentUserLink,AppLayout}.tsx`, `nav-config.ts`, new `src/app/layouts/NewPostButton.tsx` (+ test), `src/i18n/{en,he}.json` (New post label), `tests/e2e/shell.spec.ts`.
  - **Produces:**
    - Phone: 64 px `--panel` tab bar with four items (Feed, People, Alerts, Profile); active item ink, weight 600, filled icon; Alerts unread badge on `--brand`. The Post tab is gone.
    - `NewPostButton`: 56 px `--brand` circle with a white plus and an accessible name, 16 px from the inline-end edge above the tab bar, with the one allowed shadow. It opens the composer (`/compose` on phones; the compose overlay at ≥ 640 px, keeping the M3.6 note about `/compose` in Notes). Hidden inside the composer and the viewers.
    - Tablet rail: the four items plus a New post button. Desktop: wordmark (23/800), pill nav rows (active on `--surface`), an accent New post button, the current user; right rail cards on `--surface`.
    - Wordmark and page titles per the §7.2 scale.
  - **Tests:** the phone nav has exactly four links in order; the New post button is present on main routes, absent on `/compose` and inside viewers, mirrors to the inline-end side in Hebrew, and opens the composer; e2e `shell.spec.ts` updated for four tabs on `phone` and the New post button on `desktop`, in English and Hebrew.

- [x] **MR.4 Dev gallery, test sweep and visual verification** (§7, §9, §10.1)
  - **Files:** `src/app/dev/UiGallery.tsx` (+ test), `tests/e2e/gallery-a11y.spec.ts`, any remaining test that asserts Pit Board specifics, `CLAUDE.md` only if a rule needs a correction found here.
  - **Produces:** the gallery shows every token (with contrast labels), both fonts, all Button variants, pill tabs and chips, inputs, the round Avatar at each size and tint, and static mockups of the prompt bubble (with Copy prompt and Show full prompt), the output bubble and the repo card in light and dark, LTR and RTL. These static pieces are the reference the M3 post card implements.
  - **Gate:** `npm run verify` green, then a ui-verifier pass of `/dev/ui` and the shell routes against `docs/design/show-and-tell.html` at phone (390 × 844) and desktop (1280 × 800), light and dark, English and Hebrew. Fix what it finds, then tick MR.1–MR.4.

## MC: Community look (owner decision 2026-12-07)

Re-skins the MR build to the Community look (`docs/design/COMMUNITY-LOOK.md`, SPEC §7 as amended 2026-12-07; static preview `.verify/feed-preview-community.html`). Runs in parallel with M2.7 (front-end files only) and must be done before M2.11 and M3. Behaviour, routes and data are unchanged except the phone nav (five tabs, no floating button) and the feed's composer card.

- [x] **MC.1 Tokens, components, shell and gallery in the Community look** (§6.1, §6.3, §7)
  - **Tokens:** every §7.1 value (violet `--brand`/`--brand-text`, `--page`, `--brand-soft`, `--card-shadow`, new ink/muted/line/surface, dark values; `--unread` = `--brand-soft`, `--nav-on` and `--focus` = violet); remove the floating-button tokens (`--fab-*`, phone clearance numbers tied to the FAB); update `src/lib/utils.ts` lists, `scripts/design-tokens.test.ts` (values and the §7.1 contrast pairs), and `.verify`-independent tests.
  - **Components:** Button `primary` = violet pill, `secondary` = violet outline/text, `accent` merged into `primary` (keep the name as an alias only if call sites need it; prefer migrating them), `destructive` unchanged; Tabs underlined (§7.4); feed filter one pill control; Avatar `ink` variant becomes `brand` (violet, white initials) for the current user; cards: a `Card` primitive (white, 16 px, 1 px line, card shadow) used by the right rail now and by M3 posts later; dialogs keep their shadow.
  - **Shell:** phone tab bar with five items (Feed, People, Post, Alerts, Profile; Post links to `/compose`), active violet, upward shadow; remove the floating `NewPostButton` variant and its geometry (keep the rail and side variants as primary violet buttons); desktop nav active rows on `--brand-soft`; page background `--page`; right rail as cards.
  - **Gallery:** the MR.4 reference pieces in the new look: violet PromptBubble, cards, Live **story circles** (`LiveTile` becomes a circle per §7.4; keep its props), a static composer card reference, underlined tabs.
  - **Tests:** update every test that asserts Show and Tell specifics (four tabs, FAB, ink primary, pill tabs, vermilion); e2e `shell.spec.ts` for five phone tabs (Post goes to `/compose`) in en and he; nothing weakened.
  - **Gate:** `npm run verify`, then a ui-verifier pass of `/dev/ui` and the shell against COMMUNITY-LOOK.md and the static preview, phone/desktop × light/dark × en/he.

- [x] **MC.2 Ring P logo and favicon** (§6.13; owner-supplied files in `docs/design/icons/`, rules in its README)
  - Runs after MC.1 is merged (it edits `index.html` and `Wordmark.tsx` too).
  - **Files:** copy `favicon.svg` (replacing the current one), `favicon.ico` and `apple-touch-icon.png` to `public/` (strip the embedded `<metadata>` content-credentials block from the SVG copies if it adds weight; keep the drawing identical); `index.html` gets `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`, `<link rel="icon" href="/favicon.ico" sizes="48x48">` (or `any`) and `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`; new `src/components/LogoMark.tsx`: inline SVG from the README geometry (`currentColor` for the P, `--brand-text` for the dot, `aria-hidden`, never mirrored: `dir="ltr"` and no `rtl:` flip), used before the text in `src/app/layouts/Wordmark.tsx` (and the auth layout header if it shows the wordmark); keep `docs/design/icons/app-icon.svg` noted as the M9.2 PWA source (PLAN M9.2 `public/pwa-icon.svg` = that file).
  - **Tests:** LogoMark renders with `currentColor` and a token class for the dot, has no hex literal, and stays LTR in a Hebrew page; `index.html` references the three icon files and they exist in `public/`; the wordmark's accessible name is still "PromptPit".

## CP: Clean pass and Shelves (owner decision 2026-12-08; the Shelves home and post forms are superseded by MN, 2026-12-09)

> **Superseded 2026-12-09:** the Shelves home, large tiles, prompt cards, compact rows, filter chips, the top-bar New post button and the copy button inside the prompt block give way to the network layout (MN below). Tokens, type scale, radii, the direction rule and the prompt and output block looks from CP.1 to CP.3 stay.

`docs/design/CLEAN-PASS.md` (SPEC §6, §7, §9 as amended) with mockups `docs/design/clean-pass-shelves.html` and the approved preview `.verify/feed-preview.html` (screenshots `.verify/clean-pass/`). CP.1 to CP.3 need no data and run now; the home screen and post page themselves are M3 (they need M2.9 to M2.11). Routes, query params, data and fonts do not change.

- [x] **CP.1 Tokens, type scale, radii, colour roles, text direction** (§7.1–§7.3, §9)
  - `--brand-line`; dark tints and dark `--on-tint`; the §7.2 type roles only; radii pill / 16 (`card`) / 12 (`panel`), removing `bubble`, `tile`, `input`, `cover`, `tail`; secondary Button neutral; Avatar: current user on their own tint (drop the `brand` and `onTint` variants if unused), no initials below 28 px; chips (current = `--ink` fill); update `utils.ts` lists, contrast tests (all new pairs in both themes) and component tests.
  - `shared/rules/direction.ts`: `textDirection(text: string, uiDir: 'ltr' | 'rtl'): 'ltr' | 'rtl'` per CLEAN-PASS §7, tests first, including `"No date" במקום לנחש, זה השינוי הכי חכם פה` → rtl.
- [x] **CP.2 Shell** (§6.1)
  - One `TopBar` from 640 px (logo, Home, People, Alerts with badge, primary New post, own avatar to Profile); phone top bar with the logo only; Profile tab with a 28 px avatar; remove `SideNav`, `IconRail`, `RightRail` and the 1024 px column layout; content max 1184 px; tapping Home/Feed on home scrolls to top. i18n `nav.home` for the top-bar link (tab stays "Feed"). e2e `shell.spec.ts`, en and he.
- [x] **CP.3 Post forms (presentational) and gallery** (§6.4.3, §6.5.3)
  - `src/features/post-card/`: `PromptBlock` (replaces `PromptBubble`; clamp prop 3 | 5 | none; Copy → Copied 2 s; failure toast), `OutputBlock` (replaces `OutputBubble`), `PromptCard`, `PostRow`, `LikersLine` (plurals en and he); `src/features/github/RepoCard`; `src/features/live/LargeTile` (replaces `LiveTile`). Props are plain data; no data hooks. i18n for every string. Gallery shows each in light/dark, LTR/RTL. Sanitized Markdown with tables is M3.3.
  - Gate for CP: `npm run verify`, then ui-verifier on `/dev/ui` and the shell.
  - **For owner review (Hebrew wording):** short-time units "שע׳" (hours), "ימ׳" (days), "שב׳" (weeks); button names "העתקה של הפרומפט", and like and comment names with digits for 1 and 2 ("לייק, 1 לייק").

## MN: Network layout (owner decision 2026-12-09)

`docs/design/NETWORK.md` (wins where SPEC or CLEAN-PASS differ; SPEC §6.1, §6.3, §6.4.3, §6.5.3, §6.7, §6.9, §7.4 and §13.1 amended) with mockups `docs/design/network.html` and the skill `.claude/skills/promptpit-design/`. **Do not change** any value in `src/design/tokens.css`, `LogoMark`, `docs/design/icons/` or the icons in `public/`. The only new colours are the GitHub language dots, kept in `src/design/` (NETWORK §9). Every task: failing test first, then spec review; one implementer at a time. Delete a Shelves-only component only when nothing imports it.

**Superseded by MN:** CP.2 (top bar items and the New post button), CP.3 (`PromptCard`, `PostRow`, large tiles, the Copy button inside `PromptBlock`), M3.5 (Shelves `HomePage`, filter chips), the M3.3 static repo card (becomes the attachment and the project card), M2.x/M3.x notes about shelves. M5.3 comes back (below).

- [x] **MN.1 Shell: five-item top bar and three columns** (§6.1; NETWORK §2)
  - `TopBar` from 640 px: mark and wordmark at the inline-start; Feed, People, Post, Alerts (unread badge), Profile (avatar 28) at the inline-end, 22 px icon over a 12 px label, at least 76 × 60 px, active `--brand-text` weight 600 with a 2 px `--brand-mark` bar; Post opens the composer dialog; no New post button.
  - From 1120 px three columns in max 1176 px (232 / up to 560 / 288, 24 px gaps) with slots for the profile summary and side column; 640 to 1119 px one centred column (max 560). Phone unchanged.
  - Tests: component tests per width, RTL; `shell.spec.ts` updated at 390, 820 and 1280 px.
- [x] **MN.2 The post card (one form)** (§6.4.3, §6.5.3, §6.7; NETWORK §4)
  - Header with meta by type, caption, body by type (prompt block with clamp and "Show full prompt"; output clamp; repo attachment with Open app or View code; project card with tint band, meta row and language dot; video, link, text as before), counts row with likers line, action bar (Like, Comment, Copy prompt), phone full-bleed variant. Gallery states in `/dev/ui`.
  - Tests: each type, each state (liked, copied, clamped, no counts), he and en plurals, double-tap Like and Copy.
- [x] **MN.3 Home** (§6.3; NETWORK §3, §5)
  - Composer card with the three shortcuts; tabs with the "All posts" menu; "N new posts" pill; phone Live row; one feed of post cards (10 at a time, skeletons); side columns (profile summary, Live this week, People in your cohort with Add friend); empty states.
  - Delete the Shelves-only components and strings once unused. `home.spec.ts` rewritten, en and he.
  - Notes (2026-12-10): new route `GET /api/data/users/:id/post-counts`. A Live this week row opens the app in a new tab until the live-app viewer (M6) exists; the count and rows are cohort-wide on both tabs. Prompts and Projects in the profile summary both open the profile's Posts tab (MN.5 may add anchors). `home.spec.ts` and the selector updates in the compose, post and gallery-a11y specs have **not been run** (run them in MN.4).
- [x] **MN.4 Checkpoint: owner review** (home approved by the owner, "looks good continue"). Screenshots of home at 390, 820 and 1280 px, light and dark, en and he, saved under `.verify/network/`; **stop and wait for the owner's OK** before MN.5.
- [x] **MN.5 Profile and post page** (§6.9, §6.4.3; NETWORK §6, §7)
  - Profile: header card (band, avatar 112, name, handle, bio, inline counts, friend action or Edit profile), tabs Posts and Friends, Projects card (grid, 2 columns from 640 px) then post cards. Post page: Back, one post card up to 720 px, no clamps, comments and the comment field. People and Alerts rows follow NETWORK §4 and §5.
  - Gate: `npm run check`, e2e for home, the post page and the profile, ui-verifier across phone/desktop, light/dark, en/he; screenshots under `.verify/network/`.

## MS: GitHub and Google sign-in (owner decision 2026-12-10)

Design: `docs/superpowers/specs/2026-12-10-social-sign-in-design.md`. Task steps: `docs/superpowers/plans/2026-12-10-social-sign-in.md`. Runs after M3 and before the first deploy.

- [x] **MS.1** Server: sign-in and sign-up behind the invite code (§6.2). Done 2026-12-10 (8c05b9d, 1b17f90; reviewed).
- [x] **MS.2** Server: connect, accounts list, reset, block (§6.12). Done 2026-12-10 (7018b1b, 35321e4; reviewed).
- [x] **MS.3** Data layer (§8.3). Done 2026-12-10 (8c14f8e, 5e9a676; reviewed).
- [x] **MS.4** Sign in and Create account screens (§6.2). Done 2026-12-10 (8b4da63, e3b77af, 75e5902, bd251d8; reviewed).
- [x] **MS.5** Settings: connected sign-ins and admin accounts (§6.11, §6.12). Done 2026-12-10 (3f015b5, 7843ead; reviewed).
- [x] **MS.6** e2e, spec amendments and owner setup (§13.1). Done 2026-12-10 (e9122d3; fixes 9f2ca56, 6664687; code review fixes 952b567, b3f1a00, reviewed; test timing 39e1fb1).
  - **Gates:** server+db 1122/1122 and web 1086/1086 (b3f1a00); e2e desktop 123 passed, 19 skipped (39e1fb1, two shards); e2e phone 88 passed, 1 failed on mid-animation measuring, that test then 3/3 in en and he; ui-verifier no blocker or high (`.verify/MS/`); `/code-review medium` 4 findings, all fixed; build and deps:check pass. No real GitHub or Google round trip yet (needs the owner's OAuth apps).
  - **Polish fixed 2026-12-10** (eda73f7 reviewed; ae75d87 sibling spots): focus kept on refused provider, Connect and submit buttons; empty-field placeholders follow the page direction; dark-dialog edges on Output and the detected-repo box; wrapped names in the Hebrew admin list; violet language toggle. Then: web 1101/1101, e2e phone 89 passed, desktop 123 passed, none failed; checked by eye (`.verify/MS/MS-fix-*`).
  - **Open minor:** if ending a sign-in try fails (lock timeout or database error), that wrong password is not counted (`api/_auth/handler.ts`, `lockout.ts`; fix: record it without the lock). The two-transaction sign-in claim is not yet timed against Neon (check at M10.2).
  - **Open for the owner:** `/sign-in/email` is 20 per quiet minute per IP and `/change-password` 3 per 10 s per IP (a class on one address can hit both); a GitHub/Google-only account cannot have one connection removed except by Block; create the admin account before sharing the invite code, then connect Google or GitHub with the same address in Settings and sign in with it once: an `ADMIN_EMAILS` address is admin only once GitHub or Google has verified it (SEC.1), so a password-only account stays a member.

**Carried to later tasks:** M8.2 (the accounts and connected sign-ins cards exist), M9.2 (`navigateFallbackDenylist`), M9.5 (`check-secrets` names), M10.1 (the owner's OAuth setup).

- [x] **MS.7 Profile menu with Sign out** (owner decision 2026-12-10, §6.1): the Profile item in the top bar and tab bar opens a menu with My profile, Settings and Sign out. Done 2026-12-10 (999446e, dc9b497; reviewed). web 1149/1149; e2e shell, auth and social pass on phone and desktop. Open minor: a very fast second Sign out press between the request finishing and the page changing sends another (harmless) sign-out.

## MW: Sign-in pages and Pit (owner decision 2026-12-10)

Design: `docs/design/SIGN-IN.md` (wins over SPEC for `/welcome` and `/welcome/create` until MW.1 amends it), mockups `docs/design/sign-in.html`, mascot files `docs/design/mascot/`. Colours, logos, fonts, existing strings and every sign-in behaviour stay as they are; no value in `src/design/tokens.css`, `LogoMark`, `GoogleLogo`, `docs/design/icons` or the icons in `public/` changes.

- [x] **MW.1 Spec and design skill** Done 2026-12-10 (5b4709f; reviewed). (§6.2, §7, §13.1): SPEC §6.2 page layout (provider buttons below the submit, side by side); §7 the display title on the sign-in pages only, the frosted card and Pit; a dated §13.1 entry; SIGN-IN.md §8 into `.claude/skills/promptpit-design/SKILL.md`; commit the design files.
- [x] **MW.2 Pit** Done 2026-12-10 (c764c55; reviewed). (`src/design/Mascot.tsx` from `docs/design/mascot/pit-themed.svg`): token colours (fixed colours only for Pit's own white shapes, kept in `src/design/`), `size` and `extras` props, never mirrored, `aria-hidden` by default, no extras under 200 px; in the `/dev/ui` gallery in light, dark, LTR and RTL.
- [x] **MW.3 Page and card** Done 2026-12-10 (6dddb27, 58845a6; reviewed). Owner decisions: show/hide keeps the changing name and has no `aria-pressed`; no confetti at 640–1023 px. (SIGN-IN.md §2, §3, §6, §7): tinted page, frosted card, Pit with confetti from 1024 px and on the card's top edge below that; app icon, display title, show/hide password (`aria-pressed`, accessible name), the side-by-side provider row (`SocialButtons` `below`), new footers, four new strings in en and he. Every existing auth test keeps passing; new tests for show/hide and for the provider row below the submit.
- [x] **MW.4 Gate:** Done 2026-12-10. `npm run check` 2303/2303 at 6dddb27, web 1186/1186 at 58845a6 (that fix touched only src, tests and docs); e2e auth+social 48 passed, none failed (24 phone, 24 desktop) at 58845a6; ui-verifier 24 views plus a recheck of the fixes, all pass. Open minor: Create scrolls only the invite input into view, so its label can sit just above the screen. `/welcome` and `/welcome/create` match `docs/design/sign-in.html` at 390, 820 and 1280 px, light and dark, en and he (screenshots `.verify/sign-in/`); `npm run check` and the auth e2e specs green.

## MP: Pit in the app (owner decision 2026-12-10)

Design: `docs/design/MASCOT.md`, mockups `docs/design/pit-in-app.html`, files `docs/design/mascot/pit-<expression>-themed.svg`. Runs after MW (which creates `src/design/Mascot.tsx`). Colours, logos, layout, existing strings and behaviour don't change. Pit never appears in the feed, post cards, dialogs, toasts or forms, never twice on a screen, never while loading.

- [x] **MP.1 Spec, skill and expressions** Done 2026-12-10 (acda1ca, 21d9029; reviewed). (§6.3, §6.8, §6.9, §6.10, §6.13, §7.4, §13.1): amend SPEC; MASCOT.md §6 into the design skill; commit the design files; `Mascot` `expression` = wave-card, wave, rest, offline, error, lost from the themed SVGs, every one in the `/dev/ui` gallery in light and dark.
- [x] **MP.2 Empty and problem states** Done 2026-12-10 (a7ab03b; reviewed). Kept existing extra actions where §3 lists one or none (Find people on Alerts-none, own Profile-no-friends and profile not found; Clear filter beside Find people), since behaviour doesn't change; owner may ask to drop them. (MASCOT.md §3): `DataStates` gets an optional `mascot` prop and the §3 layout; used on every screen in the §3 table; strings `alerts.emptyHint`, `feed.empty.noFriendsHint`, `states.offlineHint`. Includes the app-start `OfflineNotice` (no connection and no session) with `offline` (§3 table, added 2026-12-10). Tests that each state shows the right expression and none shows while loading.
- [x] **MP.3 New-member card** Done 2026-12-10 (ca2f796, 0d39927; reviewed). "No posts" uses a new `PostCounts.posts` total. (MASCOT.md §4): shown only while the person has no posts; side column from 1120 px, top of the feed column below; strings `feed.start.*`. Tests that it disappears after the first post.
- [x] **MP.5 Loading screen** Done 2026-12-10 (78df1ee, df36eb1, 300b92c, 6801dc6; reviewed). The session read and the loading screen now start while the first page's code loads (it was too late on a slow start); a route error page shows Pit (offline/error) with Retry and Back to feed, inside the shell for page failures. (MASCOT.md §5, owner decision 2026-12-10): replace `ShellSkeleton` with the walking Pit, shown only after 400 ms; the `walk` expression and its keyframes from `docs/design/mascot/pit-walk-themed.svg`; reduced motion = Pit standing still; `role="status"` named by `auth.loading`. Record the SPEC §7.3 motion exception in §13.1. Tests: nothing shows before 400 ms, Pit after it, no animation with reduced motion, the status keeps its accessible name, and no page above renders a walking Pit.
- [ ] **MP.4 Gate** (after MP.5): `npm run check` 2455/2455 at 6801dc6. Screenshot pass at 0d39927: all states pass (`.verify/pit/`). e2e at 0d39927: 167 passed, 15 failed (12 loading-screen, since fixed in 300b92c; 3 likes, likely the parallel screenshot pass); the rerun after the fixes was stopped for low memory. **Open:** the e2e rerun and a loading-screen and error-page screenshot recheck. the screens, including the loading screen, match `docs/design/pit-in-app.html` in light and dark, en and he (screenshots `.verify/pit/`); `npm run check` and the e2e specs for home, alerts, people and profile green.

- [x] **MN.6 People** (owner request "update all the other screens"; builds **M5.1** in the network layout, NETWORK §7)
  - Notes (2026-12-10): e2e is `tests/e2e/people.spec.ts` (not `friends.spec.ts`). The M5.1 "Act as" flow is not covered, since that dev tool does not exist (M2.12): Accept is tested with a new account answering its welcome request, followed by that friend's post on the Friends feed. Add friend is neutral in rows (NETWORK §5, §7). Screenshots: `.verify/network/people-*.png`.
- [x] **MN.7 Alerts** (builds **M8.1** in the network layout)
  - Notes (2026-12-10): `GET /api/data/notifications` rows of type `comment` now carry `quote` (the newest comment of the alert's people up to its latest activity, 200 characters). The unread dot is `--brand-mark` (§7.1: dark `--brand` is under 3:1 on the unread row). The nav badge keeps MN.1's "99+" (M8.1 says "9+"; **open for the owner**). Accepting in a row does not mark it read (§6.10: tapping and Mark all as read do). "Simulate activity" does not exist (M2.12), so `alerts.spec.ts` makes its own alerts. In the full `npm run check` one Vitest worker crashed while starting `api/_test/harness.db.test.ts`; that file passed alone (29/29). Screenshots: `.verify/network/alerts-*.png`.
- [x] **MN.8 Settings and profile editing** (builds **M8.2** and the rest of **M5.2** in the network layout)
  - Notes (2026-12-11; 771613d, fd6b0bb; reviewed): Settings is one column of cards (Profile, Language, Theme, Alerts, Install, Account, Connected sign-ins, Accounts for admins); `ProfileEditForm` in `src/features/profile/`; anchors focus the section heading (`useSectionAnchor`). Deferred: Demo tools and `#demo` move to **M2.12** (its routes don't exist); Install stays a placeholder plus Storage used until **M9.3**; the language choice stays device-only (profile `locale` is not written). Connected sign-ins is its own card below Account (§6.11 puts it inside Account). Admin Accounts reuses `AdminAccounts.tsx`. The M8.2 "like alert off makes no alert" rule is covered on the server (`likes.db.test.ts`, `notifications.db.test.ts`), not with a client fake. Alert switches are optimistic. e2e: `tests/e2e/settings.spec.ts`. Screenshots: `.verify/network/settings-*.png`.
- [x] **MN.9 Sign-in, create account, onboarding, composer, not-found:** bring to the network layout look. Sign-in, create account and not-found were redone by MW.3 and MP.2; this task restyles the onboarding form (switch `/onboarding` to `ProfileEditForm` where its fields match, keeping MP.5's RequireSession and LoadingScreen) and the composer.
  - Notes (2026-12-11; 6696a69, e02732a; reviewed): onboarding and Settings share `ProfileFields` (not the whole `ProfileEditForm`: onboarding keeps `completeOnboarding`, the language radio and "Finish setup", and has no Name or Website). Onboarding's `AuthLayout` card is solid `bg-bg` with `text-title`, since §7.6 keeps the frosted card and the display title for the two sign-in pages. The composer gets tinted icon squares on the type pills (network.html shows only the home composer card, so the dialog and `/compose` reuse its tokens). Screenshots: `.verify/network/onboarding-*`, `composer-*`.
- [x] **MN.10 Design skill** updated to the screens as built (`.claude/skills/promptpit-design/SKILL.md`). Done 2026-12-11 (70f837a, corrected in e02732a).
  - **Gate:** `npm run check` 113 files, 2500/2500 at e02732a. e2e per task: settings + profile 80/80 (771613d), settings 52/52 (fd6b0bb), auth + compose 38 passed, 2 skipped (e02732a). **Open:** one combined e2e rerun of home, post, profile, shell, people, alerts, settings, auth, compose and gallery-a11y on the final commit (stopped for low memory), then a ui-verifier pass.

## SEC: Pre-publish security fixes (owner decision 2026-12-11)

Found in a security review before publishing. Each fix is its own commit; SPEC §13.1 (2026-12-11) records them.

- [x] **SEC.1 Admin role needs a verified email** (§6.2, §6.12, §8.6): `roleFor(email, emailVerified)` in `api/_auth/auth.ts` grants `admin` only when the address is in `ADMIN_EMAILS` and `emailVerified === true`, at user creation and at every sign-in (it promotes and demotes: an admin password reset marks the email unverified, so that account is a member again at its next sign-in). An email + password sign-up is a plain member. Tests: `api/_auth/auth.db.test.ts` (roles); test helper `app.signUpVerified`; e2e global setup marks `admin@e2e.test` verified in the local e2e database.
- [x] **SEC.2 Test files must not deploy as functions** (§8.5): Vercel makes a function of every non-`_` code file under `api/`; `api/test/` (13 files) and `api/auth/index.test.ts`, `api/data/index.test.ts` would have shipped (17 > the Hobby limit of 12). `api/test/` is now `api/_test/`, the two entry tests are `api/_auth/entry.test.ts` and `api/_data/entry.test.ts`, and `api/_lib/entries.test.ts` (server project) fails on a deployable test or harness file or more than 12 entries.
- [x] **SEC.3 Security headers** (§8.5): `vercel.json` `headers` for every route: CSP (`default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'` because libraries inject `<style>` elements, `img-src 'self' https: data: blob:`, `media-src`, `font-src 'self'`, `connect-src 'self'`, `frame-src https:`, `object-src 'none'`, `base-uri`, `form-action 'self'`, `frame-ancestors 'none'`), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`. Test: `scripts/vercel-config.test.ts`. Checked against the built app in Chromium with the header served: no violation except zod's caught `new Function` probe (harmless; zod falls back).

## RD: Render deploy (owner decision 2026-12-11)
**Design:** `docs/superpowers/specs/2026-12-11-render-deploy-design.md` (approved 2026-12-11). It **replaces** the Vercel parts of M9.5, M10.1 and M10.2. RD runs **before** M10 and before the three 2026-12-11 feature specs (images and mentions, realtime and chat, code market), which assume one long-lived Node server.
**Goal:** one free Render web service serves the SPA and `/api/data/*`, `/api/auth/*` from one origin against Neon free. Local dev, tests and e2e are unchanged.
**Deploy stack (owner decision 2026-12-11):** **Render** (free web service: the app and the API), **Neon** (free Postgres: all data and image records) and **AWS S3** (private bucket for image files, with the thumbnail Lambda, AWS Free plan only). Render and Neon go live in RD. S3 joins with the images milestone: then the Render service gets `AWS_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` (`sync: false`), the bucket CORS allows the Render origin, and the CSP `connect-src` adds the bucket origin. All three live in one region (default Frankfurt). Design: the "Deploy stack" section of the RD design.
**Global constraints (RD):**
- No new dependency. Node built-ins only (`node:http`, `node:fs`, `node:path`, `node:stream`).
- `server/` is type-checked with `tsconfig.node.json` (`module: nodenext`, explicit `.ts` import extensions, `erasableSyntaxOnly`) and runs with Node's built-in type stripping. `engines.node` becomes `"24.x"` (local is 24.14).
- Render build: `npm ci --include=dev && npx vite build` (no `tsc -b` on the 512 MB instance; `npm run verify` runs locally before every deploy). Start: `npm start` = `node server/index.ts`.
- The request origin comes from `BETTER_AUTH_URL`, never from `Host`. Errors are logged by error name only (the `logFailure` rule).
- `api/data/index.ts` and `api/auth/index.ts` stay the only two entries.
**Review focus (RD):**
1. Encoded traversal in static paths (`/%2e%2e/package.json`, `/..%5c..%5cserver/index.ts`, `/assets/%00`): 404, never a file outside `dist/`. Test in RD.3.
2. A missing hashed asset (`/assets/old-abc.js` after a deploy) returns **404**, not `index.html`, so a stale tab fails loudly instead of running HTML as JavaScript. A deep link (`/u/maya`, `/p/01H...`) returns `index.html`. Test in RD.3.
3. Forged `Host`, `X-Real-IP` and `X-Vercel-Forwarded-For` headers don't change the request origin or the rate-limit IP. Tests in RD.1 and RD.3, and a live check in RD.5.
4. A client that aborts during a POST body, or sends a body to a GET, doesn't crash the process (an unhandled `error` on the request stream would stop the whole site). Test in RD.3.
5. `RENDER=true` in a local env file doesn't switch off the remote-database refusal or turn on production mode. Test in RD.2.

- [x] **RD.1 Shared Node ↔ Web adapter** (§8.7; design step 1)
  - **Files:** create `server/adapter.ts` and `server/adapter.test.ts`. Modify `vite/api-dev-plugin.ts` to import from it (delete its local `toRequest`, `writeResponse`, `sendJson`, `logFailure`), `tsconfig.node.json` (`include` += `"server"`), and `vitest.config.ts` (the `server` project's `include` += `'server/**/*.test.ts'`).
  - **Produces (binding):**
    - `toRequest(req: IncomingMessage, origin: string): Request`. The URL is `new URL(req.url ?? '/', origin)`. The body streams for methods other than GET and HEAD (`duplex: 'half'`). The dev bridge passes `` `http://${req.headers.host ?? 'localhost'}` `` (unchanged behaviour). The production server passes `serverEnv().authUrl`.
    - `writeResponse(res: ServerResponse, response: Response, headOnly: boolean): Promise<void>`. Multiple `Set-Cookie` values are kept.
    - `sendJson(res, status, code, message, extra?)` and `logFailure(what, error)`, moved unchanged.
    - `API_METHODS`, re-exported by the plugin for its existing tests.
  - **Tests (`server/adapter.test.ts`):** `toRequest` with `Host: evil.test` and origin `https://pp.onrender.com` gives `url.origin === 'https://pp.onrender.com'`. A POST body arrives as text. Repeated headers are appended. `writeResponse` keeps two `Set-Cookie` values and sends no body for HEAD. `logFailure` prints the name and never the message of a non-`ConfigError`. The existing `vite/api-dev-plugin.test.ts` stays green, unchanged.
  - **Check:** `npm run check`. Commit `feat(RD.1): shared node adapter for the dev bridge and the server (§8.7)`.

- [x] **RD.2 "Deployed" means Vercel or Render** (§8.6; design step 2)
  - **Files:** `api/_lib/env.ts` (+ `env.test.ts`), `vite/api-dev-plugin.ts` (`loadServerEnv`), `api/_test/guard.ts` (+ its test), every reader of `onVercel` (`grep -rn onVercel api vite scripts`).
  - **Produces (binding):** `ServerEnv.deployed: boolean` replaces `onVercel` (`VERCEL === '1' || RENDER === 'true'`). Messages say "deployed" (`'BETTER_AUTH_URL must be https when deployed'`). `loadServerEnv` skips `RENDER` as it skips `VERCEL`. The guard deletes `env.RENDER`.
  - **Tests:** `serverEnv({ RENDER: 'true', DATABASE_URL: <neon-like url>, ... })` is deployed: no dev defaults, `devTools === false`, https required, the secret required. `RENDER: 'false'` or `'1'` is **not** deployed. `loadServerEnv` with `RENDER=true` in a temp `.env` leaves `target.RENDER` undefined. The guard removes `RENDER`. Every existing `VERCEL` test stays.
  - **Check:** `npm run check`. Commit `feat(RD.2): treat RENDER=true as deployed (§8.6)`.

- [x] **RD.3 Production server** (§8.5, §8.8; design steps 1 and 8)
  - **Files:** create `server/app.ts` (`createApp`), `server/static.ts`, `server/headers.ts`, `server/client-ip.ts`, `server/index.ts` (entry), and `server/*.test.ts`. Create `api/_data/routes/health.ts` (+ `health.test.ts`) and register it first in `createDataRoutes`. In `package.json`: `"start": "node server/index.ts"`, `"engines": { "node": "24.x" }`.
  - **Produces (binding):**
    - `createApp(opts: { distDir: string; origin: () => string; data: Handlers; auth: Handlers }): (req: IncomingMessage, res: ServerResponse) => Promise<void>`, where `type Handlers = Partial<Record<'GET'|'HEAD'|'POST'|'PUT'|'PATCH'|'DELETE', (r: Request) => Promise<Response>>>`. `server/index.ts` passes the two entry modules (static imports), `origin: () => serverEnv().authUrl`, `distDir: <repo>/dist`, and listens on `Number(process.env.PORT ?? 3000)` at `0.0.0.0`.
    - Routing: `/api/data` and `/api/data/*` go to `data`, and `/api/auth/*` to `auth`, with the original URL (no `__path`). HEAD falls back to GET without a body. A missing method gives 405 with `Allow`. Any other `/api*` gives a JSON 404 `not_found`. A thrown handler gives 500 `server_error` plus `logFailure`.
    - `clientIp(req): string` in `client-ip.ts`: the rightmost `X-Forwarded-For` entry, else `req.socket.remoteAddress`, else `'unknown'`. Before the handler, `createApp` deletes the client's `x-real-ip` and `x-vercel-forwarded-for` and sets `x-real-ip` to `clientIp(req)` (`IP_HEADERS` in `api/_auth/auth.ts` is unchanged).
    - `serveStatic(distDir, pathname, method, res): Promise<boolean>`: decode once, reject `\0` and any resolved path outside `distDir` (404), and serve the file when it exists. `/assets/*` that doesn't exist gives 404 (JSON-free plain 404). Any other path with no file gives `dist/index.html`. MIME table for html, js, css, svg, png, ico, webmanifest, json, woff2, txt and webp (the builder may add more). `Cache-Control`: `/assets/*` `public, max-age=31536000, immutable`; `index.html`, `sw.js`, `registerSW.js` and `manifest.webmanifest` `no-cache`; others `public, max-age=3600`. HEAD sends headers only.
    - `securityHeaders(): Record<string,string>` in `headers.ts`: exactly the SEC.3 set from `vercel.json` (CSP value copied verbatim, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`), applied to **every** response (static, API, errors). M9.5 later edits this function, not `vercel.json`.
    - Health: `GET /api/data/health` gives 200 `{ data: { ok: true } }` and `Cache-Control: no-store`, with **no session and no database access** (so Render's health check never wakes Neon).
    - Request-stream errors (`req.on('error')`, client abort) are caught, and the process stays up. `server/index.ts` also logs and keeps running on `unhandledRejection` (name only).
  - **Tests (`server/app.test.ts` with a temp `dist/` holding `index.html`, `assets/app-abc.js`, `sw.js`; fake handlers):**
    - `/` and `/u/maya` give `index.html`, `text/html`, `no-cache`. `/assets/app-abc.js` gives JS with `immutable`. `/assets/missing.js` gives 404. `/%2e%2e/package.json`, `/..%5cpackage.json` and `/a%00b` give 404.
    - `/api/data/posts?x=1` reaches `data.GET` with `url.href === 'https://pp.test/api/data/posts?x=1'` even with `Host: evil.test`. `/api/nope` gives a JSON 404. `DELETE` on auth gives 405 with `Allow`. A throwing handler gives 500 `server_error` and the log line holds no error message. HEAD on `/api/data/health` gives no body.
    - Every response (including the 404 and 500) carries the five security headers.
    - A client `X-Real-IP: 1.2.3.4` with `X-Forwarded-For: 9.9.9.9, 5.6.7.8` gives the handler `x-real-ip: 5.6.7.8`. A forged `x-vercel-forwarded-for` is removed.
    - An aborted POST (destroy the request mid-body) gives no crash, and the next request is still served.
    - `health.test.ts`: 200 without a cookie, and the route's deps are never called.
  - **Check:** `npm run check`. Then a local production smoke run against the Docker database: `npm run build`, then `npm start` with `PORT=4173` and `BETTER_AUTH_URL=http://localhost:4173`, **without** `RENDER` (a deployed run requires https, which localhost lacks). Open `/welcome`, sign up with `local-invite`, see the feed, and refresh on `/people`. Then run `RENDER=true npm start` with no other variables and confirm that it exits at the first API request with the `ConfigError` naming `DATABASE_URL`. Record it in the report. Commit `feat(RD.3): production Node server for Render (§8.5, §8.8)`.

- [x] **RD.4 Render blueprint, Vercel removal, docs** (§8.8; design steps 3, 4, 6, 7)
  - **Files:** create `render.yaml`. Delete `vercel.json` and `scripts/vercel-config.test.ts` (its assertions now live in `server/headers`/`app` tests). Update `api/_lib/entries.test.ts` (keep the two-entry rule and explain that it now guards the server's static imports; remove the "Hobby 12" wording but keep the limit as a sanity cap). Also `api/data/index.ts` and `api/auth/index.ts` comments, `api/_data/router.ts` comments (the `__path` shape stays supported and is tested, but is no longer used in production), `.env.example`, `README.md`, `.gitignore` (`.env.production.local` stays ignored), `CLAUDE.md` (the api/ line, Secrets, Commands `npm start`), SPEC §8.2, §8.6, §8.8, §11 and §13, and this PLAN: M9.5's Files line (`server/headers.ts` instead of `vercel.json`) and M10's owner checkpoint (Render + Neon steps below).
  - **`render.yaml` (binding):** one `web` service, `runtime: node`, `plan: free`, `branch: phase-1` (the owner may change it), `buildCommand: npm ci --include=dev && npx vite build`, `startCommand: npm start`, `healthCheckPath: /api/data/health`, `autoDeploy: true`, and `envVars` for `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `INVITE_CODE`, `ADMIN_EMAILS`, `GITHUB_TOKEN`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, each `sync: false`. No values in git. Region: the same as the Neon project (the owner picks; `frankfurt` default).
  - **Test:** `scripts/render-config.test.ts` parses `render.yaml` with a minimal line reader (no YAML dependency; the file stays flat) and asserts the start command, build command, health path, `plan: free`, and that every variable is `sync: false` with no `value:`.
  - **README:** the production URL (filled in at RD.5), the invite code from the admin, "the first visit after a quiet period can take up to a minute (free hosting wakes up)", installing on phones, and local development as before.
  - **Check:** `npm run verify` green. `grep -ri vercel` over `src/`, `server/`, `api/` (excluding the `__path` compatibility comment and `x-vercel-forwarded-for` stripping) finds nothing. Commit `feat(RD.4): Render blueprint, remove vercel.json, docs (§8.8)`.

- [ ] **RD.5 Owner checkpoint, first Render deploy, smoke test** (replaces M10.2; runs after RD.4 and the owner's go)
  - **Owner steps** (secrets never pass through chat):
    1. At neon.tech, create a free project in the chosen region. Copy the **pooled** and **direct** connection strings.
    2. Rename any production `.env` to `.env.production.local`. Put `DATABASE_URL_UNPOOLED` (direct) and the other variables there for `db:* --remote`.
    3. Run `! npm run db:migrate -- --remote`, then `! npm run db:seed -- --remote` (each prints only the host).
    4. At render.com, create a **Blueprint** from the repo (`render.yaml`). Enter each variable in the dashboard: `DATABASE_URL` = pooled, `BETTER_AUTH_URL` = `https://<service>.onrender.com`, a fresh `BETTER_AUTH_SECRET`, `INVITE_CODE`, `ADMIN_EMAILS`, and the GitHub and Google values if used.
    5. OAuth callbacks on the live origin: `https://<service>.onrender.com/api/auth/callback/github` (the live GitHub OAuth app) and `.../callback/google` (added to the Google client).
  - **Smoke (orchestrator, after the deploy is green):**
    - `curl -s -o /dev/null -w "%{http_code}" <url>/api/data/feed` gives `401`.
    - `<url>/api/data/dev/reset` gives `404`.
    - `<url>/api/data/health` gives `200`.
    - Response headers include the CSP.
    - `<url>/u/anyone` returns HTML.
    - A forged `X-Real-IP` doesn't change the sign-in rate-limit bucket (wrong sign-ins sent with a different forged value each time still reach the sign-in limit of `api/_auth/auth.ts`).
    - Then the ui-verifier signs up with the invite code (the owner's throwaway email), runs onboarding, sees the feed, composes, signs out and back in, and switches to Hebrew.
    - The owner opens the URL on a second device and sees the post.
  - Record the results, the cold-start time after sleep and the URL in Notes. M10.3 stays as written, with "`vercel deploy --prod`" replaced by "push to the deploy branch (Render auto-deploys)".

## AWS: S3 setup script (owner request 2026-12-11)
**Design:** `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md` (Non-goals "`npm run aws:setup`", Constraints "AWS free tier only" and "AWS for development and tests too", "Upload and read", "Development and test buckets"). AWS.1 is the design's IM.23, pulled forward so the owner can create the buckets before the images milestone. It runs in its own worktree (branch `aws-setup`), because it shares no code with RD.
**Goal:** the owner runs `npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address>` (dry run), then with `--apply`, then with `--verify`, and gets the `-dev` and `-test` buckets, the `promptpit-dev` IAM user, its keys in `.env.local` (never printed) and a zero-spend budget. Without `--dev` the same script sets up the production bucket and the `promptpit-app` user for `.env.production.local`.
**Global constraints (AWS):**
- No new npm dependency. Node built-ins only. The script drives the AWS CLI v2 (`aws`) with the owner's own profile through `child_process.spawn` with an argument array (never a shell string). JSON documents go to the CLI as `file://` temp files in `os.tmpdir()`, deleted afterwards.
- AWS free tier only (design rule, wins over everything): S3, IAM, Budgets and the Free Tier API only. No KMS, no versioning, no CloudWatch, no other service. The Lambda (role, function, trigger) is **not** part of AWS.1: it needs the zip from the images milestone. The script prints "Lambda: not set up yet (images milestone)" and the images milestone extends the script.
- Secrets: the secret access key is never printed, logged, put in an error message or written anywhere but the env file. The env file is merged (other lines kept, the AWS keys replaced). Only the key **id**'s last 4 characters may be printed.

- [x] **AWS.1 `npm run aws:setup`** (design: Non-goals, Constraints, "Development and test buckets")
  - **Files:** create `scripts/aws-setup.mjs` (CLI entry: parse args, find `aws`, run, exit code), `scripts/aws-setup-lib.mjs` (pure functions and `runSetup` with an injected `aws` runner and file system) and `scripts/aws-setup.test.ts` (server project; no AWS, no Docker). Modify `package.json` (`"aws:setup": "node scripts/aws-setup.mjs"`), `.env.example` (`AWS_REGION`, `S3_BUCKET`, `S3_TEST_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_FREE_TIER_ENDS`, no values, with comments), `.gitignore` (make sure `.env.local` and `.env.production.local` are ignored) and `CLAUDE.md` (one Commands row).
  - **Arguments (binding):** `--bucket promptpit-<suffix>` (required; `^promptpit-[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$`, and it must not end in `-dev` or `-test`), `--email <address>` (required; budget alerts), `--dev` (dev and test buckets; else production), `--origin https://...` (required without `--dev`: the production CORS origin; refused with `--dev`), `--region` (default `eu-central-1`), `--profile <name>` (passed to every `aws` call), `--free-tier-ends YYYY-MM-DD` (see the free check), and at most one of `--apply` or `--verify`. With neither it is a dry run. Unknown or missing arguments print a usage text and exit 2.
  - **Finding the CLI:** `AWS_CLI` env, else `aws` on `PATH`, else `%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2\aws.exe` and `C:\Program Files\Amazon\AWSCLIV2\aws.exe` on Windows. Not found: "Install the AWS CLI v2, then run aws configure." exit 1. `sts get-caller-identity` fails: "Run aws configure (or pass --profile)." exit 1.
  - **Free check (every mode, read-only, first):** `aws freetier get-account-plan-state --region us-east-1`. `accountPlanType: FREE` and an `ACTIVE` status: go on, print the remaining credits and the expiration date. Otherwise (a `PAID` legacy account, or the call is refused): go on only if `--free-tier-ends` is given, is a date in the future, and `aws freetier get-free-tier-usage --region us-east-1` lists an Amazon S3 offer of type `12 Months Free`. Then print the date, write `AWS_FREE_TIER_ENDS=<date>` to the env file (on `--apply`), and warn when it is less than 30 days away. Else stop with exit 1: "This account has no free S3. Images use the Neon store instead (design: DbBlobStore)." The script never upgrades a plan.
  - **Resources (binding names):**
    - Buckets: `--dev`: `<bucket>-dev` and `<bucket>-test`; else `<bucket>`. Each: `create-bucket` (with `LocationConstraint` except in `us-east-1`), `put-public-access-block` (all four true), `put-bucket-ownership-controls` (`BucketOwnerEnforced`), `put-bucket-encryption` (`AES256`, SSE-S3). Versioning is never turned on.
    - Lifecycle: every bucket gets rule `expire-unattached` (tag `state=unattached`, expire after 1 day) and rule `abort-multipart` (abort incomplete multipart uploads after 1 day). The `-test` bucket also gets `expire-all` (empty prefix, 1 day).
    - CORS: production: `POST` from `--origin` only. `-dev`: `POST` from `http://localhost:5173` and `http://localhost:5174`. `-test`: no CORS. `AllowedHeaders: ["*"]`, `MaxAgeSeconds: 3000`.
    - IAM user `promptpit-dev` (with `--dev`) or `promptpit-app`, inline policy `promptpit-s3` (`put-user-policy`, overwritten on each apply): `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:PutObjectTagging`, `s3:GetObjectTagging` on `<b>/media/*` and `<b>/thumbs/*` of each of its buckets, plus `<test>/test/*` on the `-test` bucket; `s3:ListBucket` on each bucket with the condition `s3:prefix` in `media/*`, `thumbs/*` (and `test/*` on `-test`). Nothing else. The dev user never gets the production bucket, and `promptpit-app` never gets `-dev` or `-test`.
    - Access key: when the env file holds an `AWS_ACCESS_KEY_ID` that `list-access-keys` shows as active for the user, keep it. Else `create-access-key` and write the keys. When the user already has 2 keys and neither is in the env file, stop: "promptpit-dev has 2 access keys. Delete the unused one in the IAM console, then run again."
    - Budget `promptpit-zero-spend` (account-wide, created once): `COST`, `MONTHLY`, limit `0.01 USD`, a notification `ACTUAL` `GREATER_THAN` 100 `PERCENTAGE` to `--email` (the "Zero spend budget" template). `CostTypes` has `IncludeCredit: false` and `IncludeRefund: false`, so use paid from credits still alerts (orchestrator decision 2026-12-11, free tier only; the owner may change it).
    - Env file: `.env.local` with `--dev` (`AWS_REGION`, `S3_BUCKET=<bucket>-dev`, `S3_TEST_BUCKET=<bucket>-test`, the two keys), else `.env.production.local` (`AWS_REGION`, `S3_BUCKET`, the two keys). Then print which file has changed and the variable names, never the values. Production also prints: "Add AWS_REGION, S3_BUCKET, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY to the Render dashboard."
  - **Modes:**
    - Dry run: the read-only calls only (caller identity, free check, `head-bucket`, `get-user`, `list-access-keys`, `describe-budget`), then a numbered list of the write commands it would run, with secrets and file contents left out. It shows "exists, will update settings" or "new". Exit 0. It never writes the env file.
    - `--apply`: the same steps, in order. Each create is skipped when the thing exists (`BucketAlreadyOwnedByYou` is "exists"; `BucketAlreadyExists` from someone else stops with "That bucket name is taken. Choose another suffix."). The settings calls (`put-*`) run every time, so a second apply repairs drift. A failing call stops the run with the AWS error code and the step name (stderr, no secrets), exit 1.
    - `--verify`: read-only. It checks each bucket's public access block, ownership, encryption, versioning not `Enabled`, lifecycle rules, CORS, the user policy, an active key that matches the env file, the budget, and that `S3_BUCKET` in the env file matches. It prints one `ok` or `FAIL <what>` line each. Exit 1 on any FAIL.
  - **Tests (`scripts/aws-setup.test.ts`, with a fake runner that records each call and returns canned JSON or errors):**
    - Arguments: the bucket regex, `-dev`/`-test` suffixes refused, `--origin` required for production and refused with `--dev`, `--apply` with `--verify` refused.
    - Builders: the lifecycle JSON (tag filter `state=unattached`, 1 day; `expire-all` only on `-test`), CORS per bucket, the dev policy names no production ARN and the app policy no `-dev`/`-test` ARN, no `*` resource and no `s3:*` action.
    - Free check: `FREE`/`ACTIVE` goes on; `PAID` without `--free-tier-ends` stops; `PAID` with a past date stops; `PAID` with a future date but no S3 `12 Months Free` offer stops; with both, it goes on.
    - Dry run calls no write command (every recorded call is in a read-only allow-list) and writes no file.
    - Apply on an empty account runs creates then settings in order; apply on a fully set-up account runs no `create-*` and creates no access key; `BucketAlreadyExists` stops with the "taken" message.
    - Access key: the secret from the fake `create-access-key` appears in the written env file and **in no** captured stdout or stderr line, nor in an error message. 2 existing keys and none in the env file stops.
    - Env merge keeps unrelated lines and comments, replaces old AWS values, and adds a trailing newline.
    - Verify prints FAIL and exits 1 when versioning is `Enabled` or a lifecycle rule is missing.
    - `us-east-1` creates the bucket without `LocationConstraint`.
  - **Check:** `npx vitest run --project server scripts/aws-setup.test.ts`, then `npm run typecheck` and `npm run lint` (Docker may be down in this worktree; say so if `npm run check` cannot run). Then a dry run against the owner's real account is the owner's step (the orchestrator does not hold AWS credentials). Commit `feat(AWS.1): npm run aws:setup for the S3 buckets, IAM user and zero-spend budget (design: aws:setup)`.
  - **Owner run (2026-12-12):** the AWS account is the **AWS Project "10xLesson"** (`702478677634`), a member account of the owner's AWS Projects organization (management account `895130880894`, Free plan until 2027-06-11). An AWS-managed SCP allows S3 **only in the project region `eu-north-1` (Stockholm)**, so the buckets live there, not in Frankfurt (the design's default; Render has no Stockholm region, Frankfurt is the nearest). CLI profile `lesson` (IAM user `admin-cli`). The owner created `promptpit-k7q2x-dev` and `-test` in the console; then `npm run aws:setup -- --dev --bucket promptpit-k7q2x --email <owner> --profile lesson --region eu-north-1 --apply` set them up, created `promptpit-dev`, its key (in `.env.local`) and the budget, and `--verify` gave 22 `ok`. The second project, "New Project" (`107175020709`), is unused (the owner may close it). A 403 from `head-bucket` now names the SCP region limit as a possible cause, not only a taken name. Later production setup uses the same profile and `--region eu-north-1`.

**Test setup changed 2026-12-12 (M6.5):** browser MSW is removed (no `VITE_MOCK_API`, no `public/mockServiceWorker.js`, no `src/mocks/browser.ts`). `dev:e2e`/e2e and e2e-pwa use the local e2e database with the server in fixture mode (`PP_GITHUB_FIXTURES=1`: GitHub, Pages confirmation, embed-check and link-preview answered from `api/_test/fixtures/github/seed`, never the network; refused with ConfigError when deployed). `src/mocks/handlers.ts` stays for jsdom tests only. Older task text below that mentions `VITE_MOCK_API`, `mockServiceWorker.js` or browser MSW (M0 `.env.e2e`, M2.x e2e harness, M6.5 Files, M9.2 precache, RC.22) is superseded by this note. Only one e2e run at a time: every run resets the one e2e database.

## Order of work after RD (orchestrator, 2026-12-11; owner: "run the process without any questions", goal: the whole app fully functional locally, tested)
1. FIX.E2E (pre-existing `loading-screen.spec.ts` and `social.spec.ts:102` failures), then the RD gate (`npm run verify` on an idle machine). RD.5 (first deploy) waits for the owner.
2. The open Phase 1 milestones in their existing order: M4, M5, M6, M7, M8, M9 (tasks still `[ ]` below). MK needs M6.3 and M6.6; RC.18 uses M4.1's likers list.
3. IM (images and @mentions), then RC (real-time and chat), then MK (code market).
4. Final gate: `npm run verify`, a ui-verifier pass over phone/desktop × light/dark × en/he, then the whole-branch review.
Owner-only steps (AWS `--dev` setup for IM.1, deploy checkpoints) are the only stops.

## IM: Images and @mentions (owner decision 2026-12-11)
**Design:** `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md` (cite as "IM-spec §n"; SPEC § as amended by IM.26). **Runs after RD** (RD.5 green): uses `server/headers.ts` (`securityHeaders()`), `server/app.ts`, `ServerEnv.deployed`, `GET /api/data/health`.
**Goal:** posts carry 1–4 images (new Image type; screenshots on Prompt and Link posts) and people upload an avatar. Files live in a private S3 bucket behind a `BlobStore` interface. Captions and comments carry `@mentions` that create `mention` alerts.
**Controller rulings on the draft:** `.superpowers/sdd/IM/rulings.md` (method names, weekly signing, no future signing date, DbBlobStore as second store, `media_uploads` log, `?view=` overlays, MB = 1,048,576, sharp on Windows, max 2 parallel implementers).

**Reconciled with AWS.1 (2026-12-11, orchestrator):** AWS.1 (above, built in another session) already creates the buckets, lifecycle rules, CORS, IAM users and policies, the access keys and the zero-spend budget, with its own free check. So:
- **IM.5** shrinks to the Lambda role policy only (`infra/s3/iam-lambda-policy.json` + its test); bucket lifecycle, CORS and the app/dev policies stay in `scripts/aws-setup-lib.mjs` and its tests.
- **IM.23** becomes "extend `npm run aws:setup` with the Lambda": role `promptpit-thumbnails-role`, function `promptpit-thumbnails` from `lambda/thumbnails/dist/thumbnails.zip`, log retention 3 days, `add-permission` and the `ObjectCreated:*` trigger on prefix `media/` of the production and `-dev` buckets, plus `--verify` checks for them, in AWS.1's style and tests (`scripts/aws-setup-lib.mjs`, `scripts/aws-setup.test.ts`). It keeps AWS.1's free check.
- **IM.1**'s owner steps are AWS.1's `--dev` run; the Free plan wording follows AWS.1's free check.

**Owner's AWS account (2026-12-12, binding for every IM task that calls AWS):** the account is the AWS Project **"10xLesson"** (`702478677634`), CLI profile **`lesson`**. An AWS-managed SCP allows regional services **only in `eu-north-1` (Stockholm)**, so every AWS call passes `--profile lesson --region eu-north-1` (global IAM, Budgets and Free Tier calls keep `us-east-1`). A read-only `iam simulate-principal-policy` with `aws:RequestedRegion` showed `lambda:CreateFunction`, `lambda:AddPermission`, `logs:PutRetentionPolicy`, `s3:PutBucketNotification`, `iam:CreateRole` and `iam:PassRole` **allowed in `eu-north-1` and denied in `eu-central-1`**. Buckets: `promptpit-k7q2x-dev` and `promptpit-k7q2x-test` (exist, set up and verified by AWS.1); production will be `promptpit-k7q2x`. The design's "default `eu-central-1`" therefore reads `eu-north-1` for this owner: the CSP bucket origin is `https://<bucket>.s3.eu-north-1.amazonaws.com`, the Lambda runs in `eu-north-1`, and the Render service stays in Frankfurt (Render has no Stockholm region). IM.26 records this in SPEC.

**Global constraints (IM):**
- **AWS free tier only (owner rule, wins over everything):** the account stays on the **Free plan, never upgraded to Paid**. Only S3 plus one Lambda with basic logs (retention 3 days). No CloudFront, NAT, VPC, KMS (SSE-S3 only) or other CloudWatch features. The owner sets up a **zero-spend AWS Budget** and a **month-5 reminder** to move the files.
- **Limits (binding; MB = 1,048,576 bytes):** post image longest side **1600 px**, never upscaled; still images re-encoded as **WebP ≤ 1.5 MB** (quality ≈ 0.82, one lower-quality retry, then refused); input ≤ **15 MB**; animated **GIF ≤ 2 MB**, kept as is; **avatar 256 × 256 WebP**; **40 MB per person** (sum of `media.bytes`; thumbnails and seed don't count); **4 GB total**; **400 uploads a month** for the whole cohort (UTC calendar month); 1–4 images per post; alt ≤ 500; **≤ 10 mentions** per text; presigned POST valid 10 min; upload rate 30 per 10 min per person; unattached rows swept after 24 h; lifecycle expiry of `state=unattached` objects after 1 day; Lambda 512 MB / 15 s / 480 px WebP q≈0.8.
- **Signed GET URLs stable for a week:** signing date 00:00 UTC Monday, expiry at the end of that week (≤ 604,800 s), never less than 1 h left, signing date never in the future (IM.7). Redirect `Cache-Control: private, max-age=3600`. Objects `Cache-Control: private, max-age=31536000, immutable`.
- **Storage only through `BlobStore`** (`api/_lib/blob-store.ts`). `S3BlobStore` first, `DbBlobStore` (Neon `bytea`) second. **`npm run media:export`** copies every object and thumbnail between stores and checks count and bytes.
- Keys `media/<mediaId>`, `thumbs/<mediaId>.webp`. Only `image/webp` and `image/gif` stored.
- **The app server never decodes images**; it reads 64 header bytes (`readHead`). Only the Lambda uses `sharp`, with its own lockfile in `lambda/thumbnails/`.
- **Server-only:** `@aws-sdk/*`, `AWS_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_TEST_BUCKET`, `BLOB_STORE`. Never `VITE_`, never in `src/` (`src/architecture.test.ts`).
- **AWS for dev and tests too (owner decision, no MinIO):** buckets `promptpit-<suffix>` (prod), `-dev` (local dev, e2e) and `-test` (Vitest); IAM users `promptpit-app` (prod only) and `promptpit-dev` (dev + test only). Bucket-name guards per IM.6. Only `*.s3.test.ts` call AWS, through `npm run test:s3` (in `verify`, not in `check`); everything else uses `MemoryBlobStore`.
- **Mentions** stored as `<@USER_ID>` tokens, rendered with the **current** handle. No rich-text package. Not in prompt, output or bio.
- Uploads go through `MediaRepo` in `src/data/`. i18n, RTL, tokens, §10.1 and CLAUDE.md route rules apply. UI tasks follow `promptpit-design`: 12 px `rounded-panel` grid and thumbnails, lucide `ImagePlus`, neutral secondary buttons, one `--brand` action per card, 44 px targets, images never mirror, grid order follows UI direction.

**Review focus (IM):**
1. **Hostile uploads** refused, leaving no object: POST over `content-length-range`, other `Content-Type`, missing `tagging`, PNG renamed `.webp`, SVG, HTML with a `RIFF` prefix, GIF header on JPEG bytes, declared 1600×1200 with header 4000×3000. Tests in **IM.1** (real bucket), **IM.7** (`s3` project) and **IM.9** (`MemoryBlobStore`).
2. **EXIF and orientation:** Orientation-6 JPEG with GPS EXIF comes out upright with no `EXIF`/`XMP ` chunk; 1-frame GIF re-encoded; animated GIF byte-identical. **IM.13** (Playwright).
3. **Week boundary of signed URLs:** Sun 23:00:00, 23:59:59, Mon 00:00:00 UTC: same week → identical URL; signing date ≤ now; expiry ≥ now + 1 h; expiresIn ≤ 604,800. **IM.7**, plus a live fetch on the `-test` bucket in **IM.7**.
4. **Cap races:** two concurrent requests at 399 monthly uploads → one ticket; 39.5 MB + 1 MB pending refuses a second; discarded uploads still count. **IM.9**.
5. **Mention text edges:** `name@mail.com`, `שלום@x` don't open the picker; niqqud-insensitive search; handle changed after mentioning; hand-typed `<@bogus>`; 11 tokens; 5,000-char caption measured with `@handle`; editing inside a mention; Hebrew IME. **IM.4**, **IM.15**, **IM.19**.

**Parallel worktrees (owner rule: max 2 implementers, each in its own worktree, + 1 reviewer).** Tasks in one pair share no file. PLAN ticks and Notes stay with the orchestrator. `src/i18n/*.json` is shared, so UI tasks are serial.
- Order: (IM.2 ∥ IM.3), (IM.4 ∥ IM.5), then **IM.23 (script, `--dev` mode first)** and the **IM.1 owner checkpoint**. While the owner runs it: (IM.8 ∥ IM.13), IM.15, then IM.7 → IM.6, (IM.9 ∥ IM.12).
- Serial: IM.10 → IM.11 → IM.14 → IM.16 → IM.17 → IM.18 → IM.19 → IM.20 → IM.21 → IM.22. IM.23 (script) can pair with any UI task after IM.12; IM.23a (owner) after RD.5. IM.24 ∥ IM.25 after IM.11. IM.26 last.

- [ ] **IM.1 Owner checkpoint (early): AWS dev and test buckets** (IM-spec "Development and test buckets"; needs IM.23)
  - **Owner steps: done 2026-12-12** through AWS.1 (`--dev --bucket promptpit-k7q2x --profile lesson --region eu-north-1`, `--verify` 22 `ok`; see AWS.1 "Owner run"). `.env.local` holds `AWS_REGION=eu-north-1`, `S3_BUCKET`, `S3_TEST_BUCKET` and the `promptpit-dev` keys. Only the orchestrator's real-bucket checks below remain; they run after IM.7, with those keys (never printed).
  - **Orchestrator:** while waiting, continue with tasks that need no S3 (IM.3, IM.4, IM.8, IM.13, IM.15, IM.19, IM.20).
  - **Then check on the real `-test` bucket and record in Notes "IM.1 S3 behaviour":** a presigned POST is refused for an oversize body, a wrong type and a missing tagging field; the object has `state=unattached`; `PutObjectTagging` changes it; a presigned GET signed at Monday 00:00 works; a GET signed 50 min in the future is refused or not (recorded; IM.7's rule never signs in the future either way).
  - Commit `docs(IM.1): record the AWS dev bucket checks (IM-spec Dev buckets)`.

- [x] **IM.2 Vet the AWS SDK packages** (IM-spec Constraints)
  - **Files:** `package.json`, `package-lock.json`, `scripts/deps-policy.json`.
  - **Produces:** exact-pinned `@aws-sdk/client-s3`, `@aws-sdk/s3-presigned-post`, `@aws-sdk/s3-request-presigner` at one shared version in `dependencies`, each with a `reviewed` entry (`repo: github.com/aws/aws-sdk-js-v3`). `allowedInstallScripts` unchanged.
  - **Tests:** `src/architecture.test.ts`: nothing under `src/` imports `@aws-sdk/` or names `AWS_SECRET_ACCESS_KEY`, `AWS_ACCESS_KEY_ID`, `S3_BUCKET`, `S3_TEST_BUCKET`.
  - **Check:** `dependency-check` skill; `npm run deps:check`, `npm run check`; report transitive packages added. Commit `feat(IM.2): vet the AWS SDK packages for S3 (IM-spec Constraints)`.

- [x] **IM.3 Media rules** (IM-spec §1, §3, Upload step 3)
  - **Files:** `shared/rules/media.ts` (+ test), fixtures `shared/rules/__fixtures__/media/` (≤ 2 KB each).
  - **Produces:** `MB = 1_048_576`; `MEDIA_LIMITS = { maxSide: 1600, webpMaxBytes: 1.5*MB, gifMaxBytes: 2*MB, inputMaxBytes: 15*MB, avatarSide: 256, personQuota: 40*MB, totalCap: 4096*MB, monthlyUploads: 400, maxImages: 4, altMax: 500, uploadTtlSec: 600, headBytes: 64 } as const`; `type MediaMime = 'image/webp' | 'image/gif'`; `type MediaKind = 'post' | 'avatar'`; `sniffImage(head: Uint8Array): { format: 'webp'|'gif'|'png'|'jpeg'; width; height; animated: boolean } | null` (WebP VP8/VP8L/VP8X, GIF logical screen); `checkUpload(u: { kind; mime; bytes; width; height }): 'too_large' | 'bad_dimensions' | 'bad_type' | null`; `limitFor(kind, mime): number`; `gridLayout(n): 'single'|'pair'|'one-two'|'quad'`; `singleAspect(w, h)` clamped to [4/5, 16/9]; `altFallback(index, total, authorName): { key: 'media.altFallback'; index; total; name }` (1-based); `MEDIA_CACHE_CONTROL = 'private, max-age=31536000, immutable'`; `mediaKey(id)`, `thumbKey(id)`.
  - **Tests:** each WebP variant's dimensions; animated GIF `animated: true`, 1-frame `false`; PNG → `png`; SVG, HTML, 10-byte `RIFF....WEBP`, empty → `null`; 1601 px → `bad_dimensions`; WebP 1.5*MB+1 → `too_large`; avatar 256×255 → `bad_dimensions`; avatar GIF → `bad_type`; `gridLayout(1..4)`; `singleAspect(100,1000) === 0.8`, `singleAspect(1000,100) === 16/9`.
  - **Check:** `npm run check`. Commit `feat(IM.3): media limits, magic-byte sniffing and grid rules (IM-spec §1, §3)`.

- [x] **IM.4 Mention rules** (IM-spec §4)
  - **Files:** `shared/rules/mentions.ts` (+ test), `shared/rules/direction.ts` (+ test: ignore tokens like URLs).
  - **Produces:** `MAX_MENTIONS = 10`; `MENTION_TOKEN_RE = /<@([0-9A-HJKMNP-TV-Z]{26})>/g`; `interface MentionRange { start; end; userId }` (UTF-16 offsets into displayed text); `mentionIds(stored)`; `serialize(text, ranges)`; `deserialize(stored, handleOf): { text; ranges }` (unknown → plain `@unknown`); `displayText(stored, handleOf)`; `displayLength(stored, handleOf)` (uses `charCount`); `mentionTrigger(text, caret): { start; query } | null` (`@` at start or after whitespace/punctuation, never after `\p{L}\p{N}`); `rebaseRanges(prevText, ranges, nextText)` (change inside drops, elsewhere shifts); `diffMentions(before, after): { added; removed }`; `searchKey(s)` (NFD, strip `\p{Mn}`, `toLocaleLowerCase`).
  - **Tests:** round trip with 3 mentions in Hebrew; `mentionTrigger('name@ma',7)` and `('שלום@x',6)` → `null`; `('hi @om',6)` → `{ start: 3, query: 'om' }`; `('(@a',3)` matches; typing inside `@omar` drops it, before it shifts it; `searchKey('שָׁלוֹם') === searchKey('שלום')`; `displayText` current handle and `@unknown`; Hebrew sentence with an English handle token → `rtl`.
  - **Check:** `npm run check`. Commit `feat(IM.4): mention token, trigger and edit rules (IM-spec §4)`.

- [x] **IM.5 Bucket configuration as files** (IM-spec §3, IAM, Local S3)
  - **Files:** `infra/s3/{lifecycle,cors,iam-app-policy,iam-lambda-policy}.json`, `infra/s3/README.md` (`aws s3api` commands), `scripts/infra-s3.test.ts`.
  - **Produces:** lifecycle rule `ID: "expire-unattached"`, `Enabled`, `Filter.Tag = { Key: "state", Value: "unattached" }`, `Expiration.Days: 1`, plus a second rule on prefix `media/` with `AbortIncompleteMultipartUpload.DaysAfterInitiation: 1`; CORS `AllowedMethods: ["POST"]`, `AllowedOrigins` only `https://<service>.onrender.com`, `AllowedHeaders: ["*"]`, `MaxAgeSeconds: 3000`; IAM exactly the IM-spec actions/resources with `<bucket>`.
  - **Tests:** tag filter `state=unattached`, days 1, no unfiltered rule; CORS no `GET`/`PUT`/`*` method, no `*` origin; app policy no `s3:*`, no `Resource: "*"`, `ListBucket` with `s3:prefix` condition `media/` and `thumbs/`; Lambda policy `PutObject` only on `thumbs/*`.
  - **Check:** `npm run check`. Commit `feat(IM.5): S3 lifecycle, CORS and IAM policies as tested files (IM-spec §3)`.
  - Notes (2026-12-12): reduced scope per "Reconciled with AWS.1": only `infra/s3/iam-lambda-policy.json` (+ `infra/s3/README.md`, `scripts/infra-s3-lib.mjs` `renderLambdaPolicy`, `scripts/infra-s3.test.ts`); the lifecycle, CORS and app/dev policies stay in `scripts/aws-setup-lib.mjs`. Merged ba7a9fb.

- [x] **IM.6 MemoryBlobStore, the `s3` test project and bucket guards** (IM-spec Constraints; needs IM.2, IM.7 interface)
  - **Files:** `api/_test/memory-blob-store.ts`, `api/_lib/blob-store.contract.ts` (shared contract suite), `api/_test/memory-blob-store.test.ts`, `api/_lib/s3.s3.test.ts`, `vitest.config.ts` (new project `s3`: `include: ['**/*.s3.test.ts']`, excluded from `server` and `db`), `package.json` (`test:s3` = `vitest run --project s3`; `verify` adds `npm run test:s3`), `api/_test/s3-setup.ts` (run prefix `test/<runId>/`, teardown deletes it), `api/_test/guard.ts` (+ test), `api/_lib/env.ts` (+ test), `.env.example`, `CLAUDE.md` (Commands: `test:s3`; Local database section: no S3 container; AWS dev keys in `.env.local`).
  - **Produces (binding):** `MemoryBlobStore implements BlobStore` with the same policy checks (size range, exact `Content-Type`, required `tagging`) and a `post(url, form)` test helper that applies them; `RouteDeps.blobs` defaults to `MemoryBlobStore` in route tests. Guards: under Vitest a bucket not ending in `-test` → `ConfigError('S3_BUCKET must be a -test bucket under tests')`; dev (not deployed) a bucket not ending in `-dev`/`-test` → `ConfigError`; deployed a bucket ending in `-dev`/`-test` → `ConfigError`. Without dev keys, `npm run test:s3` fails with "run npm run aws:setup -- --dev".
  - **Tests:** the contract suite passes for `MemoryBlobStore` in the `server` project and for `S3BlobStore` in the `s3` project; each guard case above; `test:s3` teardown leaves 0 keys under its `test/<runId>/` prefix.
  - **Check:** `npm run check` (no AWS calls), then `npm run test:s3` once (after IM.1). Commit `feat(IM.6): MemoryBlobStore, the s3 test project and bucket guards (IM-spec Constraints)`.

- [x] **IM.7 BlobStore, S3BlobStore, env and test guard**
  - **Files:** `api/_lib/blob-store.ts`, `api/_lib/s3.ts`, `api/_lib/env.ts` (+ tests), `api/_test/guard.ts` (+ test), `api/_lib/s3.db.test.ts`.
  - **Produces:**
    ```ts
    export interface BlobStore {
      presignUpload(i: { key: string; mime: MediaMime; maxBytes: number }): Promise<{ url: string; fields: Record<string, string> }>
      signedGetUrl(key: string, now: Date): Promise<string>
      head(key: string): Promise<{ bytes: number; contentType: string } | null>
      readHead(key: string, n: number): Promise<Uint8Array>
      setStateTag(keys: string[], state: 'attached' | 'unattached'): Promise<void>   // missing keys ignored
      delete(keys: string[]): Promise<void>
      list(prefix: 'media/' | 'thumbs/', cursor?: string): Promise<{ items: { key: string; bytes: number }[]; next?: string }>
      read(key: string): Promise<{ body: Uint8Array; contentType: string } | null>
      put(key: string, body: Uint8Array, contentType: string, state: 'attached' | 'unattached'): Promise<void>
    }
    export function signingWindow(now: Date): { signingDate: Date; expiresIn: number }
    export function createBlobStore(env: ServerEnv): BlobStore   // BLOB_STORE 's3' (default) | 'db' (IM.24)
    export function blobBrowserOrigin(env: ServerEnv): string | undefined
    export class S3BlobStore implements BlobStore { constructor(o: { region; bucket; credentials }) }
    ```
    `ServerEnv.s3 = { region, bucket, testBucket?, accessKeyId, secretAccessKey } | undefined`; undefined when the four variables are unset (images then answer `uploads_paused` locally, and the rest of the app works); deployed → all required; bucket-name guards per IM.6. POST fields include `Content-Type`, `Cache-Control` = `MEDIA_CACHE_CONTROL`, `tagging` XML; conditions repeat them with `content-length-range [1, maxBytes]`; `signingWindow`: Monday 00:00 UTC and 604,800 unless < 3,600 s remain, then `now` floored to the hour; never later than `now`. Guards are in IM.6; messages never include values.
  - **Tests:** `signingWindow` at Wed 12:00, Sun 22:59:59, Sun 23:00:00, Sun 23:59:59, Mon 00:00:00 UTC (`signingDate <= now`, `signingDate + expiresIn >= now + 3600`, `expiresIn <= 604800`); same `signedGetUrl` Wed and Fri identical, next week differs; `serverEnv({ RENDER: 'true', ... })` without `S3_BUCKET` throws naming it; `s3.s3.test.ts` on the `-test` bucket: presign then POST 10 bytes ok and `head` matches; `maxBytes + 1` → 4xx; `setStateTag` changes the tag; `delete` removes; `list` pages with `cursor`.
  - **Check:** `npm run check`. Commit `feat(IM.7): BlobStore interface, S3BlobStore and the S3 test guard (IM-spec Constraints)`.

- [x] **IM.8 Media schema, domain types and migration**
  - **Files:** `api/_db/schema.ts`, `drizzle/NNNN_media_and_mentions.sql` (+ meta), `api/_db/mappers.ts`, `shared/domain/{types,schemas,limits}.ts`, `api/_data/repos/events.ts` (`PREF_COLUMN.mention`), `api/_db/schema.db.test.ts`.
  - **Produces:** `media` (`id`, `owner_id` FK cascade, `kind`, `mime`, `width`, `height`, `bytes`, `sha256` nullable, `status 'pending'|'ready'`, `thumb 'unknown'|'ready'|'none'`, `thumb_checked_at`, `is_seed`, `created_at`, `attached_at`; index `(owner_id, attached_at)`); `media_uploads (id, user_id, created_at)` append-only, rows > 40 days pruned on insert; `post_images (post_id FK cascade, media_id FK, position 0–3, alt)`, PK `(post_id, position)`, unique `media_id`; `mentions (source_type, source_id, user_id)` PK all three; `profiles.avatar_media_id` (FK, set null), `alert_prefs.mention default true`, `notifications.comment_id`. Types: `Media`, `PostImage { mediaId; alt? }`, `PostImageView = PostImage & { width; height; mime }`, `PostBody` gains `{ type: 'image'; images }` and optional `images` on `link`/`prompt`, `User.avatarMediaId?`, `Notification.type += 'mention'`, `commentId?`, `AlertPrefs.mention`. Remove the "no uploads" comment in `types.ts`.
  - **Tests:** `generate.test.ts` green; post delete cascades `post_images`; position 4 violates the check; duplicate `media_id` on two posts fails.
  - **Check:** `npm run db:generate -- --name media_and_mentions`, review SQL, `npm run db:migrate`, `npm run check`. Commit `feat(IM.8): media, post_images, mentions tables and domain types (IM-spec Data model)`.

- [x] **IM.9 Upload, complete, read and delete routes** (needs IM.7, IM.8)
  - **Files:** `api/_data/routes/media.ts` (+ `media.db.test.ts`), `api/_data/repos/media.ts`, `api/_data/routes/{index,deps}.ts` (`RouteDeps.blobs: () => BlobStore`), `shared/data-api.ts` (+ test), `shared/domain/errors.ts`, `shared/http.ts`, `server/headers.ts`, `server/app.ts` (+ tests).
  - **Produces:** `POST /api/data/media/uploads` (`uploadRequestSchema = { kind, mime, bytes, width, height }`) → `{ data: UploadTicketWire = { mediaId; upload: { url; fields } } }`; `POST /api/data/media/:id/complete` → `{ data: MediaWire = { id, kind, mime, width, height, bytes } }`; `GET /api/data/media/:id[?v=thumb]` → 302 `Location`, `Cache-Control: private, max-age=3600`; `DELETE /api/data/media/:id` → `{ data: { ok: true } }`. Reasons `quota_exceeded`, `uploads_paused` (409 `conflict`), `media_invalid` (400 `invalid_input`). `RATE_UPLOADS = { max: 30, windowMin: 10 }` from `media_uploads`. Caps under `pg_advisory_xact_lock(hashtext('media-quota'))`: person ready+pending + declared ≤ 40*MB; cohort ≤ 4096*MB; month < 400; seed excluded. Upload request deletes this person's unattached rows > 24 h. `complete`: `head` size ≤ row size, `contentType` = `mime`, `sniffImage(readHead(key, 64))` matches; mismatch deletes object and row. `nextThumbState(m, now, headFound?)`: check after 10 s, at most once a minute per id (in-memory `Map`), `none` after 5 min. Read access: attached post media and avatars for every member; pending/unattached only for owner; else `not_found`. `securityHeaders(opts: { connectSrc?: string[]; imgSrc?: string[] } = {})`; `createApp` passes `blobBrowserOrigin(serverEnv())`.
  - **Tests:** 401 without session; 403 `bad_origin` without `Origin`; ticket fields include tagging XML; real POST over limit or `image/svg+xml` refused by the storage server; `complete` refuses PNG-as-webp, SVG, HTML, 255×256 avatar, declared 1600×1200 with header 1601×1200, each leaving no object and no row; 39.5*MB ready + 1*MB pending → `quota_exceeded`; **concurrent** at 399 → one ticket, one `uploads_paused`; discard doesn't lower the month count; 31st in 10 min → `rate_limited`; another member `not_found` for my pending, 302 once attached; two GETs same week same `Location`; `?v=thumb` with `thumb='none'` → `media/<id>`; `nextThumbState` table (5 s unknown no head; 30 s found ready; 6 min missing none); non-owner DELETE `not_found`, owner removes row and object; `server/headers.test.ts` `connect-src` has the bucket origin when passed, `'self'` alone otherwise.
  - **Check:** `npm run check`. Commit `feat(IM.9): presigned uploads, checks after upload, signed-URL reads (IM-spec Upload)`.

- [x] **IM.10 Attaching media to posts and avatars**
  - **Files:** `api/_data/repos/{posts,profile,media}.ts`, `api/_data/routes/{posts,users,me,admin}.ts`, feed/post wire mappers, tests in `posts.db.test.ts`, `profile.db.test.ts`, `admin.db.test.ts`; `shared/rules/avatar.ts` (+ test).
  - **Produces:** `newPostInput`/`postPatch` accept `images: { mediaId, alt? }[]` (1–4 for `image`, 0–4 for `prompt`/`link`, none for `text`/`video`; `ready`, owned, `kind='post'`, unattached or on this post). `setStateTag([media, thumb], 'attached')` **before** commit; removed images deleted in the transaction, objects after. Post delete (author, admin): rows then `blobs.delete`; failure logged `logFailure('media delete', e)` only. Profile `avatarMediaId: string | null` (owned, avatar, ready); old avatar row deleted in the transaction. Wire `images: PostImageView[]`, `User.avatarMediaId`. `avatarSrc(user)`: `/api/data/media/<avatarMediaId>`, then GitHub, then `undefined`.
  - **Tests:** Image post sets `attachedAt` and both tags; another person's id, `pending`, avatar-kind, 5 images, images on `text` → `invalid_input`; **fault-injected commit failure after tagging** leaves object `attached`, no row, no leaked 500; edit removing 1 of 3 deletes row and object; reorder and alt persist; edit to 0 images on Image post refused; throwing `blobs.delete` still 200; replacing avatar deletes old row; `avatarSrc` order.
  - **Check:** `npm run check`. Commit `feat(IM.10): attach, edit and delete post images and avatars (IM-spec §1–§3)`.

- [x] **IM.11 `npm run media:orphans`**
  - **Added 2026-12-13 (orchestrator, IM.10 review):** orphans also include `media` rows that are unattached and older than 24 h (after a failed commit or tag the object is tagged `attached`, so lifecycle never removes it, and the per-owner sweep runs only on that person's next upload). Dry run lists them as `stale <id> <bytes>`; `--delete` removes the row, then `uploads/`, `media/` and `thumbs/` objects. Test: a 25 h unattached row with an `attached` object is listed and removed; a 23 h one is not.
  - **Files:** `scripts/media-orphans.mjs` (+ `scripts/db-media-orphans.test.ts`, the `db` project pattern), `package.json`.
  - **Produces:** dry run default, prints `orphan <key> <bytes>` and a total; `--delete`; `--remote` per `db-target.mjs`; pages with `list(cursor)`; orphan = no `media` row with that id (thumbs of missing rows too).
  - **Tests:** 2 rows + 4 objects (1 stray original, 1 stray thumb): dry run lists exactly 2, deletes nothing; `--delete` removes them; pending row's object never listed.
  - **Check:** `npm run check`. Commit `feat(IM.11): media:orphans script (IM-spec §3)`.

- [x] **IM.12 Thumbnail Lambda with its own lockfile** (needs IM.2)
  - **Files:** `lambda/thumbnails/{index.mjs,thumbnail.mjs,package.json,package-lock.json,build.mjs,README.md}`, `lambda/thumbnails/thumbnail.test.ts` + fixtures, `scripts/check-deps.mjs` (second lockfile pass), `scripts/deps-policy.json` (`sharp`, Lambda's `@aws-sdk/client-s3`), `vitest.config.ts` (`server` include += `lambda/**/*.test.ts`), `package.json` (`lambda:install` = `npm ci --ignore-scripts --prefix lambda/thumbnails`, `lambda:build` = `node lambda/thumbnails/build.mjs`), `.gitignore`.
  - **Produces:** `makeThumbnail(buf, mime): Promise<{ body; width; height }>` (≤ 480 wide, no upscale, WebP q 0.8, GIF first frame); `handler(event, deps?: { s3 })` skips keys not under `media/`, copies the `state` tag, `Cache-Control` = copied literal of `MEDIA_CACHE_CONTROL` (Lambda imports nothing from the app); `sharp` exact-pinned; `build.mjs` copies sources to a temp folder, `npm ci --omit=dev --os=linux --cpu=arm64 --ignore-scripts`, zips to `lambda/thumbnails/dist/thumbnails.zip` (built-ins only; system `tar -a` on Windows, builder confirms); `check-deps.mjs` covers `lambda/thumbnails/package-lock.json`.
  - **Tests:** 1600×900 → 480×270; 300×200 stays; animated GIF → still WebP (`pages === 1`); handler with fake S3: `thumbs/x.webp` no call; `media/x` tagged `attached` writes `thumbs/x.webp` tagged `attached`; retry idempotent; missing `lambda/thumbnails/node_modules/sharp` **fails** with "run npm run lambda:install".
  - **Check:** `npm run lambda:install`, `npm run deps:check`, `npm run check`, `npm run lambda:build` (zip < 30 MB, contains `node_modules/@img/sharp-linux-arm64`). Commit `feat(IM.12): thumbnail Lambda with its own vetted lockfile (IM-spec Thumbnail Lambda)`.

- [x] **IM.13 Device image pipeline** (needs IM.3)
  - **Files:** `src/lib/image/{process.ts,process.worker.ts,crop.ts}`, `process.test.ts`, `tests/e2e/image-pipeline.spec.ts`, fixtures `tests/e2e/fixtures/images/` (rotated JPEG with GPS EXIF, 4000×3000 PNG, 2.5 MB animated GIF, 1-frame GIF, `.heic`, 16 MB JPEG).
  - **Produces:** `processImage(file, kind, crop?): Promise<ProcessedImage = { blob; mime; width; height }>`; throws `ImageError` `code: 'unsupported'|'too_large_input'|'gif_too_large'|'too_large_output'`; Worker when `OffscreenCanvas` exists; `CropBox = { x, y, size }` (source px); `clampCrop(box, w, h, zoom)`.
  - **Tests:** jsdom: HEIC → `unsupported`, 16 MB → `too_large_input`, 2.5 MB animated GIF → `gif_too_large`; `clampCrop` keeps the box inside. Playwright (both projects): rotated JPEG → WebP width < height, ≤ 1600, no `EXIF`/`XMP ` chunk; PNG → 1600×1200 ≤ 1.5*MB; 1-frame GIF → WebP; small animated GIF byte-identical; avatar crop 256×256.
  - **Check:** `npm run check`, `npx playwright test tests/e2e/image-pipeline.spec.ts`. Commit `feat(IM.13): device image pipeline (resize, re-encode, strip EXIF) (IM-spec §1)`.

- [x] **IM.14 MediaRepo and hooks** (needs IM.9, IM.13)
  - **Files:** `src/data/repos.ts`, `src/data/http/media.ts`, `src/data/http/layer.ts`, `src/data/hooks.ts`, `src/data/http/drafts.ts`, tests.
  - **Produces:** `MediaRepo { process(file, kind, crop?); upload(img, kind, onProgress: (f: number) => void, signal?): Promise<MediaWire>; remove(id); urlFor(id, variant?: 'thumb'): string }`; upload = ticket → XHR multipart POST (fields first, `file` last) → `complete`; `useMediaUsage(): DataState<{ usedBytes; quota }>` (adds `GET /api/data/media/usage`); drafts store `images: { mediaId; alt? }[]`, `restoreDraft` drops `not_found` ids and reports `expired: true`.
  - **Tests:** progress 0→1 with MSW-faked bucket and routes; bucket 403 rejects `upload_failed` and never calls `complete`; `urlFor('x','thumb') === '/api/data/media/x?v=thumb'`; draft with 1 swept id → `expired: true`; no `XMLHttpRequest` outside `src/data/` (architecture test).
  - **Check:** `npm run check`. Commit `feat(IM.14): MediaRepo, uploads with progress, draft media ids (IM-spec Client)`.

- [x] **IM.15 Mentions on the server** (needs IM.4, IM.8)
  - **Files:** `api/_data/repos/{posts,comments,events,mentions,prefs}.ts`, `api/_data/routes/{posts,comments,prefs}.ts`, `shared/rules/notifications.ts`, tests in `posts.db.test.ts`, `comments.db.test.ts`, `notifications.db.test.ts`.
  - **Produces:** `syncMentions(tx, source: { type: 'post'|'comment'; id; postId; authorId }, stored, now): Promise<string>` (invalid tokens → plain text: unknown id or past the 10th; writes `mentions`; `notify` added ids with `type: 'mention'` and `commentId`; deletes **unread** mention alerts of removed ids); limits use `displayLength`; `groupKeyFor('mention')` → `undefined`; a comment mentioning the post author gives that author only `mention`, no `comment`.
  - **Tests:** 2 mentions → 2 alerts; self-mention none; `prefs.mention=false` none; nonexistent `<@01ARZ3NDEKTSV4RRFFQ69G5FAV>` plain text, no row; 11 tokens keep 10; 4,990 chars + 12-char handle refused (5,002); edit adding B alerts B only; removing A deletes A's unread alert, keeps a read one; deleting the comment removes its mention alerts; post author mentioned in a comment gets 1 alert of type `mention`.
  - **Check:** `npm run check`. Commit `feat(IM.15): mention tokens, alerts and preference on the server (IM-spec §4, §5)`.

- [x] **IM.16 Image grid and image viewer**
  - **Files:** `src/features/post-card/{ImageGrid,PostBody}.tsx`, `src/features/media/ImageViewer.tsx`, `src/app/overlay.ts` (`OverlayView += 'image'`, `i` param), `src/app/overlay-registry.ts`, `src/i18n/{en,he}.json`, tests.
  - **Produces:** `ImageGrid(p: { images: PostImageView[]; author: User; eager?: boolean; label?: 'screenshots' })`; overlay `?view=image&post=<id>&i=<n>`; keys `post.verb.photo_one|_two|_other`, `media.altFallback`, `media.screenshots`, `media.viewer.counter`, `media.viewer.close`, `media.gif.play`.
  - **Tests:** 4 layouts; tall single aspect 0.8; `he` first image at inline-start, no mirrored `<img>`; `width`, `height`, `decoding="async"`, `loading="lazy"` except `eager`; alt "Image 2 of 3, by Omar Haddad"; reduced motion GIF shows play, no animated `src` until pressed; viewer ArrowRight next in en, previous in he; Escape and Back close; focus returns; counter "2 / 4".
  - **Check:** promptpit-design check, `npm run check`. Commit `feat(IM.16): image grid and full-screen image viewer (IM-spec §1)`.

- [x] **IM.17 Composer images**
  - **Files:** `src/features/composer/{fields/ImagesField,ImageThumb}.tsx`, `useComposer.ts`, `validate.ts`, `TypeSwitcher.tsx`, `type-param.ts`, `src/features/feed/ComposerCard.tsx`, `src/features/post-card/EditPostDialog.tsx`, i18n, tests.
  - **Produces:** `/compose?type=image`; picker `accept="image/jpeg,image/png,image/webp,image/gif"` `multiple`; paste and drop on desktop; thumbnail progress ring, Remove, Move earlier/later, Add description (≤ 500); Text↔Image switching keeps the caption; Post disabled until all uploaded; Discard calls `media.remove` per image; `ImageError` codes, `quota_exceeded`, `uploads_paused` mapped to IM-spec messages.
  - **Tests:** each state (processing, uploading 40%, failed + Retry, HEIC refused, GIF too large, quota, paused); keyboard Move later reorders and announces; 5th pick refused; restored draft with expired id toasts "Some images in your draft expired"; Text→Image→Text keeps caption; edit dialog removes 1 of 2.
  - **Check:** `npm run check`. Commit `feat(IM.17): images in the composer and post editing (IM-spec §1)`.

- [x] **IM.18 Avatars and storage usage**
  - **Files:** `src/features/settings/sections/{ProfileSection,AvatarCrop}.tsx`, `src/features/settings/AdminAccounts.tsx`, `src/components/Avatar.tsx`, overlay `avatar`, i18n, tests.
  - **Produces:** Change photo → crop overlay (drag, zoom slider, arrows move, `+`/`-` zoom) → 256×256 upload → profile patch; Remove photo when set; "Images: 12.4 MB of 40 MB"; admin sees cohort total and "N of 400 uploads this month".
  - **Tests:** arrows move 8 px, zoom 0.1; uploaded blob 256×256 (fake MediaRepo); Remove patches `null`; Avatar `onError` chain uploaded → GitHub → initials; usage line in `he`.
  - **Check:** `npm run check`. Commit `feat(IM.18): avatar upload with crop, image usage in Settings (IM-spec §2)`.

- [x] **IM.19 MentionInput and people picker**
  - **Files:** `src/components/mentions/{MentionInput,MentionPicker,useMentionState}.tsx`, used by `CaptionField.tsx`, `CommentComposer.tsx`, i18n, tests.
  - **Produces:** `MentionInput(p: { value: string /* stored */; onChange(stored): void; maxLength; … textarea props })`: native `<textarea dir="auto">` + `aria-hidden` mirrored highlight layer; ARIA combobox (`aria-expanded`, `aria-activedescendant`, `listbox`), up to 6, friends first then name, from `useUsers()`; ranges update on `input`; no selection change during composition.
  - **Tests:** `@om` lists Omar; Down + Enter inserts `@omar ` and stores the token; Tab picks; Escape closes; `name@` doesn't open; Backspace at the end removes the mention whole; typing inside makes it plain; 11th pick blocked with a hint; composition sequence keeps ranges; counter counts `@handle`.
  - **Check:** `npm run check`. Commit `feat(IM.19): mention input with people picker (IM-spec §4)`.

- [x] **IM.20 Mention rendering, alerts, prefs, comment links**
  - **Files:** `src/components/mentions/MentionText.tsx`, `src/features/post-card/Caption.tsx`, `src/features/engagement/CommentList.tsx`, `src/features/alerts/{describe.ts,AlertItem.tsx}`, `src/features/settings/sections/AlertsSection.tsx`, `src/features/post-detail/PostDetailPage.tsx` (`#c-<id>`), `src/features/post-card/useCopyPrompt.ts`, i18n, tests.
  - **Produces:** token → `<a href="/u/<handle>"><bdi dir="ltr">@handle</bdi></a>`, unknown → plain `@unknown`; keys `alerts.mention.post`, `alerts.mention.comment`; target `/p/:postId#c-<commentId>`; Mentions toggle on by default.
  - **Tests:** current handle after a change; `@unknown`; caption `dir` without tokens; alert text en/he; comment link scrolls to `#c-<id>` and highlights 2 s (none under reduced motion); toggle off calls `prefs.update({ mention: false })`; previews use `displayText`.
  - **Check:** `npm run check`. Commit `feat(IM.20): render mentions, mention alerts and the Mentions toggle (IM-spec §4–§6)`.

- [x] **IM.21 Seed images, avatars and mentions**
  - **Files:** `api/_db/seed/media/` (committed WebP/GIF + `thumbs/`, ≤ 400 KB total, from `lambda/thumbnails/scripts/make-seed-media.mjs`, no real faces or third-party photos), `api/_db/seed/{media,posts,users,social}.ts`, `api/_db/unseed.ts`, `scripts/db-seed.mjs`, `scripts/db-unseed.mjs`, `seed.db.test.ts`.
  - **Produces:** 6 image posts per IM-spec Seed, 3 avatars, some captions and comments with mentions; rows `is_seed`, `ready`, `thumb='ready'`, `attached_at`; objects `put(..., 'attached')`; `db:unseed` deletes rows then objects; idempotent.
  - **Tests:** seeding twice same counts; seed bytes excluded from quotas; unseed leaves 0 `media/` keys in the run bucket; every seeded token is a seeded id.
  - **Check:** `npm run db:seed`, `npm run check`. Commit `feat(IM.21): seed images, avatars and mentions (IM-spec Seed)`.

- [x] **IM.22 E2E: images, mentions, avatars**
  - **Files:** `tests/e2e/{images,mentions,avatar}.spec.ts`, `tests/e2e/global-setup.ts` (empty `promptpit-e2e`).
  - **Tests (phone + desktop, en + he):** Image post with 2 images and alt, feed, viewer, Back closes; mention Omar in a comment, Act as Omar, alert, comment highlighted; change then remove avatar; discard a draft with an upload (GET on the id → 404); no horizontal scroll at 390 px.
  - **Check:** `npm run verify`, ui-verifier phone/desktop × light/dark × en/he. Commit `test(IM.22): e2e for images, mentions and avatars (IM-spec Testing)`.

- [x] **IM.23 AWS setup script: `npm run aws:setup`** (IM-spec Constraints, §3, IAM, Thumbnail Lambda; needs IM.5, IM.12) *(owner request 2026-12-11: a task that sets up the S3 bucket on AWS)*
  - **Superseded in part (2026-12-12):** AWS.1 already built steps 1–5 and 7 (free check, budget, buckets, CORS, lifecycle, IAM users and keys, verify) in `scripts/aws-setup-lib.mjs`. IM.23 now only **adds step 6, the Lambda**, plus its `--verify` checks and tests, to that script (see "Reconciled with AWS.1" above); the file list and step list below are kept for reference only. The Lambda goes in the run's `--region` (for this owner `eu-north-1`, where the SCP allows it), and the `-dev` bucket gets the trigger in the `--dev` run. The default `--region` stays `eu-central-1`; the owner always passes `--profile lesson --region eu-north-1`.
  - **Files:** `scripts/aws-setup.mjs`, `scripts/aws-setup/{plan.mjs,runner.mjs}`, `scripts/aws-setup.test.ts`, `package.json` (`aws:setup`), `infra/s3/README.md` (how to run it), `infra/s3/budget.json` (zero-spend budget), `.gitignore` (nothing new; `.env.production.local` is already ignored).
  - **How it works:** a cross-platform Node script that drives the **AWS CLI v2** (`aws`, installed by the owner) with the owner's own profile (`--profile`, default `default`). No new npm dependency. **Dry run by default:** it prints each step and the `aws` command it would run (with no secret values). `--apply` runs them. `--verify` only checks the live state. Every step is **idempotent**: it reads the current state first and skips a step that is already done, so a second `--apply` changes nothing.
  - **Produces (binding):** `planSteps(opts: { bucket: string; region: string; origin: string; email: string; lambdaZip: string; accountId: string }): Step[]` (pure) and `runSteps(steps, runner: (args: string[]) => Promise<{ code: number; stdout: string }>, mode: 'dry'|'apply'|'verify')`. Steps, in this order:
    1. **Free plan guard:** `aws freetier get-account-plan-state` must report the Free plan. Otherwise stop with "This account is not on the AWS Free plan. The owner rule is free tier only." If that API is not available in the CLI, stop and print the console page to check by hand (never continue silently).
    2. **Zero-spend budget** from `infra/s3/budget.json` with the owner's `--email` (skip if a budget with that name exists).
    3. **Bucket** `--bucket` in `--region` (default `eu-central-1`): create; `put-public-access-block` (all four true); default encryption SSE-S3 (`AES256`); versioning left off; `put-bucket-ownership-controls` `BucketOwnerEnforced`.
    4. **CORS** from `infra/s3/cors.json` with `<service>` replaced by `--origin` (https only; the script refuses `http:`), and **lifecycle** from `infra/s3/lifecycle.json`.
    5. **IAM user** `promptpit-app` with the inline policy `iam-app-policy.json` (`<bucket>` filled in). **Access key:** created only when the user has none. Its id and secret are written **only** to `.env.production.local` (`AWS_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, keys added or replaced, other lines kept). They are never printed or logged. The script says "Copy these four values from .env.production.local into the Render dashboard".
    6. **Lambda role** `promptpit-thumbnails-role` (trust `lambda.amazonaws.com`) with `iam-lambda-policy.json` and `AWSLambdaBasicExecutionRole`; **function** `promptpit-thumbnails` (Node.js LTS runtime, `arm64`, 512 MB, 15 s) from `--lambda-zip` (default `lambda/thumbnails/dist/thumbnails.zip`; refuse if missing: "run npm run lambda:build"), updating its code when it exists; log group `/aws/lambda/promptpit-thumbnails` retention **3 days**; `add-permission` for `s3.amazonaws.com` with the bucket ARN and `--source-account`; bucket notification `ObjectCreated:*` with prefix `media/` only.
    7. **Verify** (also `--verify` alone): public access block all true; an unsigned `GET https://<bucket>.s3.<region>.amazonaws.com/media/x` returns 403; lifecycle rule `expire-unattached` present; CORS origin equals `--origin`; the Lambda's notification filter is `media/`; log retention 3; budget exists. It prints one PASS/FAIL line per check and exits 1 on any FAIL.
  - **Never:** the script creates no other services (no CloudFront, VPC, NAT, KMS keys, extra CloudWatch features), never upgrades the plan, never deletes anything, and never reads `.env*` files other than writing the four keys into `.env.production.local`.
  - **Tests (`scripts/aws-setup.test.ts`, server project, a fake runner, no AWS and no network):**
    - `planSteps` order is exactly 1→7, and bucket/region/origin are substituted into every command.
    - Dry run calls the runner for read-only state checks only (`get-*`, `head-*`, `list-*`, `describe-*`, `freetier get-account-plan-state`), never a `create-*`/`put-*`/`update-*`/`add-*` command.
    - With a fake where every resource exists, `--apply` issues no write command (idempotent).
    - A fake plan state of `PAID` stops at step 1 with the message, and nothing else runs.
    - `--origin http://x` is refused; a missing zip is refused with the hint.
    - The fake access-key response (`AKIA...`, a secret string) never appears in anything written to stdout or stderr. The `.env.production.local` writer (pointed at a temp file) adds the four keys and keeps an existing unrelated line.
    - `--verify` with a fake 200 on the unsigned GET reports FAIL and exits 1.
  - **Check:** `npm run check`. Run `node scripts/aws-setup.mjs --bucket demo --origin https://example.onrender.com --email a@b.c` with no AWS CLI on PATH: it fails with "Install the AWS CLI v2 and run aws configure" (a clear message, not a stack trace). Commit `feat(IM.23): npm run aws:setup creates the S3 bucket, IAM, Lambda and budget (IM-spec Constraints)`.

- [ ] **IM.23a Owner checkpoint: run the AWS setup** (secrets never pass through chat; needs IM.23 and RD.5)
  - **Owner steps:**
    1. (Done 2026-12-12) The account is the AWS Project "10xLesson" on the Free plan until 2027-06-11, CLI profile `lesson`. **Never press "Upgrade to Paid".**
    2. (Done) AWS CLI v2 installed and `aws configure --profile lesson` run.
    3. Set a calendar reminder at **month 5** of the account (about 2027-05-11): "run IM.25 media:export".
    4. `! npm run lambda:build`.
    5. `! npm run aws:setup -- --bucket promptpit-k7q2x --origin https://<service>.onrender.com --email <you> --profile lesson --region eu-north-1` (dry run). Read the steps. In the AWS console, first create the bucket `promptpit-k7q2x` in `eu-north-1` if the script's `create-bucket` is refused.
    6. Run the same command with `--apply`, then with `--verify`.
    7. Copy the four values from `.env.production.local` into the Render dashboard. Then `! npm run db:seed -- --remote`.
  - **Smoke (orchestrator):**
    - `--verify` passes.
    - The response CSP `connect-src` has the bucket origin.
    - One upload gives a 302 to `*.amazonaws.com`, and a second GET gives the same `Location`.
    - The thumbnail appears within 1 min.
    - An unsigned object URL gives 403.
    - A discarded upload's object is gone after ≤ 2 days.
    - Budgets shows $0.00.
    - Record the results in Notes.
  - **Files:** `render.yaml` (+ the 4 vars, `sync: false`), `scripts/render-config.test.ts`. Commit `feat(IM.23a): AWS variables in the Render blueprint (IM-spec Constraints)`.

- [x] **IM.24 Second store: `DbBlobStore` (Neon bytea)**
  - **Files:** `api/_lib/db-blob-store.ts` (+ `.db.test.ts`), `api/_db/schema.ts` + migration (`media_blobs (key pk, body bytea, content_type, state, created_at)`), `api/_data/routes/media-blob.ts`.
  - **Produces:** `DbBlobStore implements BlobStore`, `BLOB_STORE=db`; `presignUpload` → `{ url: '/api/data/media/blob/<key>', fields }` with an HMAC (key derived from `BETTER_AUTH_SECRET`) over key, mime, max, expiry; `POST /api/data/media/blob/*` verifies HMAC, length, type; `signedGetUrl` same week rule (`?exp&sig`), `GET /api/data/media/blob/*` serves with `MEDIA_CACHE_CONTROL` and `nosniff`; tags are a column; 24 h unattached sweep on upload.
  - **Tests:** shared contract suite `api/_lib/blob-store.contract.ts` against **both** stores; tampered `sig` → 403; over-max → 413; `image/svg+xml` → 400.
  - **Check:** `npm run check`. Commit `feat(IM.24): DbBlobStore, a free-for-good second store (IM-spec Constraints)`.

- [x] **IM.25 `npm run media:export`**
  - **Files:** `scripts/media-export.mjs` (+ `.db.test.ts`), `package.json`.
  - **Produces:** `media:export --from s3 --to db [--remote] [--dry-run]`; copies `media/` and `thumbs/` with `read`→`put` keeping state; skips present keys with equal bytes (resumable); final check compares count and bytes of both stores with `media` rows, exit 1 on difference; refuses when `sum(bytes)` > `--max-bytes` (default 700*MB).
  - **Tests:** 3 media + 2 thumbs copy exactly; second run copies 0; corrupted target fails the check; size guard refuses.
  - **Check:** `npm run check`. Notes: switch is `BLOB_STORE=db` on Render after export, then empty the bucket. Commit `feat(IM.25): media:export between blob stores (IM-spec Constraints)`.

- [x] **IM.26 Docs and SPEC amendments**
  - **Files:** `docs/SPEC.md` (§3.2, §6.1, §6.4, §6.9–§6.11, §8.3–§8.5, §13.1, incl. the IM.7 signing rule and the spec wording fixes from the rulings), `CLAUDE.md` (Commands `media:orphans`, `media:export`, `lambda:install`, `lambda:build`; Docker `db s3`; Secrets; `lambda/`, `infra/`), `.env.example`, `README.md`, and the IM-spec itself (Client method names, weekly, viewer `?view=`).
  - **Check:** `npm run verify`. Commit `docs(IM.26): images and mentions in SPEC, CLAUDE.md and README`.

## RC: Real-time updates and chat (owner decision 2026-12-11)
**Design:** `docs/superpowers/specs/2026-12-11-realtime-and-chat-design.md` (cite "RC-spec §n"; SPEC § as amended by RC.24). **Runs after RD** (RD.3, RD.5) **and IM** (IM.9, IM.14, IM.15, IM.16, IM.19, IM.20). Uses `server/app.ts` `createApp`, `server/adapter.ts`, `server/headers.ts` `securityHeaders(opts)`, `vite/api-dev-plugin.ts`, `ServerEnv.deployed`; from IM: `MediaRepo`, `BlobStore`, media `kind`, `shared/rules/mentions.ts`, `syncMentions`, `MentionInput`, `MentionText`, `ImageGrid`, the `mention` alert.
**Goal:** a WebSocket hub on the one Render Node process pushes chat and live updates; writes stay HTTP; polling takes over when the socket is down; 1-to-1 chats between friends, groups ≤ 20, a desktop dock.

**Controller rulings on the planner's conflicts (accepted as pinned):**
1. RC needs RD.3 and IM.9 (`securityHeaders(opts)`). RC.9 attaches the upgrade to the `http.Server` in `server/index.ts`; `createApp` unchanged.
2. "Blocked" = admin block (`user.banned`, checked by `findSession`).
3. No separate presence frame: WebSocket protocol ping/pong is the server liveness check; JSON `ping`/`pong` only lets the client detect a dead link.
4. The socket path reads the DB only at upgrade and on cache misses; session end via a timer at `session.expiresAt`; sign-out, password change, block and admin reset call explicit close hooks (Neon stays asleep for idle tabs).
5. Message events also go to the author (other tabs); client dedupes by `clientId`/`id`. `post.counts`, `comment.changed`, `feed.posted` carry `actorId`; client ignores its own.
6. Added routes: `GET conversations/:id`, `GET conversations/unread`, `GET/PUT prefs/privacy`; presence setting = `profiles.show_online`.
7. Former member reads own periods; sending → `forbidden`/`not_member`; unfriended direct → `forbidden`/`not_friends`; blocked other → `forbidden`/`blocked`.
8. IM extensions: `MediaKind += 'message'`; mentions `source_type += 'message'`; `syncMentions(..., allowed?: ReadonlySet<string>)`; `MentionInput` `candidates?: User[]`; image viewer overlay gains `msg` param; `NotificationWire.conversationName`.
9. `DraftsRepo` gains `getChat`/`saveChat`/`clearChat` keyed by thread key.
10. `/messages/:id/info` is a nested route (dialog ≥ 640 px over the thread, page on phones).
11. Single-context socket states in e2e use Playwright `page.routeWebSocket`; RC.22 checks MSW lets the real `/api/ws` through.
12. Likers list may not exist yet (M4.1): RC.18 adds the Message button there if it exists, else it becomes a line in M4.1 Files.
13. CSP: pass the `wss://` origin through `securityHeaders({ connectSrc })`.
14. Dev bridge loads modules with `ssrLoadModule`: hub is a `globalThis` singleton (`Symbol.for('promptpit.realtime')`); the upgrade code also loads via `ssrLoadModule`.
15. `RATE` exact assertion in `events.db.test.ts` updated by RC.6.

**Global constraints (RC; binding):**
- Groups ≤ **20** members (blocked don't count), ≥ **2 friends** at creation, name ≤ **60**. Text ≤ **4,000** (`displayLength`), code ≤ **20,000**, label ≤ **30**, 1–**4** images, ≤ 1 code block. Edit window **15 min** (`<= 900_000 ms`). Pages **30** messages, list **20**. Code collapses after **12** lines.
- Rate **60/min** per person (`RATE.messages = { max: 60, windowMin: 1 }`); idempotent retry doesn't count.
- Timers: typing send ≤ every **3 s**, expires **6 s**; presence **60 s**; ping **25 s**, drop **60 s**; backoff **1 s → 30 s** with jitter; "Connecting…" hidden **2 s**; queued send "Not sent · Retry" after **2 min**.
- Nav **6 items**: Feed, People, Messages, Post, Alerts, Profile (lucide `MessageCircle`). Dock only **≥ 1120 px** (`useThreeColumns()`), **3** windows, extra → heads.
- **Admin has no chat access**: no `role` checks, admin routes or admin delete in chat code.
- Not visible → `not_found`. Visibility by membership period, only in `shared/rules/chat.ts`.
- **`ws` vetted** (RC.1): exact-pinned, `reviewed`, no `bufferutil`/`utf-8-validate`; only `server/realtime.ts` and tests import `ws`; only `src/data/realtime.ts` uses browser `WebSocket`.
- One process, in-memory hub, no `LISTEN/NOTIFY`; publish **after commit** only.
- Components never touch the socket; typing via `useData().chat.typing(id)`; events only `setQueryData`/`invalidateQueries`.
- Frames: `perMessageDeflate: false`, `maxPayload: 1024`, JSON text only (binary → close 1003). ≤ **10 sockets per person** (11th → 1008).
- `WS_CLOSE = { sessionEnded: 4001, blocked: 4003 }`: client stops reconnecting and refetches the session.
- i18n en/he (`_one/_two/_other`), tokens, logical CSS, `promptpit-design`. Message `dir` from the letter-counting rule; code `dir="ltr"`, never mirrored.

**Review focus (RC):**
1. Membership-period edges: message at exactly `joinedAt` visible, at exactly `leftAt` not; rejoin sees both periods, never the gap; "added" line visible to the added person, their "left" line not; message media from the gap → `not_found`. **RC.2, RC.7, RC.8**.
2. Leaks after membership change: cache invalidated before publish in the same flush. **RC.5, RC.9**.
3. Publish-after-commit and idempotency: rollback publishes nothing; two concurrent POSTs with one `clientId` → one row, one `message.new`, two identical 200 bodies; retry after success publishes nothing. **RC.6**.
4. Hostile upgrades and frames: no cookie 401; `Origin` missing/`null`/evil 403; blocked 403; other paths untouched (Vite HMR); typing for non-member dropped; 2 KB or binary frame closes; malformed JSON ignored. **RC.9**.
5. Liveness and queue across reconnects: hidden tab 10 min keeps socket (protocol pings); backoff in bounds; offline-queued message delivered **once** even with a racing manual Retry; 119 s "Sending…", 120 s "Not sent · Retry". **RC.11, RC.12**.

**Parallel (owner rule: ≤ 2 implementers in separate worktrees + 1 reviewer; no shared files; i18n shared → UI serial):** RC.1 alone; (RC.2 ∥ RC.3); RC.4; (RC.5 ∥ RC.6); (RC.7 ∥ RC.11); (RC.8 ∥ RC.9); (RC.10 ∥ RC.12); serial RC.13 → RC.20; RC.21 pairs with any UI task after RC.8; then RC.22, RC.23, RC.24.

- [x] **RC.1 Vet `ws`** — Files: `package.json`, lockfile, `scripts/deps-policy.json`, `src/architecture.test.ts`. Produces: exact-pinned `ws` (deps) and `@types/ws` (devDeps), `reviewed` entries (`github.com/websockets/ws`, `github.com/DefinitelyTyped/DefinitelyTyped`), `allowedInstallScripts` unchanged, no `bufferutil`/`utf-8-validate`. Tests: architecture test fails on `ws` import in `src/`, `new WebSocket(` outside `src/data/realtime.ts`, `ws` import in `api/`/`server/` other than `server/realtime.ts` or tests; lockfile assertion for the two native add-ons. Check: dependency-check skill, `deps:check`, `check`. Commit `feat(RC.1): vet the ws package (RC-spec Constraints)`.
- [x] **RC.2 Chat rules** — `shared/rules/chat.ts` (+test). `CHAT_LIMITS = { groupMax: 20, groupMinFriends: 2, nameMax: 60, bodyMax: 4000, codeMax: 20000, codeLabelMax: 30, imagesMax: 4, editWindowMs: 900_000, pageSize: 30, listPageSize: 20, codeCollapseLines: 12, dockMinWidth: 1120, dockWindows: 3 } as const`; `directKey(a,b)`; `type Period = { joinedAt; leftAt? }`; `visibleIn(periods, createdAt)` (`joinedAt <= t && (!leftAt || t < leftAt)`); `canSendDirect({ friends, otherBlocked }): null|'not_friends'|'blocked'`; `canEdit(m, me, now): null|'not_author'|'edit_window'|'deleted'`; `canAddMember({ actorFriendIds, activeCount, targetId, targetActive, targetBlocked }): null|'not_friends'|'group_full'|'already_member'|'blocked'`; `nextOwner(members)` (earliest `joinedAt`, then `id`); `countsTowardLimit`; `unreadIn(messages, me, lastReadId?)`; `badgeCount(rows)`; `previewOf(m)` (keys `chat.preview.deleted|photo|code|sharedPost|text`); `messageHasContent`. Tests: `visibleIn` table (joinedAt true, leftAt false, gap false, both periods true); 900,000 ms allowed, 900,001 `edit_window`; `nextOwner` tie by id; 20 active + 1 blocked → add gives `group_full`, 19 + 1 blocked allows; muted 3 unread not counted; `unreadIn` ignores own and deleted; `previewOf` `@omar` for a token, Photo without text. Commit `feat(RC.2): chat rules (RC-spec §4, §5)`.
- [x] **RC.3 Event routing and backoff** — `shared/rules/realtime.ts` (+test). `REALTIME = { pingMs: 25_000, dropMs: 60_000, presenceMs: 60_000, typingSendMs: 3_000, typingExpireMs: 6_000, typingServerMinMs: 2_000, backoffBaseMs: 1_000, backoffMaxMs: 30_000, connectingHiddenMs: 2_000, queueGiveUpMs: 120_000, pongWaitMs: 10_000, maxFrameBytes: 1024, maxSocketsPerUser: 10 } as const`; `backoffDelay(attempt, random) = min(30_000, round(min(30_000, 1000 * 2**attempt) * (0.8 + 0.4 * r)))`; `type Audience = { kind: 'members'; conversationId; except? } | { kind: 'user'; userId } | { kind: 'presence'; userId } | { kind: 'everyone'; except? }`; `audienceFor(e)`; `resolveAudience(a, ctx: { members(id); presenceFriends(userId); connected; blocked })`. Tests: `random=0.5` attempts 0..6 → 1000, 2000, 4000, 8000, 16000, 30000, 30000; `random=1` attempt 4 → 19,200; 1,000 draws ≤ 30,000; typing excludes typist; `message.new` to active members incl. author, not former; presence only to friends with it on, none when sender off; `feed.posted` excludes author; blocked gets nothing. Commit `feat(RC.3): realtime routing and backoff rules (RC-spec WebSocket)`.
- [x] **RC.4 Schema, types, wire, events** — Files: `api/_db/schema.ts`, `drizzle/NNNN_chat.sql`, mappers, `schema.db.test.ts`, `shared/domain/{types,schemas,errors}.ts`, `shared/http.ts`, `shared/chat-api.ts` (+test), `shared/realtime/events.ts` (+test), `api/_realtime/publisher.ts`, `api/_data/routes/deps.ts`. Tables: `conversations (id, kind, name, direct_key unique, created_by, created_at, last_message_at, is_seed)`; `conversation_members (id, conversation_id FK cascade, user_id FK cascade, role, joined_at, left_at, last_read_message_id, muted default false, is_seed)`, index `(user_id, left_at)`, partial unique `(conversation_id, user_id) where left_at is null`; `messages (id, conversation_id FK cascade, author_id FK set null, client_id, body, code_text, code_label, shared_post_id text no FK, system jsonb, created_at, edited_at, deleted_at, is_seed)`, index `(conversation_id, id desc)`, unique `(author_id, client_id)`; `message_images (message_id FK cascade, media_id FK, position 0–3)` PK `(message_id, position)`, unique `media_id`; `profiles.show_online default true`; `notifications.conversation_id`, `message_id`; `media.kind += 'message'`; mentions `source_type += 'message'`. Errors += `not_friends | not_member | edit_window | group_full | already_member`. `shared/chat-api.ts`: `ConversationRowWire { id; kind; name?; other?: User; avatars: User[]; preview; lastMessageAt?; unread; muted; online? }`, `ConversationWire` (+ `members: MemberWire[]`, `myRole`, `readOnly?: 'not_friends'|'blocked'|'left'`), `MemberWire { userId; role; active; blocked; lastReadMessageId? }`, `MessageWire { id; conversationId; authorId?; clientId; body?; code?; images: MessageImageView[]; sharedPost?: SharedPostWire; system?; createdAt; editedAt?; deletedAt? }`, `SharedPostWire = { id; available: false } | { id; available: true; author; kind; firstLine; image? }`, `MessagePageWire { items; hasMore }`, zod `sendMessageSchema` (`clientId` ULID; ≥ one of body, code, images, sharedPostId), `newGroupSchema`, `renameSchema`, `readSchema`, `CHAT_ROUTES`. `shared/realtime/events.ts`: `serverEventSchema` on `t`: `message.new|message.edited { message }`, `message.deleted { conversationId; id }`, `conversation.changed { conversationId }`, `read { conversationId; userId; messageId }`, `typing { conversationId; userId }`, `presence { userId; online }`, `alert.changed { unread }`, `feed.posted { authorId }`, `post.counts { postId; likeCount; commentCount; actorId }`, `comment.changed { postId; actorId }`, `pong {}`; `clientFrameSchema = { t: 'typing'; conversationId } | { t: 'ping' }`. `api/_realtime/publisher.ts`: `interface Publisher { publish(e); invalidateConversation(id); invalidateUser(id); closeUser(id, code); closeSession(sessionId) }`; `class Outbox { add(e); invalidate(conversationId); alertChanged(userId); flush(p, unreadOf) }` (invalidations first; errors `logFailure` only); `recordingPublisher()`; `RouteDeps.hub?: () => Publisher` (missing = no-op). Tests: generate green; second active row same person/conversation violates partial unique; duplicate `(author_id, client_id)` fails; position 4 fails; conversation delete cascades; unknown `t` rejected; empty message, 4,001-char body, 31-char label rejected; `Outbox.flush` invalidates before publish. Check: `db:generate -- --name chat`, review, `db:migrate`, `check`. Commit `feat(RC.4): chat tables, domain types, wire and event schemas (RC-spec Data model)`.
- [x] **RC.5 The hub** — `api/_realtime/hub.ts` (+test). `interface SocketLike { send(s); close(code, reason?) }`; `createHub(loaders: { members(conversationId); presenceFriends(userId); blocked(userId) }, now?)`; `Hub extends Publisher` + `add(userId, sessionId, socket, expiresAt)`, `remove(socket)`, `touch(socket)`, `isMember(userId, conversationId)`, `onlineFriends(userId)`, `size()`; `getHub()` singleton on `globalThis[Symbol.for('promptpit.realtime')]`. Rules: first socket publishes presence online, last offline; expiry timer closes with 4001; publish via `resolveAudience`, JSON once per socket; throwing `send` removes the socket. Tests: two members two tabs each, not a third; invalidate then publish after removal → removed gets nothing; `closeSession` only that session; `closeUser(…, 4003)` all sockets; two tabs one closes → no offline, last → one offline; fake-timer expiry 4001; `getHub() === getHub()` after `vi.resetModules`. Commit `feat(RC.5): in-process realtime hub (RC-spec Hub)`.
- [x] **RC.6 Conversations and messages routes** — `api/_data/repos/chat.ts`, `api/_data/routes/chat.ts` (+ `chat.db.test.ts`), routes index, `RATE.messages`, `events.db.test.ts`. Routes: `GET conversations?cursor` → `{ items; nextCursor? }`; `GET conversations/unread` → `{ count }`; `GET conversations/direct?userId=` → `ConversationWire | null`; `GET conversations/:id`; `POST conversations/direct/messages { userId, ...send }` → `{ conversationId; message }` (same transaction; `direct_key` race → one conversation); `POST conversations/:id/messages` → `MessageWire`; `GET conversations/:id/messages?before=&after=` → `MessagePageWire`; `PATCH messages/:id { body?, code? }`; `DELETE messages/:id`; `PUT conversations/:id/read { messageId }` (forward only); `GET presence` → `{ online }` from `getHub().onlineFriends(me)`. Idempotency lookup on `(me, clientId)` before rate check and insert; unique conflict re-reads, no new event. Events via `Outbox` after the transaction. `/conversations/unread` and `/conversations/direct` registered before `/conversations/:id`. Tests: stranger and non-member admin `not_found` everywhere; admin DELETE of another's message `not_found`; non-friend direct `not_friends`; after unfriend GET ok, send `not_friends`; blocked other `blocked`; two concurrent first sends → one conversation; same `clientId` twice concurrently → one row, one `message.new`; fault-injected rollback → nothing published; 61st in a minute `rate_limited`, retry of an existing `clientId` at the limit 200; edit at 15:01 `edit_window`; non-author edit `not_found`; deleted message has no body/code and stays listed; backward `read` unchanged; unread excludes muted; `before`/`after` pages of 30 with `hasMore`. Commit `feat(RC.6): conversation and message routes (RC-spec HTTP routes)`.
- [x] **RC.7 Groups, mute, privacy** — repos `chat-groups`, `prefs`, `friends`; routes `chat`, `prefs`; tests. `POST conversations { name, memberIds }`, `PATCH conversations/:id { name }` (owner), `POST conversations/:id/members { userId }` (own friend), `DELETE conversations/:id/members/:userId` (owner removes or self leaves), `PUT|DELETE conversations/:id/mute`, `GET|PUT prefs/privacy { showOnline }`. System lines `created|added|removed|left|renamed` in the same transaction. Owner leaves → `nextOwner`; last leaves → conversation deleted, its message image objects deleted after commit (failure logged). Rejoin inserts a new row. Unfriend, accept, `showOnline` change → `hub.invalidateUser` for both + `presence` and `conversation.changed`. Tests: one friend `invalid_input`; non-friend id `not_friends`; 21st `group_full`, blocked doesn't count; member adding non-friend `not_friends`; non-owner rename `forbidden`; owner leaves → earliest-joined owner; last leaves → conversation, media rows and objects gone (MemoryBlobStore); leave/rejoin returns both periods, never the gap; muted not in unread; `showOnline=false` hides both ways. Commit `feat(RC.7): groups, mute and the online setting (RC-spec §5, §6)`.
- [x] **RC.8 Mentions and images in messages** — repos `chat`, `mentions`, `media`; routes `media`; `shared/rules/media.ts` (`MediaKind`, `limitFor`); `shared/rules/notifications.ts`; `shared/data-api.ts` (`NotificationWire.conversationName?`, `conversationId?`, `messageId?`); tests. `syncMentions(tx, source: { type: 'post'|'comment'|'message'; id; postId?; conversationId?; authorId }, stored, now, allowed?)`: outside `allowed` → plain text; message mention alert even when muted, respects `prefs.mention`; deleting a message removes its unread mention alerts. Message images `kind='message'`, ready, owned, unattached; tag `attached` before commit. Media read for `message`: viewer's periods cover the message's `createdAt`, else `not_found`. Upload accepts `kind: 'message'`, same caps and quota. Tests: non-member mention plain, no alert; member in muted group → one `mention` alert with `conversationId`/`messageId`; pref off none; edit removing mention removes unread alert; former member image in period 302, gap `not_found`, stranger `not_found`; message delete removes image rows and objects; image already on a post `invalid_input`. Commit `feat(RC.8): mentions and images in chat messages (RC-spec §4, §6)`.
- [x] **RC.9 `/api/ws` upgrade, server and dev bridge** — `server/realtime.ts` (+test with a real `ws` client on port 0 and a test DB), `server/index.ts`, `server/headers.ts` + `server/app.ts` (`connectSrc` += `wss://` origin), `vite/api-dev-plugin.ts` (+test), `api/_auth/handler.ts` (sign-out → `closeSession`; change password → `closeUser(…, 4001)`), `api/_data/routes/admin.ts` (block → `closeUser(…, 4003)`; reset → 4001), `admin.db.test.ts`. `createUpgradeHandler(o: { origin; auth; hub }): (req, socket, head) => boolean` (false for other paths). Order: Origin equals `new URL(origin()).origin` else 403; `findSession` null 401, `'blocked'` 403; `WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1024 })` singleton on `globalThis`; `hub.add(userId, session.id, ws, session.expiresAt)`. Protocol ping every 25 s, `terminate()` after 60 s without pong or frame; JSON `{t:'ping'}` → `{t:'pong'}`; typing checked with `hub.isMember`, ≤ 1 per 2 s per (user, conversation); binary → 1003. `server/index.ts`: `httpServer.on('upgrade', (r, s, h) => handler(r, s, h) || s.destroy())`. Dev bridge: `server.httpServer?.on('upgrade', …)` only for `/api/ws` after `hostAllowed`, origin `http://${host}`, loads `/server/realtime.ts` via `ssrLoadModule`, never touches Vite HMR. Tests: no cookie 401; Origin absent/`null`/evil 403; blocked 403; 11th socket 1008; non-member typing reaches nobody; 2 KB frame closes (1009); sign-out closes only that session (4001); block closes all (4003); fake timers no pong → terminated at 60 s and presence offline; protocol pong alone keeps socket past 10 min; plugin ignores `/` upgrade with `sec-websocket-protocol: vite-hmr`; CSP `connect-src` has `wss://pp.test`. Check: `check`, then `npm run build && npm start` with two tabs (101, ping every 25 s). Commit `feat(RC.9): authenticated /api/ws upgrade in the server and the dev bridge (RC-spec WebSocket)`.
- [x] **RC.10 Live events from posts, comments, likes, alerts** — repos and routes `events, likes, comments, posts, notifications, friends`. `notify`, `retract`, `notifyFriendsOfPost` take `outbox?` and call `alertChanged(recipientId)`; mark-read calls `alertChanged(me)`; like/unlike publish `post.counts`; comment add/edit/delete publish `comment.changed` + `post.counts`; post create publishes `feed.posted`; `alert.changed { unread }` after commit, once per recipient per request. Tests: like → one `post.counts` + one `alert.changed` (`unread: 1`) to author; self-like no `alert.changed`; double like one event set; comment → `comment.changed`; post by A → `feed.posted { authorId: A }`; rolled-back comment nothing; throwing publisher still 200. Commit `feat(RC.10): publish live updates for posts, comments, likes and alerts (RC-spec §7)`.
- [x] **RC.11 Client socket and catch-up** — `src/data/realtime.ts` (+test), `src/data/http/keys.ts`, `hooks.ts`, `provider.tsx`, `index.ts`. `type ConnectionState = 'connecting'|'open'|'reconnecting'|'closed'`; `createRealtime(o: { queryClient; url; me; socket?; random? }): Realtime` with `start()`, `stop()`, `state()`, `subscribe(fn)`, `sendTyping(conversationId)` (≤ every 3 s), `onOpen(fn)`; `useConnectionState()`, `useLive()`; `POLL` → `poll(live)` (`refetchInterval: live ? false : POLL_MS`) for notifications, unread count, incoming requests, feed head, chat hooks. Keys: `conversations`, `conversationList`, `conversation(id)`, `messagesAll`, `messages(id)`, `directWith(userId)`, `chatUnread`, `presence`, `typing(id)`, `privacy`. Events: `message.*` → `setQueryData` on `messages(id)` deduped by `id`/`clientId`, then invalidate list and `chatUnread`; `post.counts` → `patchPost` (ignore own); `feed.posted` → invalidate `feedHeads` unless own; `alert.changed` → `setQueryData(keys.unread)` + invalidate list; `comment.changed` → invalidate `commentsOf(postId)` unless own; `typing` → 6 s expiry; `presence`. Reconnect `backoffDelay`; visible/online reconnect at once; hidden tab doesn't reconnect; missing pong 10 s after JSON ping → reconnect; 4001/4003 → `closed` + invalidate session. Catch-up on every open after the first: `after=<newest id>` until `!hasMore` for active `messages(id)`; invalidate list, notifications, feedHeads, chatUnread. `DataProvider` starts when signed in, stops on null. Tests: states with delays in bounds; visible reconnects at once; polling off while open, back on within one interval; duplicate `message.new` once; own `post.counts` ignored; catch-up only for the open thread; 4003 no reconnect; `stop()` on sign-out. Commit `feat(RC.11): client socket with backoff, heartbeat, catch-up and polling fallback (RC-spec §8)`.
- [x] **RC.12 ChatRepo, PresenceRepo, queue, drafts, hooks** — `src/data/repos.ts`, `src/data/http/{chat,presence,chat-queue,drafts,layer}.ts`, hooks, tests. `ChatRepo { list(cursor?); unreadCount(); get(id); directWith(userId); messages(id, { before?; after? }); send(target: { conversationId } | { userId }, input): Promise<{ conversationId; message }>; edit(id, patch); remove(id); markRead(id, messageId); createGroup(name, memberIds); rename(id, name); addMember(id, userId); removeMember(id, userId); mute(id, on); typing(id) }`; `PresenceRepo { online(); getPrivacy(); setPrivacy(showOnline) }`; `DraftsRepo += getChat(userId, threadKey), saveChat(...), clearChat(...)` key `pp.chatDraft.<userId>.<threadKey>` (`threadKey` = conversation id or `to:<userId>`). Queue (`chat-queue.ts`, module-level `Map<clientId, Pending>`, `Pending = { clientId; target; input; firstAt; status: 'sending'|'failed' }`): waits while offline/socket down; retries on `onOpen`/`online` with same `clientId`; `now - firstAt >= 120_000` → `failed`; 4xx other than offline/server fail at once; `retry(clientId)` resets `firstAt`; `discard(clientId)`. Hooks `useConversations()`, `useChatUnread()`, `useConversation(id)`, `useDirectWith(userId)`, `useMessages(id)` (merges pending by `clientId`), `useTyping(id)`, `useOnlineFriends()`, `usePrivacy()`, `usePendingSends()`. Offline edits/deletes/group changes → `DataError('offline')`. Tests: offline then back → exactly 1 POST; racing Retry same `clientId`, one item; 119,999 ms sending, 120,000 failed; direct send moves draft `to:<id>` → `<conversationId>`; edit offline `offline`; chat drafts per thread independent of post draft. Commit `feat(RC.12): ChatRepo, PresenceRepo, the send queue and chat drafts (RC-spec Client)`.
- [x] **RC.13 Navigation and routes** — `src/app/layouts/{nav-config,BottomNav,TopBar,NavItem}`, `router.tsx`, `src/features/messages/MessagesLayout.tsx`, i18n, `shell.test.tsx`, `tests/e2e/shell.spec.ts`. `NavId += 'messages'`; order feed, people, messages, post, alerts, profile; badge `useChatUnread()`; routes `messages`, `messages/new`, `messages/to/:handle`, `messages/:conversationId`, `messages/:conversationId/info`; keys `nav.messages`, `nav.messagesBadge_one|_two|_other`. Tests: 6 items in order en/he; badge hidden at 0; phone targets ≥ 44×44 at 390 px; Hebrew labels don't wrap or clip (e2e boxes). Commit `feat(RC.13): Messages navigation item and routes (RC-spec §1)`.
- [x] **RC.14 Conversation list** — `src/features/messages/{MessagesPage,ConversationList,ConversationRow,ConversationAvatar}.tsx`, `src/components/PresenceDot.tsx`. Rows per RC-spec §2; menu Mute/Unmute; load more 20; empty Pit `wave` "No messages yet" + Find friends; ≥ 1120 two panes with "Pick a conversation". Tests: each preview kind; muted unread bold without badge; empty/loading/offline; two panes at 1280. Commit `feat(RC.14): conversation list (RC-spec §2)`.
- [x] **RC.15 Thread view** — `src/features/messages/{ThreadPage,MessageList,MessageBubble,CodeBlockView,SharedPostCard,SystemLine,ReceiptLine,TypingLine,ConnectionLine,NewMessagesPill}.tsx`, `src/app/overlay.ts` (`OVERLAY_PARAMS += 'msg'`). Grouping by sender/day (Today, Yesterday, date); own at inline-end on `--brand-soft`; scroll-up loads and keeps position; pinned bottom else `ArrowDown` pill; `markRead` only visible + focused + document visible; "Seen"/"Seen by N"; typing keys `chat.typing.one|two|many`; Edit (15 min) and Delete with `ConfirmDialog`; "edited", "Message deleted"; code LTR, Copy, collapse at 12; shared post "This post is no longer available"; read-only footers ("You're no longer friends" + Add friend; "This account is blocked"); `ConnectionLine` none when open, "Connecting…" after 2 s, "Reconnecting…". Tests: new message while scrolled up shows pill, `scrollTop` unchanged; pinned at bottom; day separators in he; Hebrew message `dir="rtl"`, code `dir="ltr"`; no `markRead` while hidden; typing text 1/2/3; Connecting hidden at 1,999 shown at 2,000; `#m-<id>` scroll + highlight (none reduced motion). Commit `feat(RC.15): chat thread (RC-spec §4)`.
- [x] **RC.16 Chat composer** — `src/features/messages/{ChatComposer,CodeBlockField,PendingBubble}.tsx`, `MentionInput` `candidates?`. Members-only picker (active, not blocked); Add images (1–4, disabled offline), Code block (label ≤ 30), Send; desktop Enter sends, Shift+Enter newline; phone Enter newline; per-thread draft; typing via `chat.typing`; pending "Sending…" then "Not sent · Retry" + Delete; `beforeunload` while `usePendingSends() > 0`. Tests: Enter vs Shift+Enter per breakpoint; 4,001 blocked; picker members only; offline Sending… and image button disabled; 2 min Retry/Delete; `beforeunload` only while pending; draft per thread. Commit `feat(RC.16): chat composer with mentions, images, code and queued sends (RC-spec §4, §8)`.
- [x] **RC.17 Groups UI** — `src/features/messages/{NewGroupPage,ConversationInfo,MemberPicker}.tsx`, i18n `chat.system.*`. `/messages/new` (name ≤ 60, ≥ 2 friends, ≤ 19); info route (dialog ≥ 640, page on phones): members (Owner, Blocked labels), Rename (owner), Add (own friends), Remove (owner), Leave (confirm), Mute; system lines only from i18n keys. Tests: Create disabled with 1 friend; 20th allowed, 21st blocked; non-owner no Rename/Remove; Leave → `/messages`; Back closes info dialog; system lines contain no HTML from names. Commit `feat(RC.17): new group and conversation info (RC-spec §5)`.
- [x] **RC.18 Starting chats, sharing posts, mention alerts** — `PersonCard.tsx`, `ProfileHeader.tsx`, `LikersDialog.tsx` (if M4.1 landed), `src/features/messages/{MessageButton,DirectThreadPage,SharePicker}.tsx`, `PostMenu.tsx`, overlay `'share'`, alerts `describe.ts`/`AlertItem.tsx`. `MessageButton({ userId })` secondary, friends only; existing conversation or `/messages/to/:handle`; ≥ 1120 opens a dock window; after first send navigate with `replace`. PostMenu "Send in a message" → `?view=share&post=<id>`. Keys `alerts.mention.group` ("{{actor}} mentioned you in {{name}}"), `alerts.mention.direct`; target `/messages/:id#m-<messageId>`. Tests: non-friend no button; existing opens it; unsent thread replaces URL (history length unchanged); share sends `sharedPostId`; mention alert links to `#m-`. Commit `feat(RC.18): message buttons, sharing posts and chat mention alerts (RC-spec §1, §6)`.
- [x] **RC.19 Floating chat dock** — **Added 2026-12-14:** `useOpenChat()` (`src/features/messages/openChat.ts`, the RC.18 seam) opens a dock window from 1120 px for MessageButton (test it); a presence dot on `ChatHead`/`DockWindow`; images opened in a dock window must open (`ImageViewer` finds the conversation from the route today — carry it in the overlay, e.g. a `conv` param). `src/features/chat-dock/{ChatDock,DockWindow,ChatHead,DockListPopover,dock-state}`, `src/data/ui-prefs.ts` (`dock: { open: string[]; minimized: string[] }`), `AppLayout.tsx`. ≥ 1120 only, hidden on `/messages*`; windows ~328×440, `role="dialog"`, `aria-modal="false"`, labelled; Minimize, Open full page, Close; Escape minimizes; focus moves in, no trap; 4th collapses oldest into a head with unread badge; no history entries; incoming message doesn't open a window. Tests: open 4 → 3 windows + 1 head; survives reload; Escape minimizes and focus leaves; hidden at 1119 and on `/messages/x`; socket message for a closed conversation changes only the badge. Commit `feat(RC.19): floating chat dock (RC-spec §3)`.
- [x] **RC.20 Presence dots and Privacy setting** — `src/components/{Avatar,PresenceDot}.tsx`, `src/features/settings/sections/PrivacySection.tsx`, `SettingsPage.tsx`, call sites. Green dot (`--success`) for online friends; Privacy: "Show when I'm online" and "Chats are private between their members". Tests: off → `setPrivacy(false)`, dots disappear; non-friend never a dot; he toggle. Commit `feat(RC.20): presence dots and the Privacy setting (RC-spec §4)`.
- [x] **RC.21 Seed chats** — `api/_db/seed/chat.ts`, seed index, unseed, `seed.db.test.ts`. 3 directs + a group of 5 among seeded people and the demo student; unread, one code block, one shared post, one mention of the demo student; `is_seed`; idempotent. Tests: seed twice same counts; unseed leaves no chat rows; tokens name members. Commit `feat(RC.21): seed chats and a group (RC-spec Data model)`.
- [x] **RC.22 E2E** — `tests/e2e/{chat,chat-group,chat-offline,live}.spec.ts`, `tests/e2e/fixtures.ts` (two-context helper). Phone + desktop, en + he: two contexts, real `/api/ws`: send/receive, typing, Seen, edit, delete; group create, add, mention → alert in other context; offline send → Sending… → back → exactly one bubble both sides; `page.routeWebSocket('**/api/ws', ws => ws.close())` + `page.clock`: badge and feed pill update by polling at 31 s, connection line shows; live like count across contexts; first spec checks the socket reaches the real server under `VITE_MOCK_API=1`; no horizontal scroll at 390. Check: `verify`, ui-verifier. Commit `test(RC.22): e2e for chat and live updates (RC-spec Testing)`.
- [ ] **RC.23 Owner checkpoint: Render smoke and keep-awake check** — 101 on `wss://<service>.onrender.com/api/ws`; evil Origin 403; two devices chat live; sign-out closes only that session's other tab socket. Keep-awake: one idle connected tab, no HTTP for 20 min; record whether the instance slept, reconnect time, and that Neon compute shows no activity. Notes. Commit `docs(RC.23): record the realtime smoke and keep-awake results`.
- [x] **RC.24 Docs and SPEC amendments** — `docs/SPEC.md` (§3.2, §6.1, §6.3, §6.4.3, §6.7, §6.8, §6.10, §6.11, §8.3–§8.5, §12, §13.1), `CLAUDE.md` (only `src/data/realtime.ts` uses `WebSocket`; only `server/realtime.ts` imports `ws`), `README.md`, the RC-spec (rulings above). Check `verify`. Commit `docs(RC.24): realtime and chat in SPEC, CLAUDE.md and README`.

## MK: Code market (owner decision 2026-12-11)
**Design:** `docs/superpowers/specs/2026-12-11-code-market-design.md` (cite "MK-spec §n"; SPEC § as amended by MK.18). **Runs after RD, IM and RC**, and needs **M6.3** (`createGitHubClient`, before MK.5) and **M6.6** (`highlight.ts`, Shiki, before MK.10). Uses IM's `searchKey`, `ImageGrid`, `MediaRepo`, post `images`, `?view=` overlays; RC's `Outbox`, `RouteDeps.hub?`, `serverEventSchema`, `audienceFor`, `notify`/`retract` with `outbox?`, `createRealtime`, 6-item `NAV_ITEMS`, `SharedPostWire`.
**Goal:** Prompt, Code and project posts can be listed; members save, rate, review and use listings; `/market` is searchable; Market is the 7th nav item; "Popular in the market" side card. A listing **is** the post (1:1 `listings` row).

**Controller rulings on the planner's 18 conflicts (accepted as pinned):** (1) MK.5 needs M6.3, MK.10 needs M6.6; no new package; `highlightCode` beside M6.6's `highlight()`; `is_template` added to `GitHubRepoJson`. (2) Plain columns `listings.search_text` and `title_key`, written by the server in the same transaction via `marketSearchText()`; niqqud folded in JS (`searchKey`); trigram GIN on `title_key`. (3) No "·" in rating display. (4) Add `GET listings/:id`. (5) Use limit = in-memory limiter (one process), 429 ignored by the client; listing writes 10/10 min and ratings 30/10 min from an append-only `market_actions` log. (6) Admin review delete removes the whole rating. (7) Relisting keeps the first `listed_at`. (8) Alert plumbing: `PREF_COLUMN`, rebuilt `notifications_type_valid`, `groupKeyFor('listing_saved', id) = 'listing_saved:<id>'`. (9) Popular fills up with 0-recent-save listings, newest first. (10) `Post.listing?: ListingSummary` on the post wire. (11) Cards carry `preview` (3 lines, ≤ 300 code points). (12) `sort` optional: with `q` → relevance, else newest. (13) GitHub down → keep stored `isTemplate` (false when new); `templates` with false → `template_only`. (14) Limits counted in code points (`charCount`). (15) `listing.changed { postId; actorId }` to everyone, own ignored. (16) Opaque offset cursor, client dedupes by `postId`. (17) Code posts take 0–4 images. (18) MK.9 updates RC.13's "6 items" tests.
**Controller ruling (MK.1 owner step):** the owner run is "no questions"; MK.1 runs locally only and sets `MARKET.fuzzy` from the local result; the Neon check becomes a step of the first deploy that includes MK (Notes TODO). ILIKE is always the matcher, so search is correct in any locale either way.

**Global constraints (MK; binding):**
- Code post: code ≤ **20,000** code points, language ≤ **30** (combobox list + free text), source URL `https://github.com/...` or `https://gist.github.com/...`, 0–4 images; feed clamps **12** lines (**8** phones), post page unclamped; Copied **2 s**; Tab inserts **2 spaces**; code stored byte-for-byte, `dir="ltr"`, never mirrored, no wrap.
- Listing: title required ≤ **80** (§9 direction); category one of `prompts | prompt_packs | agent_skills | claude_md | code_snippets | ui_components | templates | scripts_tools` (`templates` only when `isTemplate`); tags **0–5**, each ≤ **24**, lowercase, Hebrew/Latin letters, digits, `-`; notes sanitized Markdown ≤ **2,000**, no mentions.
- Ratings 1–5, one per member, changeable/removable; review ≤ **1,000**, plain, no mentions; author can't save, rate or count as use; average from **3** ratings else "New" + count; Bayesian `(sum + 3.5*3) / (count + 3)`.
- Popular: saves **made** in last **30 days**, ties newest `listed_at`, up to **3**, hidden when no listings.
- Used count: distinct members (not author), first action per pair, via `copy | github | template`, **60/min**, `POST use` 204 for repeats and unlisted.
- Rate limits: listings 10/10 min, ratings 30/10 min. Pages of **10**. Search debounce **300 ms**, `q` ≤ 100.
- Search: `pg_trgm` on Neon; case-insensitive, niqqud-insensitive; title, then tags, then the rest; listed only.
- Nav **7 items**: Feed, People, Messages, **Market** (lucide `Store`), Post, Alerts, Profile. At 390 px targets ≥ 44 px, Hebrew labels don't wrap/clip; fallback icons with 11 px labels; if that fails, stop and ask the owner; never move items into menus.
- Unlisting keeps saves, ratings, reviews, used count hidden; while unlisted saves/ratings → `not_found`, use records nothing; post delete cascades.
- No prices, licenses, badges, versions, review replies or approval queue. i18n en/he, tokens, logical CSS, `promptpit-design`, one `--brand` per view, lucide only, user text `dir` from `textDirection`.

**Review focus (MK):** 1. Reputation gaming (self-save/rate/use refused or ignored; concurrent rate → one row; 1×5 ranks below 20 avg 4.5; 2 ratings "New · 2 ratings"; stars-only change no alert) — MK.2, MK.6. 2. Used-count idempotence (copy twice, feed then page, concurrent first uses → 1; author 0; unlisted 204 no row; 61st → 429 no row, nothing shown) — MK.6, MK.12. 3. Search and tag text edges (`%`, `_`, `\` escaped; niqqud both ways; case; whitespace `q` = no search; 101-char `q` refused; `React`/`react` one tag; `C#`, `node.js`, 25 chars, 6th tag refused; niqqud stripped from tags) — MK.1, MK.2, MK.7. 4. Code fidelity (tabs, trailing spaces, CRLF, leading blank line, trailing newline, Hebrew comment, RLM byte-identical through POST→DB→GET→Copy; 20,000 code points with emoji accepted, 20,001 refused; LTR in Hebrew UI; sideways scroll) — MK.3, MK.5, MK.10. 5. Listing lifecycle (unlist then save `not_found`; relist restores counts, same `listed_at`; listed Link edited to non-repo URL → `conflict` "Remove it from the market first"; template turned off → Open on GitHub at once, `templates` refused at next edit; GitHub rate-limited keeps stored flag; caption edit updates search; post delete removes everything incl. market alerts) — MK.5, MK.6.

**Parallel (≤ 2 implementers in worktrees + 1 reviewer; i18n shared → UI serial; migrations serial):** (MK.1 ∥ MK.2), MK.3, MK.4, (MK.5 ∥ MK.7), (MK.6 ∥ MK.8), UI serial MK.9 → MK.15, MK.16 pairs with a UI task after MK.8, then MK.17, MK.18.

- [x] **MK.1 Check `pg_trgm` and Hebrew locally** — `api/_db/trgm-locale.db.test.ts`; Notes "MK.1 trigram locale". On a `createTestDb({ migrated: false })` clone: `create extension if not exists pg_trgm`; `show_trgm('שלום')` non-empty with a Hebrew trigram; `similarity('שלום עולם','שלום') > 0`; record `datctype`, `datlocprovider`. Produces `MARKET.fuzzy` (local result; Neon check at deploy). ILIKE over normalised `title_key`/`search_text` is always the matcher; with `fuzzy`, `word_similarity(q, title_key) >= 0.4` is ORed in. Commit `test(MK.1): check pg_trgm Hebrew trigram extraction (MK-spec Constraints)`.
- [x] **MK.2 Market rules** — `shared/rules/market.ts` (+test). `LISTING_CATEGORIES` (8 ids in order, `as const`), `type ListingCategory`; `MARKET = { titleMax: 80, tagsMax: 5, tagMax: 24, notesMax: 2000, reviewMax: 1000, codeMax: 20000, languageMax: 30, ratingsForAverage: 3, bayesPrior: 3.5, bayesWeight: 3, popularDays: 30, popularMax: 3, pageSize: 10, ratingsPageSize: 20, tagSuggestMax: 8, qMax: 100, searchDebounceMs: 300, previewLines: 3, previewMax: 300, fuzzy: <MK.1> } as const`; `RATE_MARKET = { listings: { max: 10, windowMin: 10 }, ratings: { max: 30, windowMin: 10 }, uses: { max: 60, windowMin: 1 } }`; `type ListablePost`; `isListable(p)`; `primaryActionFor(p, isTemplate): 'copy_prompt'|'copy_code'|'use_template'|'open_github'`; `templateRepoOf(p)`; `normalizeTag(raw)` (trim, NFD, strip `\p{Mn}`, lowercase, spaces → `-`, `/^[a-z0-9א-ת]+(-[a-z0-9א-ת]+)*$/`, ≤ 24); `normalizeTags(raw[]): { tags; invalid }`; `marketSearchText({ title; tags; notes?; caption?; prompt?; code? })`; `escapeLike(s)`; `bayesScore(count, sum)`; `ratingDisplay(count, sum)`; `canTemplateCategory(isTemplate)`; `previewOf(text)`. Tests: text/video/image refused, link without repo refused, with repo accepted; `' React '` → `react`; `'שָׁלוֹם'` → `שלום`; `'Next JS'` → `next-js`; `'C#'`, `'node.js'`, `'-a'`, `'a--b'`, 25 chars → `null`; `normalizeTags(['React','react','x'])` → `['react','x']`; `escapeLike('50%_\\')` → `50\%\_\\\\`; `bayesScore(0,0) === 3.5`, `(1,5) === 3.875`, `(20,90) > (1,5)`, `(3,6) < 3.5`; `ratingDisplay(2,10).kind === 'new'`, `(3,14)` → 4.7, `(3,13)` → 4.3; `marketSearchText` lowercase without niqqud. Commit `feat(MK.2): market rules: eligibility, tags, ratings, search text (MK-spec §2, §4)`.
- [x] **MK.3 Code type, listing types, schemas, wire** — `shared/domain/{types,schemas,limits,errors}.ts`, `shared/market-api.ts` (+test), `shared/data-api.ts` (`NotificationWire.stars?`, `alertPrefsPatchSchema`), `shared/chat-api.ts` (`SharedPostWire.kind += 'code'`). `PostBody += { type: 'code'; code; language?; sourceUrl?; images? }`; `LIMITS += { code: 20000, language: 30 }`; `PostPatch += code?, language?, sourceUrl?`; `ListingSummary { title; category; tags; listed }`; `Post.listing?`; `Listing` per spec; `Notification.type += 'listing_saved' | 'listing_reviewed'`; `AlertPrefs +=` both; `Draft.listing?: ListingDraft { on; title; category: ListingCategory | ''; tags; notes }`; `NewPostInput += listing?`; reasons `own_listing`, `not_listable`, `listed` (conflict "Remove it from the market first"), `template_only`. `market-api.ts`: `listingInputSchema`, `ratingInputSchema { stars: 1..5 int; review? }` (trimmed, ≤ 1,000, empty → undefined), `useInputSchema { via }`, `marketQuerySchema { q?; category?; tag?; sort?: 'newest'|'saved'|'used'|'rated'; tab = 'all'; cursor? }`, `ListingWire = Listing & { listed; viewerSaved; viewerRating? }`, `MarketCardWire { postId; type: 'prompt'|'code'|'link'; listing; author; preview?; repo? }`, `MarketPageWire { items; nextCursor: string | null }`, `RatingWire`, `RatingsPageWire`, `SaveResult { saved; saveCount }`, `RatingResult { ratingCount; ratingSum }`, `TagSuggestion { tag; count }`, `MARKET_ROUTES` (`market(q)`, `marketTags(prefix)`, `marketPopular()`, `postListing(id)`, `listing(id)`, `listingSave(id)`, `listingRating(id)`, `listingRatings(id, cursor?)`, `listingRatingOf(id, userId)`, `listingUse(id)`). Tests: code keeps whitespace and CRLF; whitespace-only `code_required`; 20,000 code points with emoji ok, 20,001 refused; 31-char language refused; gitlab URL refused, gist accepted; `['C#']`, 6 tags, 81-char title refused; stars 0, 6, 4.5 refused; 1,001 review refused; bad `sort` and unknown keys refused. Commit `feat(MK.3): Code post type, listing types, schemas and wire (MK-spec §1, Data model)`.
- [x] **MK.4 Schema, migration, route stubs, factories** — `api/_db/schema.ts`, `drizzle/NNNN_code_market.sql`, mappers (+test), `schema.db.test.ts`, `events.ts` (`PREF_COLUMN`), `shared/rules/notifications.ts` (+test), `api/_data/routes/{index,listings,market}.ts` (stubs `[]`), `api/_test/factories.ts`. `posts_type_valid += 'code'`; `listings` (`post_id` PK FK cascade, `title`, `title_key`, `category` check, `tags text[] default '{}'`, `notes`, `is_template default false`, `search_text not null`, `listed_at`, `unlisted_at`, `updated_at`, `save_count`, `used_count`, `rating_count`, `rating_sum` ≥ 0, `bayes_score numeric generated always as ((rating_sum + 10.5) / (rating_count + 3)) stored`, `is_seed`); indexes GIN `title_key gin_trgm_ops`, GIN `search_text gin_trgm_ops`, GIN `tags`, `(listed_at desc, post_id desc)`, `(save_count desc)`, `(used_count desc)`, `(bayes_score desc)`; `listing_saves (post_id FK cascade, user_id FK cascade, created_at, is_seed)` PK pair, index `(created_at)`; `listing_uses (post_id, user_id, first_at, via check, is_seed)` PK pair; `listing_ratings (post_id, user_id, stars 1–5, review, created_at, edited_at, is_seed)` PK pair, index `(post_id, created_at desc)`; `market_actions (id, user_id, kind 'listing'|'rating', created_at)` pruned > 1 day on insert; `alert_prefs.listing_saved`, `listing_reviewed` default true; `notifications_type_valid` rebuilt with all IM, RC and MK types. SQL starts with `CREATE EXTENSION IF NOT EXISTS pg_trgm;` added by hand to the new, unapplied file and reviewed. Factories `makeCodePost`, `makeListing`. Tests: generate green; `bayes_score` equals `bayesScore` for (0,0), (1,5), (20,90); duplicate save violates PK; stars 6 violates check; post delete cascades the 4 tables and market alerts; `type='code'` accepted. **Also do the MK.3 stub removal (see the MK.3 note in Notes and deviations).** Commit `feat(MK.4): listings, saves, uses, ratings tables and pg_trgm (MK-spec Data model)`.
- [x] **MK.5 Code posts and listing writes** (needs M6.3) — repos `posts`, `listings`; route `posts`; `api/_lib/github.ts` (`is_template`); mappers; `posts.db.test.ts`, `listings-write.db.test.ts`. `POST /posts` accepts `type:'code'` and optional `listing` in one transaction (non-listable → `not_listable`); `PUT /posts/:id/listing` → `ListingWire` (author; others `not_found`/`forbidden`; relist clears `unlisted_at`, keeps `listed_at`); `DELETE /posts/:id/listing` → 204 idempotent; `createListingsServer(db, opts: { now?; github? })`; `checkTemplate(repo, prev)` before the transaction (error keeps `prev ?? false`; `templates` + false → `template_only`); listed post PATCH recomputes `search_text`, `is_template`; Link URL no longer a repo → `conflict`/`listed`; rate limit from `market_actions`; wire `Post.listing` when listed or for the author; code posts never set `has_repo`. Tests: Review focus 4 round trip; one transaction with a fault after post insert leaves neither row; others' PUT `forbidden`; text post `not_listable`; `template_only`; fake GitHub 429 keeps `true`, off becomes `false` next edit which refuses `templates`; relist keeps counts and `listed_at`; caption edit changes `search_text`; 11th write `rate_limited`; unlisted absent for others, `listed:false` for author. Commit `feat(MK.5): Code posts, listing create, edit and unlist on the server (MK-spec §1, §2)`.
- [x] **MK.6 Saves, ratings, uses, alerts, live events** — `api/_data/repos/listing-engagement.ts`, `api/_data/routes/listings.ts`, repos `events`, `notifications`, `api/_lib/memory-rate.ts` (+test), `shared/realtime/events.ts`, `shared/rules/realtime.ts`, `listings.db.test.ts`. `PUT|DELETE listings/:id/save` → `SaveResult` (row lock + recount); `PUT listings/:id/rating` → `RatingResult` (upsert, `edited_at`); `DELETE listings/:id/rating`; `GET listings/:id` → `ListingWire`; `GET listings/:id/ratings?cursor` (20, newest); `DELETE listings/:id/ratings/:userId` admin only; `POST listings/:id/use { via }` → 204 (`on conflict do nothing`, `used_count + 1` only on insert). Author save/rate → `forbidden`/`own_listing`; unlisted for others → `not_found`; author or unlisted use → 204 no row. `createMemoryLimiter({ max, windowMs }, now?)` `{ hit(key) }`; over limit 429. Alerts: `listing_saved` grouped, unsave retracts; `listing_reviewed` on first rating or changed review text (delete actor's unread, insert new); rating delete retracts; none for own. `NotificationWire.stars`, `quote` at list time. `serverEventSchema += { t: 'listing.changed'; postId; actorId }` to everyone via `Outbox` after commit (save, rating, rating delete, listing put/unlist, new use). Tests: all of Review focus 1 and 2; concurrent saves 1 row; stars-only no new alert; new review text 1 unread; `prefs.listing_saved=false` none; member admin DELETE `forbidden`; rolled-back save publishes nothing; own event carries `actorId`. Commit `feat(MK.6): saves, ratings, reviews, used count, alerts and live events (MK-spec §3, §4)`.
- [x] **MK.7 Market query, search, tags, popular** — `api/_data/repos/market.ts`, `api/_data/routes/market.ts`, `market.db.test.ts`. `GET market` → `MarketPageWire` (10, offset cursor; `all` listed; `saved` listed + mine saved; `mine` incl. unlisted; `q` without sort → tier 0 `title_key`, 1 tag contains, 2 `search_text`, then `listed_at desc, post_id desc`; sorts `newest`, `saved`, `used`, `rated` (`bayes_score`) each then `listed_at desc, post_id desc`; key `searchKey(q)` → `escapeLike`, `ILIKE … ESCAPE '\'` plus `word_similarity` when fuzzy). `GET market/tags?prefix` → ≤ 8 (`unnest`, prefix, count desc then tag). `GET market/popular` → ≤ 3 (recent saves desc, `listed_at desc`, filled with 0-save; `[]` if none). Tests: Hebrew tag, Hebrew with/without niqqud, English any case, code-body-only word found; title > tag > body; `q='%'` literal only; each sort and tie-break; explicit sort overrides relevance; unlisted hidden in all/saved/popular/tags, shown in mine; save at exactly now − 30 d counts, 1 ms earlier doesn't; equal counts → newest; `EXPLAIN` on 300 listings < 50 ms (recorded). Commit `feat(MK.7): market search, sorts, tags and popular (MK-spec §5, §6)`.
- [x] **MK.8 MarketRepo, hooks, live** — `src/data/repos.ts`, `src/data/http/{market,layer,keys,drafts}.ts`, hooks, `realtime.ts`, `index.ts`. `MarketRepo { search(q, cursor?); listing(postId); putListing(postId, input); unlist(postId); setSaved(postId, on); rate(postId, input); unrate(postId); ratings(postId, cursor?); removeRating(postId, userId); recordUse(postId, via); tags(prefix); popular() }`, `DataLayer.market`; keys `market`, `marketList(q)`, `listing(id)`, `listingRatings(id)`, `marketTags(prefix)`, `marketPopular`; hooks `useMarket(q)` (dedupe `postId`), `useListing`, `useSaveListing`/`useRateListing` (optimistic, rollback), `useRecordUse` (fire-and-forget, never shows errors), `useTagSuggestions`, `usePopularListings`, `useListingRatings`, `usePutListing`, `useUnlist`; `listing.changed` (not own) invalidates listing, ratings, popular; drafts persist `listing`. Tests: save flips before resolve, rolls back on offline; 429 from `recordUse` not shown; duplicates across pages once; own event ignored; draft round trip. Commit `feat(MK.8): MarketRepo, hooks and live listing updates (MK-spec Client)`.
- [x] **MK.9 Market nav item and route** — nav files, `router.tsx`, `src/features/market/MarketPage.tsx` shell, i18n, `shell.test.tsx`, `tests/e2e/shell.spec.ts`. `NavId += 'market'`, `{ id: 'market', to: '/market', icon: StoreIcon, fillWhenActive: false }` after messages; route `market`; `nav.market` (he "שוק"). Tests: 7 items in order en/he; 390 px Hebrew targets ≥ 44×44, no wrap/clip, no horizontal scroll; 640 px Hebrew top bar fits; RC.13 assertions updated. Fallback 11 px labels; else stop and ask the owner. Commit `feat(MK.9): Market navigation item and route (MK-spec §6)`.
- [ ] **MK.10 Code post card** (needs M6.6) — `src/features/post-card/{CodeBlock,PostBody,ActionBar,PostHeader}.tsx`, `useCopyText.ts`, `src/features/github/highlight.ts` (`highlightCode`), `src/features/code/languages.ts`. `highlightCode(code, lang, theme)`; `highlight(code, path, theme)` delegates; `CODE_LANGUAGES` (~20 `{ id; label; shiki }`), `shikiLangFor(language?)`; `CodeBlock({ code; language?; clamp })` (`dir="ltr"`, `overflow-x-auto`, `white-space: pre`, clamp 12/8, "Show all code"); ActionBar `copy?: { text; kind: 'prompt'|'code'; onCopied? }`; source attachment; `post.verb.code` "Shared code". Tests: clamp 12 desktop / 8 phone, post page full; Copy exact (tabs, CRLF, trailing newline); known language Shiki spans, unknown plain; he `dir="ltr"`, no mirror; long lines scroll, no wrap; images via `ImageGrid`. Commit `feat(MK.10): Code post card with highlighting and Copy code (MK-spec §1)`.
- [ ] **MK.11 Composer: Code type and listing switch** — composer `type-param`, `TypeSwitcher`, `useComposer`, `validate`, `fields/{CodeFields,LanguageCombobox}.tsx`, `src/features/market/ListingFields.tsx`, `ComposerCard.tsx` (Code shortcut, lucide `CodeXml`), `EditPostDialog.tsx`. `POST_TYPES += 'code'`, `/compose?type=code`; Tab inserts 2 spaces, Shift+Tab/Escape leave; `ListingFields({ value; onChange; isTemplate; errors })`; "List in the market" switch for prompt, code, link-with-repo; Post disabled until listing valid; listing in the same `posts.create`. Tests: Tab 2 spaces keeps caret; 20,001 error; switch on + empty title disables Post; Templates hidden for non-template; 6th tag refused with hint; suggestions for `re`; draft restores listing; switch hidden for text. Commit `feat(MK.11): Code composer and listing from the composer (MK-spec §1, §2)`.
- [ ] **MK.12 Listing dialog, feed chip, market panel, reviews** — `src/features/market/{ListingDialog,MarketChip,MarketPanel,PrimaryAction,ReviewsTab,RatingForm,RatingStars,ReviewItem}.tsx`, `PostMenu.tsx`, `PostCardView.tsx`, `PostDetailPage.tsx`, overlay `'listing'`. Overlay `?view=listing&post=<id>`; PostMenu (author, eligible) List / Edit listing / Remove (ConfirmDialog); feed `MarketChip` (lucide `Store`, `/p/:id`) + title; `PrimaryAction` per `primaryActionFor` records use (`copy`; `template` → `https://github.com/<o>/<r>/generate`; `github`); code viewer from a listing records `github`; `ratingDisplay`, no "·"; tabs Comments | Reviews, `#reviews`; Copy from a listed feed card records a use. Tests: author-only menu; remove keeps post, author sees "Not in the market"; "New · 2 ratings" vs "4.6" + "12 ratings", he `_two`; rating form hidden for author; star change keeps review; admin Delete on others' reviews; template href exact; one `--brand` per view; Back closes dialog. Commit `feat(MK.12): listing dialog, market chip, market panel and reviews (MK-spec §2–§5)`.
- [ ] **MK.13 Market page** — `src/features/market/{MarketPage,MarketSearch,CategoryChips,SortMenu,MarketTabs,ListingCard,params}`. `parseMarketParams(search)`, `marketHref(p)` (URL is state); search `type="search"`, `dir="auto"`, 300 ms; chips scroll sideways on phones; `SortMenu` sends `sort` only when picked; tabs All/Saved/My listings; `ListingCard` (title `textDirection`, category, tags → `/market?tag=`, author, type icon, 3-line LTR preview or repo line, ★/New, saves, used, Save `aria-pressed`); infinite 10; Pit empty states (no listings + composer link, no results + Clear filters, nothing saved). Tests: loading/empty/no results/Saved/Mine; one request after 300 ms; tag chip sets `?tag=`; with `q` label Relevance until picked; Hebrew title `dir="rtl"`, preview `dir="ltr"`; no horizontal scroll at 390. Commit `feat(MK.13): market page with search, categories, sorts and tabs (MK-spec §5)`.
- [ ] **MK.14 Popular card, alerts, toggles** — `src/features/feed/{SideColumn,PopularMarket}.tsx`, alerts `describe.ts`/`AlertItem.tsx`, `AlertsSection.tsx`. `PopularMarket` under Live this week (≥ 1120), hidden when `[]`, "See the market" → `/market?sort=saved`; `alerts.listingSaved_one|_two|_other` → `/p/:id`; `alerts.listingReviewed` (stars + quote) → `/p/:id#reviews`; toggles `settings.alerts.listing_saved`, `listing_reviewed` default on. Tests: hidden at 1119 and empty, 3 rows otherwise; he `_two`; stars have an accessible label; toggle off → `prefs.update({ listing_saved: false })`. Commit `feat(MK.14): Popular in the market, market alerts and their toggles (MK-spec §4, §6)`.
- [ ] **MK.15 Accessibility and polish** — keyboard path search → chips → sort → cards → Save; focus returns after the listing dialog; rating stars a radio group (arrows, Hebrew mirror rule); reduced motion; ui-verifier phone/desktop × light/dark × en/he. Commit `feat(MK.15): market keyboard and screen-reader pass (MK-spec Constraints)`.
- [x] **MK.16 Seed the market** — `api/_db/seed/market.ts`, seed index, unseed, `seed.db.test.ts`, the M6.5 fixture with `is_template: true`. ~10 listed seed posts (3 new Code posts, 1 template repo under `templates`, rest prompts/projects with he/en tags); saves, ratings, reviews; one listing with 2 ratings ("New") and one with ≥ 5; `is_seed`; idempotent; `search_text` via `marketSearchText`. Tests: seed twice same counts; unseed leaves no market rows; counters equal row counts. Commit `feat(MK.16): seed market listings, saves and reviews (MK-spec Data model)`.
- [ ] **MK.17 E2E** — `tests/e2e/{market,code-post}.spec.ts`. Phone + desktop, en + he: Code post listed from the composer; found by Hebrew tag and by search with niqqud; Act as another: save, rate 4 with review; Act back: alert; Copy code adds 1 used, second copy doesn't; Use this template opens `…/generate`; Remove hides from All, keeps in My listings; 7-item nav fits at 390 px Hebrew, no horizontal scroll. Check `verify`, ui-verifier. Commit `test(MK.17): e2e for the code market (MK-spec Testing)`.
- [ ] **MK.18 Docs and SPEC amendments** — `docs/SPEC.md` (§3.2, §6.1, §6.3, §6.4, §6.10, §6.11, §8.3–§8.5, §13.1, pinned conflicts, MK.1 fuzzy decision), `CLAUDE.md` (market routes, `pg_trgm`), `README.md`, MK-spec (`GET listings/:id`, plain `search_text`, no "·"). Check `verify`. Commit `docs(MK.18): code market in SPEC, CLAUDE.md and README`.

## M2: Shared database, sign-in, data layer, seed, demo tools
**Rewritten 2026-12-04** for the shared-database design (§13.1; design §7). M2.1 and M2.2 were built for the per-device version and stay as written; M2.4 and M2.10 adapt their output.
**Done when:** a local Postgres runs in Docker with versioned migrations and an idempotent seed (`is_seed` rows, removable with `db:unseed`); create account (invite code, welcome package), sign in, sign out and onboarding work end to end; change password and admin password reset work through the data layer (their Settings UI is M8.2); every §8.3 repository runs over HTTP against session-checked server routes, with tests for every domain rule and every Review focus case owned here; Dexie is gone; no test or local run can touch the shared database; demo tools work in local development only.

**Owner checkpoint (before M2.3):** ask the owner to install and start Docker Desktop, and (recommended on this machine) to cap its VM memory in `%UserProfile%\.wslconfig` with `[wsl2]` / `memory=2GB`, then restart Docker. Tell them to stop Docker when not developing. End the turn and wait for "Docker is running".

- [x] **M2.1 Domain types, schemas, limits, ids, errors** (§8.4, §6.4.1)
  - **Files:** `src/data/{types,schemas,limits,ids,errors}.ts`. Test: `src/data/schemas.test.ts`.
  - **Produces:**
    - All §8.4 types verbatim (`User`, `MediaRef`, `RepoRef`, `LinkPreview`, `PostBody`, `Post`, `Comment`, `Like`, `FriendRequest`, `Friendship`, `Notification`, `AlertPrefs`), with `Lang` re-exported from `ui-prefs.ts`. Plus:
      ```ts
      export type PostType = Post['type']
      export type NotificationType = Notification['type']
      export type FeedTab = 'everyone' | 'friends'
      export type FeedFilter = 'all' | 'prompts' | 'projects'
      export interface FeedQuery { tab: FeedTab; filter: FeedFilter; limit: number }
      export interface FriendState { state: 'self' | 'none' | 'outgoing' | 'incoming' | 'friends'; requestId?: string }
      export type NewPostInput = PostBody & { caption?: string }
      export interface PostPatch { caption?: string; prompt?: string; model?: string; output?: string; url?: string; removeMediaIds?: string[] }
      export type ProfilePatch = Partial<Pick<User, 'displayName' | 'bio' | 'githubUsername' | 'website' | 'avatar' | 'locale'>>
      export interface Draft { type: PostType; caption: string; fields: Record<string, string>; mediaIds: string[]; savedAt: string }
      export const LIMITS = { caption: 5000, prompt: 20000, output: 20000, model: 60, comment: 2000, bio: 160, images: 4, outputImages: 4,
        imageBytes: 10_485_760, videoBytes: 52_428_800, imageMaxEdge: 2048, avatarSize: 512 } as const
      export const ACCEPTED = { image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], video: ['video/mp4', 'video/webm', 'video/quicktime'] } as const
      export const newPostInputSchema: z.ZodType<NewPostInput>   // discriminated on type
      export const commentBodySchema: z.ZodString                // trimmed, 1–2000
      export const profilePatchSchema: z.ZodType<ProfilePatch>   // bio ≤ 160; website http(s) or ''; githubUsername /^[A-Za-z0-9-]{1,39}$/
      export function newId(): string                            // monotonic ULID (ulidx)
      export class DataError extends Error { constructor(public code: 'not_found' | 'forbidden' | 'invalid' | 'quota' | 'conflict', message?: string) }
      ```
  - **Tests:**
    - A text post with an empty or whitespace caption is rejected.
    - Caption: 5,000 characters accepted, 5,001 rejected.
    - An image post with 0 or 5 images is rejected.
    - A prompt of 20,001 characters is rejected; an empty prompt is rejected.
    - A link with `ftp://x` is rejected.
    - A model of 61 characters is rejected.
    - A comment of `'   '` is rejected.
    - Two consecutive `newId()` calls are ordered `a < b`.
  - **Pending: review fix round 3** (the orchestrator dispatches it before ticking M2.1). Reject C0/C1 control characters in URLs; reject repo names `.` and `..`; reject empty seed path segments; pin the lookalike-host tests (e.g. `youtube.com.evil.test`, `evilyoutube.com`); trim profile fields; GitHub logins without leading, trailing or double hyphens; `RepoRef.url` must be `https://github.com/<owner>/<name>`. These rules carry into `shared/domain/schemas.ts` when M2.4 moves the file.
  - **Superseded parts (2026-12-04):** the upload media types (`MediaRef`, image posts, `outputImages`, uploaded video, `User.avatar`, `ProfilePatch.avatar`, `PostPatch.removeMediaIds`, `Draft.mediaIds`, `ACCEPTED` and the byte, edge and avatar-size limits) are removed by **M2.4**, which owns all schema changes from here on. Don't remove them in the fix round.
- [x] **M2.2 Repository interfaces, Dexie schema, provider, architecture test** (§8.3)
  - **Files:** `src/data/repos.ts`, `src/data/dexie/db.ts`, `src/data/provider.tsx`, `src/data/index.ts`. Test: `src/architecture.test.ts`.
  - **Produces:**
    ```ts
    export interface SessionRepo { getCurrentUserId(): string | null; setCurrentUserId(id: string): void; clear(): void;
      isWelcomeDone(): boolean; setWelcomeDone(done: boolean): void; subscribe(fn: () => void): () => void }   // localStorage 'pp.session'
    export interface UsersRepo { get(id: string): Promise<User | undefined>; getByHandle(handle: string): Promise<User | undefined>;
      list(): Promise<User[]>; update(id: string, patch: ProfilePatch): Promise<User> }
    export interface PostsRepo { feed(viewerId: string, q: FeedQuery): Promise<{ items: Post[]; hasMore: boolean }>;
      byAuthor(authorId: string, limit: number): Promise<{ items: Post[]; hasMore: boolean }>; get(id: string): Promise<Post | undefined>;
      create(authorId: string, input: NewPostInput): Promise<Post>; update(actorId: string, id: string, patch: PostPatch): Promise<Post>;
      remove(actorId: string, id: string): Promise<void>; refreshRepoRef(postId: string, repo: RepoRef): Promise<void>; usedModels(): Promise<string[]> }
    export interface CommentsRepo { list(postId: string, opts?: { latest?: number }): Promise<Comment[]>;
      add(actorId: string, postId: string, body: string): Promise<Comment>; edit(actorId: string, id: string, body: string): Promise<Comment>;
      remove(actorId: string, id: string): Promise<void> }
    export interface LikesRepo { toggle(actorId: string, postId: string): Promise<{ liked: boolean; likeCount: number }>;
      hasLiked(userId: string, postId: string): Promise<boolean>; likers(postId: string): Promise<User[]> }
    export interface FriendsRepo { state(viewerId: string, otherId: string): Promise<FriendState>; send(fromId: string, toId: string): Promise<FriendRequest>;
      cancel(fromId: string, toId: string): Promise<void>; accept(viewerId: string, requestId: string): Promise<void>;
      decline(viewerId: string, requestId: string): Promise<void>; unfriend(viewerId: string, otherId: string): Promise<void>;
      friendsOf(userId: string): Promise<User[]>; friendIds(userId: string): Promise<string[]>;
      incoming(userId: string): Promise<Array<{ request: FriendRequest; from: User }>>; suggestions(userId: string, limit: number): Promise<User[]> }
    export interface NotificationsRepo { list(recipientId: string, limit: number): Promise<Notification[]>; unreadCount(recipientId: string): Promise<number>;
      markRead(recipientId: string, id: string): Promise<void>; markAllRead(recipientId: string): Promise<void> }
    export interface MediaRepo { put(blob: Blob, meta: Omit<MediaRef, 'id' | 'src'>): Promise<MediaRef>; url(ref: MediaRef): Promise<string>; remove(id: string): Promise<void> }
    export interface DraftsRepo { get(userId: string): Promise<Draft | undefined>; save(userId: string, d: Draft): Promise<void>; clear(userId: string): Promise<void> }
    export interface PrefsRepo { getUi(): UiPrefs; setUi(patch: Partial<UiPrefs>): UiPrefs; getAlerts(userId: string): Promise<AlertPrefs>;
      setAlerts(userId: string, patch: Partial<Omit<AlertPrefs, 'userId'>>): Promise<AlertPrefs> }
    export interface DemoRepo { ensureSeeded(): Promise<boolean>; reset(): Promise<void>; simulateActivity(targetUserId: string): Promise<number>;
      storageEstimate(): Promise<{ usage: number; quota: number } | null>; requestPersist(): Promise<boolean> }
    export interface DataLayer { session: SessionRepo; users: UsersRepo; posts: PostsRepo; comments: CommentsRepo; likes: LikesRepo; friends: FriendsRepo;
      notifications: NotificationsRepo; media: MediaRepo; drafts: DraftsRepo; prefs: PrefsRepo; demo: DemoRepo }
    export function createDexieDataLayer(opts?: { db?: PromptPitDB; now?: () => Date; rng?: () => number }): DataLayer
    export function DataProvider(p: { layer?: DataLayer; children: React.ReactNode }): JSX.Element
    export function useData(): DataLayer
    ```
    - Dexie `PromptPitDB`, database `promptpit-mock`, version 1. Tables and indexes:

      | Table | Indexes |
      |---|---|
      | `users` | `id, &handle` |
      | `posts` | `id, authorId, createdAt, type, [authorId+createdAt]` |
      | `comments` | `id, postId, authorId, [postId+createdAt]` |
      | `likes` | `[postId+userId], postId, userId` |
      | `friendRequests` | `id, fromId, toId, status, [fromId+toId]` |
      | `friendships` | `[userA+userB], userA, userB` |
      | `notifications` | `id, recipientId, [recipientId+updatedAt], groupKey` |
      | `media` | `id` |
      | `drafts` | `userId` |
      | `alertPrefs` | `userId` |
      | `meta` | `key` |

      Notification rows add an optional `groupKey`.
    - The method bodies are filled in by M2.4–M2.7.
  - **Tests** (architecture):
    - No file in `src/` outside `src/data/` contains `from 'dexie'`, `from 'dexie-react-hooks'` or `indexedDB`.
    - No `.tsx` outside `src/design/` and `src/app/dev/` matches `/#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b/`.
    - No file imports `react-router-dom`.
  - **Superseded parts (2026-12-04):** the Dexie schema (`src/data/dexie/`), `MediaRepo`, the localStorage `SessionRepo` and the Dexie-only architecture rule. **M2.10** replaces the interfaces with the revised §8.3 set below, switches the provider to the HTTP layer and deletes `src/data/dexie/`. The provider pattern, `useData()` and the architecture test carry over.
- [x] **M2.3 Local Postgres, query layer, migration tooling, test-database harness** (§4, §8.1, §8.6, §8.7)
  - **Files:** `docker-compose.yml`, `drizzle.config.ts`, `api/_lib/env.ts`, `api/_db/{client,schema,migrate}.ts`, `drizzle/0000_*.sql` (+ `meta/`), `api/_test/{db,global-db}.ts`, `scripts/{db-check,db-migrate}.mjs`, `package.json` scripts, `vitest.config.ts` (server project `globalSetup`), `.env.example`, the CLAUDE.md commands table. Tests: `api/_lib/env.test.ts`, `api/_db/migrate.test.ts`, `api/_test/db.test.ts`, `scripts/db-check.test.ts` (add `scripts/**/*.test.ts` to the server project's `include`). Deps: `drizzle-orm`, `pg`; dev `drizzle-kit`, `@types/pg`.
  - **First:** the docs-researcher confirms (1) the Postgres major Neon uses for new projects (the container uses the same, e.g. `postgres:17-alpine`); (2) the drizzle-orm/drizzle-kit versions Better Auth 1.7's Drizzle adapter supports (expected 0.45 / 0.31); (3) whether `pg` with a pooled Neon URL suits Vercel functions (Fluid compute, `attachDatabasePool` from `@vercel/functions`), or whether non-local URLs should use `@neondatabase/serverless` `Pool` via `drizzle-orm/neon-serverless`. Record the answers in Notes.
  - **Produces:**
    ```ts
    // api/_lib/env.ts
    export const LOCAL_DB_URL = 'postgres://promptpit:promptpit@127.0.0.1:5432/promptpit'
    export function isLocalDbUrl(url: string): boolean      // host localhost, 127.0.0.1 or ::1
    export class ConfigError extends Error {}               // names the variable, never its value
    export interface ServerEnv {
      databaseUrl: string; authSecret: string; authUrl: string | undefined; inviteCode: string | undefined
      adminEmails: string[]; githubToken: string | undefined; onVercel: boolean; devTools: boolean }
    export function serverEnv(source?: Record<string, string | undefined>): ServerEnv   // default process.env (memoized only then)
    // On Vercel (VERCEL=1): DATABASE_URL and BETTER_AUTH_SECRET (≥ 32 chars) are required.
    // Off Vercel: DATABASE_URL defaults to LOCAL_DB_URL; a non-local URL throws unless PP_ALLOW_REMOTE_DB=1;
    //   BETTER_AUTH_SECRET defaults to a fixed dev-only constant and INVITE_CODE to 'local-invite', both only with a local URL.
    // adminEmails: ADMIN_EMAILS split on ',', trimmed, lowercased, empties dropped. devTools = !onVercel && isLocalDbUrl(databaseUrl).
    // api/_db/client.ts
    export type Db = NodePgDatabase<typeof schema>          // or the neon-serverless equivalent, per the research
    export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
    export type DbOrTx = Db | Tx
    export function getDb(): Db                              // one pool per process, from serverEnv().databaseUrl
    export function createDb(url: string, opts?: { max?: number }): { db: Db; close(): Promise<void> }
    // api/_db/migrate.ts
    export function migrateDb(url: string): Promise<void>    // applies drizzle/ in order; idempotent
    // api/_test/db.ts
    export function createTestDb(): Promise<{ db: Db; url: string; drop(): Promise<void> }>
    // CREATE DATABASE pp_test_<pid>_<n> TEMPLATE pp_test_template; refuses unless the admin URL is local
    // api/_test/global-db.ts (server-project globalSetup): checks the container, recreates and migrates pp_test_template; teardown drops pp_test_% databases
    ```
    - `api/_db/schema.ts` starts with one table, `app_meta (key text primary key, value text not null)`, which M2.5 uses for the seed version.
    - `docker-compose.yml`: service `db`, the researched image, `127.0.0.1:5432:5432`, user/password/database `promptpit`, `mem_limit: 512m`, `command: postgres -c shared_buffers=64MB -c max_connections=40`, named volume `pgdata`, `pg_isready` healthcheck.
    - npm scripts: `db:up` (`docker compose up -d db`), `db:down` (`docker compose stop db`), `db:check`, `db:generate` (`drizzle-kit generate`), `db:migrate` (local by default; `--remote` loads `.env.production.local` with `process.loadEnvFile`, uses `DATABASE_URL_UNPOOLED` and prints only the host; it is run only by the owner). `check` becomes `npm run db:check && npm run typecheck && npm run lint && npm run test`.
    - Scripts are `.mjs` and import the `.ts` modules through Node's built-in type stripping (Node ≥ 22.18; erasable syntax only in `api/_db/` and `api/_lib/env.ts`).
    - **TypeScript 7 proof:** `npm run db:generate` must produce `drizzle/0000_*.sql` for `app_meta`. If drizzle-kit fails on TS 7, use the fallback: hand-written `drizzle/NNNN_name.sql` files applied by `migrateDb` with its own `_migrations` table, Drizzle table definitions kept only for typed queries, and a test that compares `information_schema.columns` with the Drizzle schema. Record which path in Notes; later tasks follow it.
  - **Tests:**
    - `isLocalDbUrl`: `localhost`, `127.0.0.1` and `[::1]` URLs → true; `postgres://u:p@ep-x.neon.tech/db` → false.
    - `serverEnv({})` → `databaseUrl === LOCAL_DB_URL`, `inviteCode === 'local-invite'`, `devTools === true`.
    - `serverEnv({ DATABASE_URL: 'postgres://u:secretpw@ep-x.neon.tech/db' })` throws a message that names `PP_ALLOW_REMOTE_DB` and doesn't contain `secretpw`.
    - `serverEnv({ VERCEL: '1', DATABASE_URL: '…neon…' })` without `BETTER_AUTH_SECRET` throws "BETTER_AUTH_SECRET is not set"; with it, `devTools === false`.
    - `ADMIN_EMAILS=' Owner@X.io, ,b@y.io'` → `['owner@x.io', 'b@y.io']`.
    - Two `createTestDb()` calls → two different databases, each with `app_meta`; `drop()` removes one.
    - `createTestDb()` with the admin URL pointing at a non-local host rejects without connecting.
    - `migrateDb` twice on the same database → no error, same number of applied migrations.
    - `db-check.mjs` against a closed port (`PP_DB_CHECK_PORT`) exits 1 with stderr containing `start Docker: docker compose up -d db`, and exits 0 against the running container.
    - Recorded in the report: `npm run db:generate` after the commit produces no new migration.

- [x] **M2.4 Shared domain module and pure rules** (§8.3, §8.4, §6.4.1, §6.8, §6.9, §6.10, §6.12)
  - Moves the M2.1 output to `shared/` so the server can use it, **removes the upload media types** (this task owns all schema changes), and adds the pure rules planned as the old M2.3.
  - **Files:** `shared/domain/{types,schemas,limits,ids,errors,lang}.ts` (moved from `src/data/`, with `src/data/{types,schemas,limits,ids,errors}.ts` reduced to re-exports so `@/data` imports keep working; `ui-prefs.ts` imports `Lang` from `@shared/domain/lang.ts`), `shared/domain/schemas.test.ts` (moved), `shared/rules/{notifications,friends,permissions,feed,handles,avatar}.ts` with a `.test.ts` each, `src/architecture.test.ts` (one new rule).
  - **Removed:** `MediaRef`, the `image` post body, the `upload` video branch, `outputImages`, `User.avatar`, `ProfilePatch.avatar`, `PostPatch.removeMediaIds`, `Draft.mediaIds`, `ACCEPTED`, `LIMITS.images/outputImages/imageBytes/videoBytes/imageMaxEdge/avatarSize`, the `invalid_media_src` and `invalid_mime` messages and their tests. Post body objects are strict, so unknown keys (e.g. `outputImages`) are rejected.
  - **Produces:**
    ```ts
    // shared/domain/types.ts: §8.4 as amended, plus (changed or new):
    export interface FeedQuery { tab: FeedTab; filter: FeedFilter; limit: number; before?: string }   // before = opaque cursor
    export interface FeedPage { items: Post[]; hasMore: boolean; nextCursor: string | null }
    export interface PostPatch { caption?: string; prompt?: string; model?: string; output?: string; url?: string }
    export type ProfilePatch = Partial<Pick<User, 'handle' | 'displayName' | 'bio' | 'githubUsername' | 'website' | 'locale'>>
    export interface Draft { type: PostType; caption: string; fields: Record<string, string>; savedAt: string }
    // shared/domain/limits.ts
    export const LIMITS = { caption: 5000, prompt: 20000, output: 20000, model: 60, comment: 2000, bio: 160,
      displayName: 60, handleMin: 3, handleMax: 30, passwordMin: 8, feedPageMax: 50 } as const
    export const RESERVED_HANDLES = ['me', 'admin', 'api', 'settings', 'welcome', 'onboarding'] as const
    export const charCount: (s: string) => number            // unchanged
    // shared/domain/schemas.ts (additions)
    export const handleSchema: z.ZodType<string>    // trimmed, lowercased, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, 3–30, not reserved
    export const postPatchSchema: z.ZodType<PostPatch>
    export const feedQuerySchema: z.ZodType<FeedQuery>   // limit 1–50, default 10
    // profilePatchSchema gains handle: handleSchema
    // shared/domain/errors.ts
    export type DataErrorCode = 'not_found' | 'forbidden' | 'invalid' | 'conflict' | 'quota'
      | 'unauthenticated' | 'rate_limited' | 'offline' | 'server'
    export type DataErrorReason = 'bad_credentials' | 'bad_invite' | 'email_taken' | 'weak_password' | 'handle_taken' | 'bad_origin' | 'timeout'
    export class DataError extends Error { code: DataErrorCode; reason?: DataErrorReason
      constructor(code: DataErrorCode, message?: string, reason?: DataErrorReason) }
    // shared/rules (signatures from the old M2.3, unchanged)
    export function groupKeyFor(type: NotificationType, postId?: string): string | undefined   // 'like:<postId>' | 'comment:<postId>' | undefined
    export function addActor(n: Notification, actorId: string, now: string): Notification       // dedupe, actor first, updatedAt = now
    export function removeActor(n: Notification, actorId: string): Notification | null          // null when no actors remain
    export function pairOf(a: string, b: string): { userA: string; userB: string }              // sorted
    export function deriveFriendState(viewerId: string, otherId: string, ctx: { friendship?: Friendship; requests: FriendRequest[] }): FriendState
    export function canEditPost(actor: Pick<User, 'id' | 'role'>, post: Post): boolean      // author only
    export function canDeletePost(actor: Pick<User, 'id' | 'role'>, post: Post): boolean    // author or admin
    export function canEditComment(actor: Pick<User, 'id' | 'role'>, c: Comment): boolean   // author only
    export function canDeleteComment(actor: Pick<User, 'id' | 'role'>, c: Comment): boolean // author or admin
    export function hasRepo(post: Post): boolean
    export function matchesFilter(post: Post, filter: FeedFilter): boolean
    // shared/rules (new)
    export function handleFromName(name: string, email: string): string
    // slug of the name (ASCII-folded, lowercased, runs of other characters → '-', trimmed of '-', cut to 30);
    // if shorter than 3 or reserved, the slug of the email's local part; if that fails too, 'member'
    export function nextHandleCandidate(base: string, attempt: number): string   // 1 → base; n → `${base}-${n}`, base cut so the result is ≤ 30
    export function avatarSrc(user: Pick<User, 'githubUsername'>): string | undefined   // https://github.com/<u>.png?size=192; undefined when unset or ''
    export function encodeCursor(p: Pick<Post, 'createdAt' | 'id'>): string
    export function decodeCursor(c: string): { createdAt: string; id: string } | null   // null for anything malformed
    ```
  - **Tests:**
    - Rules (from the old M2.3):
      - `addActor`: on actors `['a','b']`, adding `'b'` gives `['b','a']` with `updatedAt` changed; adding `'c'` gives `['c','a','b']`.
      - `removeActor` on the last actor → `null`; on a non-member → actors unchanged.
      - `deriveFriendState`: same id → `self`; a friendship → `friends`; a pending request from the viewer → `outgoing`; a pending request from the other → `incoming` with `requestId`; only declined/cancelled requests → `none`.
      - An admin can delete but not edit another member's post. A member can't delete another member's comment.
      - A prompt post with a repo matches `prompts` and `projects`. A link post with a repo matches `projects` only. A text post matches `all` only.
    - Schemas: an `{ type: 'image', images: [...] }` input, a video with `source: 'upload'` and a prompt with `outputImages` are each rejected. All remaining M2.1 tests still pass.
    - `handleSchema`: `'Maya'` → `'maya'`; `'ab'`, a 31-character handle, `'-maya'`, `'maya-'`, `'ma--ya'`, `'me'` and `'maya_r'` are rejected; `'maya-rosen-2'` passes.
    - `handleFromName('Maya Rosen', 'm@x.io') === 'maya-rosen'`; `('יעל כהן', 'yael.k@x.com') === 'yael-k'`; `('José Núñez', 'j@x.io') === 'jose-nunez'`; `('Al', 'al@x.io') === 'member'`; `('Admin', 'admin@x.io') === 'member'`.
    - `nextHandleCandidate('a'.repeat(30), 2)` has length 30 and ends with `-2`; `nextHandleCandidate('maya', 1) === 'maya'`.
    - `avatarSrc({ githubUsername: 'octocat' }) === 'https://github.com/octocat.png?size=192'`; `''` and `undefined` → `undefined`.
    - Cursor round-trip; `decodeCursor('garbage') === null`.
    - Architecture: no file in `shared/` imports from `src/`, `api/`, `react` or `node:`.

- [x] **M2.5 Database schema, migrations, seed and unseed** (§8.4, §6.2 welcome package)
  - **Files:** `api/_db/schema.ts` (all tables), `api/_db/mappers.ts`, `drizzle/0001_*.sql`, `api/_db/seed/{users,posts,social,repos,welcome,index}.ts`, `api/_db/unseed.ts`, `scripts/{db-seed,db-unseed,db-reset}.mjs` (+ npm scripts), `api/_test/factories.ts`. Tests: `api/_db/schema.test.ts`, `api/_db/seed.test.ts`, `api/_db/welcome.test.ts`.
  - **First:** the docs-researcher lists the exact Better Auth 1.7 tables and columns for the Drizzle adapter on Postgres with the `admin()` plugin and database rate-limit storage (`user` with `role`, `banned`, `ban_reason`, `ban_expires`; `session` with `impersonated_by`; `account`; `verification`; `rate_limit`). M2.7 re-checks them with the Better Auth CLI and adds a migration only if they differ.
  - **Tables** (binding names; ids are text ULIDs, seed ids are fixed strings; timestamps `timestamptz`; every content table has `is_seed boolean not null default false`):

    | Table | Columns and constraints |
    |---|---|
    | `user`, `session`, `account`, `verification`, `rate_limit` | Better Auth's own (above) |
    | `profiles` | `user_id` PK → `user.id` on delete cascade; `handle` unique (stored lowercase); `bio`, `github_username`, `website`, `locale`; `onboarded_at`; `is_seed` |
    | `posts` | `id` PK; `author_id` → `user` cascade; `type` (`text`/`video`/`link`/`prompt`); `caption`; `body` jsonb (type-specific fields); `has_repo` bool; `like_count`, `comment_count` int ≥ 0; `created_at`, `edited_at`; `is_seed`. Indexes `(created_at desc, id desc)`, `(author_id, created_at desc)`, `(type)` |
    | `comments` | `id` PK; `post_id` → `posts` cascade; `author_id` → `user` cascade; `body`; `created_at`, `edited_at`; `is_seed`. Index `(post_id, created_at)` |
    | `likes` | PK `(post_id, user_id)`, both cascade; `created_at`; `is_seed`. Index `(user_id)` |
    | `friend_requests` | `id` PK; `from_id`, `to_id` → `user` cascade; `status`; `created_at`, `responded_at`; `is_seed`. Unique `(from_id, to_id) where status = 'pending'`; index `(to_id, status)` |
    | `friendships` | PK `(user_a, user_b)`, both cascade, `check (user_a < user_b)`; `since`; `is_seed` |
    | `notifications` | `id` PK; `recipient_id` → `user` cascade; `type`; `actor_ids text[]`; `post_id` → `posts` cascade; `request_id` → `friend_requests` cascade; `group_key`; `created_at`, `updated_at`, `read_at`; `is_seed`. Index `(recipient_id, updated_at desc)`; unique `(recipient_id, group_key) where read_at is null and group_key is not null` |
    | `alert_prefs` | `user_id` PK → `user` cascade; five booleans default true |
    | `app_meta` | from M2.3 (`seed_version`) |
  - **Produces:**
    ```ts
    // api/_db/mappers.ts
    export function toUser(u: UserRow, p: ProfileRow): User          // role: user.role 'admin' → 'admin', else 'member'; never the email
    export function toPost(r: PostRow): Post
    export function toComment(r: CommentRow): Comment
    export function toFriendRequest(r: FriendRequestRow): FriendRequest
    export function toNotification(r: NotificationRow): Notification
    export function postRow(authorId: string, input: NewPostInput, now: Date, id?: string): PostInsert   // body = type-specific fields; has_repo
    // api/_db/seed
    export const SEED_VERSION = 2
    export const SEED_REPOS: Array<{ owner: string; name: string; expect: 'pages' | 'homepage' | 'none' | 'frame-blocked'; note: string }>
    export function seed(db: Db, now: Date): Promise<{ inserted: number }>   // idempotent: fixed ids, ON CONFLICT DO NOTHING; writes app_meta.seed_version
    export function unseed(db: Db): Promise<{ deleted: number }>             // deletes is_seed rows and seed users; real rows stay (cascades remove real rows that point at seed content)
    export const WELCOME_PACKAGE: { friends: readonly string[]; requestFrom: string }   // 4 friends (2 English, 2 Hebrew names) + 1 request; not u-dana
    export function applyWelcomePackage(db: DbOrTx, userId: string, now: Date): Promise<{ friends: number; requests: number }>
    // skips seed people that don't exist; idempotent; all rows is_seed; the request also gets its friend_request notification
    // api/_test/factories.ts
    export function makeUser(db: Db, o?: Partial<User> & { email?: string; isSeed?: boolean; onboarded?: boolean }): Promise<User>
    export function makePost(db: Db, authorId: string, input?: Partial<NewPostInput>): Promise<Post>
    export function befriend(db: Db, a: string, b: string): Promise<void>
    ```
    - npm scripts: `db:seed` and `db:unseed` (local by default; `--remote` uses `DATABASE_URL_UNPOOLED` and prints only the host), `db:reset` (local only, always refuses a non-local URL: creates the database if missing, drops schema `public`, migrates, seeds; takes an optional database name for e2e).
  - **Seed world** (deterministic, timestamps spread over the 21 days before `now`):
    - **People:** 16 with stable ids (`u-maya`, …), lowercase unique handles and mixed English/Hebrew names, including `u-dana` (Dana Levi, member), the local demo student. User rows with emails `<handle>@seed.promptpit.invalid`, profiles `onboarded_at` set, **no `account` rows** (no passwords), **no `github_username`** (initials avatars), no admin.
    - **Posts:** about 36 across text, video (YouTube and Vimeo links to stable public videos), link and prompt, in both languages. They include a Hebrew-caption-over-English-prompt post, a post with a 300-character unbroken URL and a 6,000-character prompt (Review focus 2), and prompt and link posts with `RepoRef.snapshot`. No image posts.
    - **Social graph:** friendships among seeded people; Dana has 5 friends, 2 incoming pending requests, 1 outgoing request and 4 unread alerts; about 60 likes and 50 comments, with `like_count` and `comment_count` matching the rows.
    - **Seed repos:** real, stable public repos, each checked with an unauthenticated `GET https://api.github.com/repos/{o}/{r}` (at most 10 calls total; check framing headers for the frame-blocked one). At least 2 `pages`, 1 `homepage`, 1 `none`, 1 `frame-blocked`.
  - **Tests:**
    - `seed` on an empty test database → 16 users and `SEED_POSTS.length` posts; a second run → `inserted: 0` and the same counts.
    - Every seed post maps through `toPost` and passes `newPostInputSchema`; none has type `image`.
    - Every seed post's `like_count`/`comment_count` equals its rows.
    - Every seeded row has `is_seed = true`; no seed user has an `account` row or a `github_username`.
    - `unseed` after a real user (`makeUser`) wrote their own post, liked a seed post and got a notification about a seed post → the seed rows, that like and that notification are gone; the real user and their own post remain.
    - `applyWelcomePackage` on a new user → 4 friendships, 1 pending incoming request and 1 `friend_request` notification, all `is_seed`; a second call adds nothing; on an unseeded database → `{ friends: 0, requests: 0 }`.
    - Constraints: a friendship with `user_a > user_b` fails; a second pending request with the same `(from_id, to_id)` fails; two unread notifications with the same `(recipient_id, group_key)` fail.
    - `db-reset.mjs` with a non-local `DATABASE_URL` exits 1 without connecting.
    - `SEED_REPOS` has at least 2 `pages`, 1 `homepage`, 1 `none` and 1 `frame-blocked`.

- [x] **M2.6 Server route plumbing and the dev bridge** (§8.5, §8.7; moved here from M6.1 because the data and auth routes need them first)
  - **Files:** `shared/http.ts`, `api/_lib/http.ts`, `api/_data/router.ts`, `api/_data/routes/index.ts`, `api/data/index.ts`, `vercel.json`, `vite/api-dev-plugin.ts` (registered in `vite.config.ts`). Tests: `shared/http.test.ts`, `api/_lib/http.test.ts`, `api/_data/router.test.ts`, `vite/api-dev-plugin.test.ts`.
  - **First (done 2026-12-07, see Notes):** the docs-researcher found catch-all filenames undocumented outside Next.js, so the fallback is used: `api/data/index.ts` plus `vercel.json` rewrite `/api/data/:path*` → `/api/data?__path=:path*`. The router reads the route path from the pathname when it starts with `/api/data/`, else from `__path`.
  - **Produces:**
    ```ts
    // shared/http.ts
    export type ApiErrorCode = 'rate_limited' | 'not_found' | 'upstream_error' | 'blocked_url' | 'invalid_input'
      | 'unauthenticated' | 'forbidden' | 'conflict' | 'bad_origin' | 'server_error'
    export const apiErrorSchema   // { error: { code: ApiErrorCode; message: string; reason?: DataErrorReason } }
    export function dataErrorToHttp(code: DataErrorCode): { status: number; code: ApiErrorCode }
    // not_found 404 not_found; forbidden 403 forbidden; invalid 400 invalid_input; conflict 409 conflict;
    // unauthenticated 401 unauthenticated; rate_limited 429 rate_limited; anything else 500 server_error
    export function httpToDataError(status: number, body: unknown): DataError   // the inverse, keeping reason; used by src/data
    // api/_lib/http.ts
    export function json<T>(data: T, opts?: { status?: number; maxAge?: number; sMaxAge?: number; swr?: number; noStore?: boolean }): Response
    // maxAge → `private, max-age=N` (session-gated proxy routes); sMaxAge/swr → `public, s-maxage=N, stale-while-revalidate=M`; noStore → `no-store`
    export function apiError(code: ApiErrorCode, message: string, status: number, reason?: DataErrorReason): Response
    export class InvalidInputError extends Error {}
    export function parseQuery<T>(request: Request, schema: z.ZodType<T>): T
    export function parseBody<T>(request: Request, schema: z.ZodType<T>, maxBytes?: number): Promise<T>   // default 200_000; non-JSON, too large or invalid → InvalidInputError
    export function handle(fn: (request: Request) => Promise<Response>): (request: Request) => Promise<Response>
    // InvalidInputError → 400 invalid_input; DataError → dataErrorToHttp (+ reason); anything else → 500 server_error
    // "Something went wrong", logging only the error's name (messages can hold SQL or values)
    export function sameOrigin(request: Request, allowed: readonly string[]): boolean   // Origin header equals the request's own origin or one in `allowed`
    // api/_data/router.ts
    export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    export interface RouteCtx { request: Request; url: URL; params: Record<string, string> }
    export interface Route { method: Method; path: string; handler(ctx: RouteCtx): Promise<Response> }   // path relative to /api/data, e.g. '/posts/:id/comments'
    export function createRouter(routes: Route[], opts?: { allowedOrigins?: () => string[] }): (request: Request) => Promise<Response>
    // wraps handle(); a non-GET without a same origin → 403 bad_origin before the handler runs; unknown path → 404 not_found;
    // known path with another method → 405 with Allow; Cache-Control: no-store unless the handler set one
    // api/_data/routes/index.ts
    export const dataRoutes: Route[]          // empty here; M2.7–M2.9 and M2.12 append their routes
    // api/data/index.ts (+ vercel.json rewrite; `resolveRoutePath(url)` in router.ts handles both URL shapes)
    export const GET, POST, PUT, PATCH, DELETE // each = createRouter(dataRoutes, { allowedOrigins: () => [serverEnv().authUrl ?? ''] })
    // vite/api-dev-plugin.ts
    export function apiDevPlugin(): import('vite').Plugin
    // /api/<path> → api/<path>.ts if it exists, else the nearest ancestor api/<dir>/index.ts (original URL kept); calls the export named after the method (405 if missing);
    // passes the body through; never serves api/_*/** or api/_test/**; loads server env with loadEnv(mode, root, '') into process.env for keys not already set
    ```
  - **Tests:**
    - `json(x, { sMaxAge: 600, swr: 86400 })` sets `Cache-Control: public, s-maxage=600, stale-while-revalidate=86400`; `{ maxAge: 600 }` sets `private, max-age=600`; `{ noStore: true }` sets `no-store`.
    - The `apiError` body is `{ error: { code, message } }`, plus `reason` when given.
    - `handle` maps `new DataError('forbidden', 'x', 'bad_origin')` to 403 with that reason; an `Error('select * from "user"')` to 500 whose body doesn't contain `select`.
    - `parseBody`: non-JSON → 400; a 300 KB body → 400; a schema mismatch → 400.
    - `dataErrorToHttp` and `httpToDataError` round-trip every code.
    - Router: `/posts/:id` matches `/posts/abc` with `params.id === 'abc'`; `/posts/abc/x` → 404; DELETE on a GET-only path → 405 with `Allow: GET`; a POST without `Origin` → 403 `bad_origin` and the handler isn't called; `Origin: https://evil.test` → 403; a same-origin POST reaches the handler; a GET without `Origin` works.
    - Dev plugin (temp `api/` folder): a POST JSON body reaches a test handler and its status, headers and body come back; `/api/data/a/b` resolves `api/data/index.ts`; DELETE on a file without a `DELETE` export → 405; `/api/_lib/http` → 404; a variable from a temp env file is in `process.env` for the handler.

- [x] **M2.7 Auth on the server: Better Auth, invite code, admin, welcome package, sessions** (§6.2, §6.12, §8.5, §8.6, §10.4; Review focus 7, 9)
  - **Files:** `api/_auth/{auth,session,invite,admin-emails}.ts`, `api/auth/[...all].ts`, `api/_data/repos/profile.ts`, `api/_data/routes/{me,admin}.ts`, `shared/data-api.ts` (first part), `api/_test/request.ts`, a migration only if the Better Auth CLI schema differs from M2.5's. Tests: `api/_auth/*.test.ts`, `api/_data/routes/{me,admin}.test.ts`. Dep: `better-auth`.
  - **First:** the docs-researcher confirms for Better Auth 1.7: the Web `Request → Response` handler outside a framework; the Drizzle adapter (pg); a `hooks.before` on `/sign-up/email` that reads a custom body field; `databaseHooks.user.create.before/after` and `session.create.before`; the `admin()` plugin's `setUserPassword` and `revokeUserSessions`; `rateLimit` with `storage: 'database'` and custom rules; `advanced.database.generateId`; client IP headers on Vercel; cookie attributes; `/change-password` with `revokeOtherSessions`.
  - **Produces:**
    ```ts
    // api/_auth/auth.ts
    export type Auth = ReturnType<typeof betterAuth>   // the configured instance type
    export function createAuth(opts: { db: Db; env: ServerEnv }): Auth
    export function getAuth(): Auth                     // memoized createAuth({ db: getDb(), env: serverEnv() })
    // emailAndPassword { enabled, minPasswordLength: 8, autoSignIn: true, requireEmailVerification: false }; plugins [admin()];
    // generateId → newId(); baseURL = env.authUrl; trustedOrigins [env.authUrl]; secret = env.authSecret;
    // rateLimit { enabled: true, storage: 'database', customRules: { '/sign-in/email': { window: 60, max: 5 }, '/sign-up/email': { window: 3600, max: 5 } } };
    // hooks.before on '/sign-up/email': inviteCodeMatches(body.inviteCode, env.inviteCode), else 403 with reason 'bad_invite' before any row is written;
    // databaseHooks.user.create.before: role = isAdminEmail(email) ? 'admin' : 'user';
    // databaseHooks.user.create.after: one transaction inserts profiles (handle from handleFromName, retried with nextHandleCandidate on a unique violation, up to 20 attempts),
    //   alert_prefs (all true) and applyWelcomePackage;
    // databaseHooks.session.create.before: re-sync role with ADMIN_EMAILS (promotes and demotes)
    // api/auth/[...all].ts
    export const GET, POST          // (request) => getAuth().handler(request)
    // api/_auth/invite.ts
    export function inviteCodeMatches(given: unknown, expected: string | undefined): boolean   // trim + lowercase both; constant-time compare; unset or empty expected → false
    // api/_auth/admin-emails.ts
    export function isAdminEmail(email: string, adminEmails: readonly string[]): boolean        // trimmed, case-insensitive
    // api/_auth/session.ts
    export interface SessionUser { userId: string; email: string; role: 'member' | 'admin' }
    export function getSessionUser(request: Request, auth?: Auth): Promise<SessionUser | null>
    export function requireSession(request: Request, auth?: Auth): Promise<SessionUser>     // DataError('unauthenticated')
    export function requireAdmin(request: Request, auth?: Auth): Promise<SessionUser>       // DataError('forbidden') for members
    export function withSession(fn: (request: Request, me: SessionUser) => Promise<Response>): (request: Request) => Promise<Response>   // for the M6/M7 proxy routes
    // api/_data/repos/profile.ts
    export function updateProfile(db: DbOrTx, userId: string, patch: ProfilePatch): Promise<User>   // validates; handle taken → DataError('conflict', …, 'handle_taken')
    // shared/data-api.ts
    export interface SessionInfo { user: User; email: string; onboarded: boolean }
    export interface AccountSummary { userId: string; displayName: string; handle: string; email: string; createdAt: string }
    export const DATA_ROUTES   // path builders for every data route; this task adds me, onboarding, adminAccounts, adminPassword
    ```
    - Client-facing auth endpoints (Better Auth): `POST /api/auth/sign-up/email` `{ name, email, password, inviteCode }`, `POST /api/auth/sign-in/email`, `POST /api/auth/sign-out`, `POST /api/auth/change-password` `{ currentPassword, newPassword, revokeOtherSessions: true }`. If Better Auth rejects the extra `inviteCode` body field, send it as the `x-pp-invite` header instead and record that in Notes.
    - Data routes added here:

      | Method | Path (under `/api/data`) | Body | Returns |
      |---|---|---|---|
      | GET | `/me` | | `SessionInfo` |
      | POST | `/me/onboarding` | `ProfilePatch` with `handle` required | `SessionInfo` (`onboarded: true`) |
      | GET | `/admin/accounts` | | `AccountSummary[]` (accounts with a password only, newest first) |
      | POST | `/admin/accounts/:userId/password` | `{ newPassword }` | 204; also revokes that user's sessions |
  - **Tests** (test database + `createAuth` with `inviteCode: 'Cohort-7'`, `adminEmails: ['owner@x.io']`, `authUrl: 'http://localhost:5173'`):
    - Sign-up `{ name: 'Maya Rosen', email: 'maya@x.io', password: 'longenough', inviteCode: ' cohort-7 ' }` → 200; the cookie is `HttpOnly` and `SameSite=Lax` (and `Secure` when `authUrl` is https); profile handle `maya-rosen`, `onboarded: false`; alert prefs all true; the `account.password` value isn't `longenough` and doesn't contain it.
    - **`inviteCode` `'wrong'`, `''` or missing → 403 `bad_invite` and the `user` table is unchanged; with `env.inviteCode` unset every sign-up gets 403. After rotating to `'cohort-8'`, `'cohort-7'` is rejected** (Review focus 7).
    - **The same email signed up twice at once (`Promise.all`) → exactly one user row; the other gets `email_taken`** (Review focus 7).
    - **Two sign-ups named "Maya Rosen" at once → handles `maya-rosen` and `maya-rosen-2`** (Review focus 7).
    - A 7-character password → 400 `weak_password`.
    - Welcome package: after `seed()`, a new account has 4 friends and 1 incoming request; on an unseeded database sign-up still succeeds.
    - `Owner@X.io` signs up → role admin. Recreate auth without that email → the next sign-in gives role `member` on `/me`.
    - `/me`: no cookie → 401; after sign-up → `SessionInfo` with no password fields; a session whose `expires_at` is in the past → 401.
    - `/me/onboarding`: handle `'Maya-R'` is stored as `maya-r` and `onboarded` becomes true; a taken handle → 409 `handle_taken`; `'me'` → 400.
    - **Admin reset: a member calling it → 403** (Review focus 9). The admin resets Maya's password → Maya's existing session gets 401, the old password fails, the new one works. A seed user id → 404. A 7-character password → 400.
    - `/admin/accounts` lists accounts with passwords only (no seed people), with emails; a member → 403.
    - The 6th sign-in attempt for one IP within 60 s → 429.
    - A failed sign-in writes nothing containing the password to `console.*`.
    - `withSession`: no cookie → a 401 `unauthenticated` response; with a cookie the handler receives the `SessionUser`.

- [x] **M2.8 Posts, comments and likes: server repositories and routes** (§6.3, §6.4, §6.7, §6.10, §6.12; Review focus 5, 6, 9)
  - **Files:** `api/_data/repos/{posts,comments,likes,events}.ts`, `api/_data/routes/{posts,comments,likes}.ts`, `shared/data-api.ts` (these rows). Tests: one `.test.ts` per route file, run through the router with real session cookies from `api/_test/request.ts`.
  - **Routes** (binding for M2.10):

    | Method | Path (under `/api/data`) | Input | Returns |
    |---|---|---|---|
    | GET | `/feed` | query `tab, filter, limit, before` | `FeedPageWire` |
    | GET | `/users/:id/posts` | query `limit, before` | `FeedPageWire` |
    | GET | `/posts/:id` | | `PostWire` |
    | POST | `/posts` | `NewPostInput` | `Post` (201) |
    | PATCH | `/posts/:id` | `PostPatch` | `Post` |
    | DELETE | `/posts/:id` | | 204 |
    | PUT | `/posts/:id/repo` | `RepoRef` | 204 |
    | GET | `/models` | | `string[]` |
    | GET | `/posts/:id/comments` | query `latest?` | `Comment[]` (oldest first) |
    | POST | `/posts/:id/comments` | `{ body }` | `Comment` (201) |
    | PATCH | `/comments/:id` | `{ body }` | `Comment` |
    | DELETE | `/comments/:id` | | 204 |
    | GET | `/posts/:id/like` | | `{ liked: boolean }` |
    | PUT | `/posts/:id/like` | | `{ liked: true; likeCount: number }` |
    | DELETE | `/posts/:id/like` | | `{ liked: false; likeCount: number }` |
    | GET | `/posts/:id/likers` | | `User[]` (newest first) |
  - **Produces:**
    ```ts
    // shared/data-api.ts
    export interface FeedPageWire extends FeedPage { likedIds: string[]; latestComments: Record<string, Comment[]>; latestLiker: Record<string, User> }   // 2 latest per post, oldest first; newest liker per post
    export type PostWire = Post & { latestLiker: Record<string, User> }
    // api/_data/repos/*.ts (each takes the acting user from the route's requireSession, never from input)
    export function createPostsServer(db: Db, opts?: { now?: () => Date }): {
      feed(me: SessionUser, q: FeedQuery): Promise<FeedPageWire>
      byAuthor(me: SessionUser, authorId: string, q: { limit: number; before?: string }): Promise<FeedPageWire>
      get(id: string): Promise<PostWire | undefined>
      create(me: SessionUser, input: NewPostInput): Promise<Post>
      update(me: SessionUser, id: string, patch: PostPatch): Promise<Post>
      remove(me: SessionUser, id: string): Promise<void>
      refreshRepo(me: SessionUser, id: string, repo: RepoRef): Promise<void>
      usedModels(): Promise<string[]> }
    export function createCommentsServer(db: Db, opts?: { now?: () => Date }): {
      list(postId: string, latest?: number): Promise<Comment[]>; add(me: SessionUser, postId: string, body: string): Promise<Comment>
      edit(me: SessionUser, id: string, body: string): Promise<Comment>; remove(me: SessionUser, id: string): Promise<void> }
    export function createLikesServer(db: Db, opts?: { now?: () => Date }): {
      like(me: SessionUser, postId: string): Promise<number>; unlike(me: SessionUser, postId: string): Promise<number>
      hasLiked(me: SessionUser, postId: string): Promise<boolean>; likers(postId: string): Promise<User[]> }
    // api/_data/repos/events.ts
    export function notify(tx: Tx, e: { recipientId: string; type: NotificationType; actorId: string; postId?: string; requestId?: string }, now: Date): Promise<void>
    // skips self and types turned off in alert_prefs; like/comment upsert into the unread group (addActor), others insert
    export function retract(tx: Tx, e: { recipientId: string; type: 'like' | 'comment'; postId: string; actorId: string }): Promise<void>   // removeActor; deletes an empty group
    export const RATE = { posts: { max: 10, windowMin: 10 }, comments: { max: 30, windowMin: 10 } } as const
    ```
  - **Behavior:**
    - **Feed:** `everyone` = all posts; `friends` = posts by the viewer's friends plus the viewer; both apply `matchesFilter`; ordered `(created_at desc, id desc)`; `before` is a cursor from `encodeCursor`.
    - **Create:** validates with `newPostInputSchema`; counts start at 0; `has_repo` set; a `friend_post` alert to each friend whose pref is on; more than `RATE.posts` in the window → `rate_limited`.
    - **Update:** `canEditPost`; only the fields of the post's own type; sets `edited_at`; validates limits.
    - **Remove:** `canDeletePost`; comments, likes and notifications go by FK cascade.
    - **Refresh repo:** any signed-in user, only when the post's repo has the same owner and name (else `invalid`); applies `snapshot` only and ignores `liveUrl`/`liveUrlSource` (M6.3 makes the server resolve those); never sets `edited_at`.
    - **Like/unlike:** one transaction each: insert with `ON CONFLICT DO NOTHING` (or delete), then set `like_count` from a count of the rows, then `notify`/`retract`. Liking is idempotent, so concurrent likes can't double-count.
    - **Comments:** `add` validates, recounts `comment_count`, notifies; `edit` is author-only and sets `edited_at`; `remove` is author or admin, recounts and retracts the actor from the unread group when they have no other comment on that post; more than `RATE.comments` in the window → `rate_limited`.
  - **Tests:**
    - Table-driven over every route: no cookie → 401; every changing route without `Origin` → 403 `bad_origin`.
    - Feed newest first; 25 posts with `limit` 10 → `hasMore` and a `nextCursor`; the next page has 10 more with no overlap, even when a post is created between the two calls.
    - The `friends` tab includes own posts and excludes non-friends; `projects` returns only posts with a repo; `prompts` only prompt posts.
    - `likedIds` contains a post the viewer liked; `latestComments` holds the 2 latest per post.
    - A post by A, with friends B and C (C has `friend_post` off) → B gets exactly one `friend_post` alert; C none.
    - Creating a `type: 'image'` post → 400; a 5,001-character caption → 400; the 11th post within 10 minutes → 429.
    - Like by B → `likeCount` 1 and A has the group `[B]`. Like by C → `[C,B]`. Unlike by C → `[B]`. A liking their own post → no alert.
    - **Two devices: `Promise.all` of PUT like by B with two different session cookies → one like row, `likeCount` 1, group `[B]`** (Review focus 6).
    - **`Promise.all([PUT, DELETE, PUT])` by B → `likeCount` equals the number of like rows** (Review focus 5).
    - Comment add increments the count and groups alerts. An admin deletes another member's comment and the count drops. A 2,001-character comment → 400. The 31st comment within 10 minutes → 429.
    - **A non-author PATCH of a comment → 403 with the body unchanged; a non-author, non-admin DELETE → 403** (Review focus 9).
    - **A non-author PATCH of a post → 403, unchanged; an admin PATCH → 403; an admin DELETE → 204** (Review focus 9). `update` sets `editedAt`.
    - DELETE post → its comments, likes and notifications are gone.
    - PUT repo on someone else's post with the same owner/name → 204, the snapshot changes, `editedAt` and `liveUrl` don't (even when the body carries another `liveUrl`); a different owner → 400.
    - `usedModels`: distinct, most recent first.
    - No response contains an `email` field (search the JSON of a feed page and a likers list).

- [x] **M2.9 Users, friends, notifications and alert prefs: server repositories and routes** (§6.8, §6.9, §6.10, §6.11; Review focus 5, 9)
  - **Files:** `api/_data/repos/{users,friends,notifications,prefs}.ts`, `api/_data/routes/{users,friends,notifications,prefs}.ts`, `shared/data-api.ts` (these rows). Tests: one `.test.ts` per route file.
  - **Routes** (binding for M2.10):

    | Method | Path (under `/api/data`) | Input | Returns |
    |---|---|---|---|
    | GET | `/users` | | `User[]` (everyone, by `displayName`) |
    | GET | `/users/:id` | | `User` |
    | GET | `/users/by-handle/:handle` | | `User` (case-insensitive) |
    | PATCH | `/users/:id` | `ProfilePatch` | `User` (only your own id) |
    | GET | `/users/:id/friends` | | `User[]` |
    | GET | `/users/:id/friend-ids` | | `string[]` |
    | GET | `/friends/state/:otherId` | | `FriendState` |
    | POST | `/friends/requests` | `{ toId }` | `FriendRequest` |
    | DELETE | `/friends/requests/to/:toId` | | 204 (cancel your own request) |
    | POST | `/friends/requests/:id/accept` | | 204 |
    | POST | `/friends/requests/:id/decline` | | 204 |
    | DELETE | `/friends/:otherId` | | 204 (unfriend) |
    | GET | `/friends/incoming` | | `Array<{ request: FriendRequest; from: User }>` |
    | GET | `/friends/suggestions` | query `limit` | `User[]` |
    | GET | `/notifications` | query `limit` | `Notification[]` |
    | GET | `/notifications/unread-count` | | `{ count: number }` |
    | POST | `/notifications/:id/read` | | 204 |
    | POST | `/notifications/read-all` | | 204 |
    | GET | `/prefs/alerts` | | `AlertPrefs` |
    | PATCH | `/prefs/alerts` | `Partial<Omit<AlertPrefs, 'userId'>>` | `AlertPrefs` |
  - **Produces:** `createUsersServer`, `createFriendsServer`, `createNotificationsServer`, `createPrefsServer`, each `(db: Db, opts?: { now?: () => Date })`, with one method per route above taking `me: SessionUser` first where the route acts for the caller. `PATCH /users/:id` uses `updateProfile` from M2.7.
  - **Behavior** (the old M2.6 rules, now in transactions):
    - **`send`:** if the other person already has a pending request to the sender, accept that one instead; if they're already friends or the sender's request is pending, return the existing request; otherwise create a pending request plus a `friend_request` alert. Sending to yourself → `invalid`; to an unknown id → `not_found`.
    - **`cancel`:** the caller's own pending request to `toId` becomes `cancelled`, and its alert is deleted.
    - **`accept`:** only the recipient; creates the friendship (`pairOf`), sets `accepted` and `responded_at`, sends `friend_accept` to the requester; a repeat is a no-op (the pending-only update and the friendship PK make concurrent accepts safe).
    - **`decline`:** only the recipient; `declined`, and its alert is deleted.
    - **`unfriend`:** deletes the friendship.
    - **`suggestions`:** excludes self, friends and pending requests in either direction; sorted by mutual friends (descending), then `displayName`.
    - **Notifications:** only the caller's; `list` sorted by `updated_at` descending; `unreadCount` counts each group once; `markRead` of someone else's notification → `not_found`.
    - **Prefs:** a missing row reads as all true; PATCH merges.
  - **Tests:**
    - `GET /users/by-handle/Maya` finds `maya`. PATCH own bio of 161 characters → 400. A taken handle → 409 `handle_taken`. `githubUsername: ''` clears it.
    - **PATCH `/users/<someone else>` → 403 and unchanged** (Review focus 9).
    - After `send`, the recipient's `incoming` lists the request and they have a `friend_request` alert. Sending again returns the same request (one row). Send to self → 400.
    - Crossed requests (A→B pending, then B→A) → friends.
    - **`accept` twice at once (`Promise.all`) → one friendship row and one `friend_accept` alert** (Review focus 5).
    - **Accepting or declining a request addressed to someone else → 403, status unchanged** (Review focus 9).
    - `cancel` removes the alert. `decline` → state `none` and the alert is gone. `unfriend` → `none`.
    - After accept, the recipient's `friend_request` notification links to a request whose status is `accepted` (for the "now friends" text, §6.10).
    - `suggestions` excludes friends and pending requests and orders by mutual friends, then name.
    - `notifications` lists only the caller's, newest first; `unread-count` counts a group once.
    - **POST `/notifications/<someone else's id>/read` → 404 and it stays unread** (Review focus 9). `read-all` → count 0.
    - Prefs default all true; PATCH `{ like: false }` keeps the others; a later like creates no alert.
    - No response contains an `email` field.

- [x] **M2.10 HTTP client data layer, hooks, polling, offline, drafts; Dexie removed** (§8.3, §6.3, §6.13; Review focus 3, 8)
  - **Files:** `src/data/repos.ts` (revised), `src/data/http/{client,keys,layer,session,users,posts,comments,likes,friends,notifications,prefs,admin,demo,device,drafts}.ts`, `src/data/hooks.ts`, `src/data/online.ts`, `src/data/provider.tsx`, `src/data/index.ts`, `src/architecture.test.ts`, `src/test/setup.ts` (drop `fake-indexeddb`), CLAUDE.md (data-boundary rule, "Where things live", Secrets). **Delete** `src/data/dexie/`; uninstall `dexie`, `dexie-react-hooks`, `fake-indexeddb` (update `scripts/deps-policy.json`). Tests: `src/data/http/*.test.ts`, `src/data/hooks.test.tsx` (MSW `msw/node` handlers per route).
  - **Produces** (the revised §8.3 interfaces, binding for M3–M9):
    ```ts
    export interface SignUpInput { name: string; email: string; password: string; inviteCode: string }
    export interface SessionRepo {
      current(): Promise<SessionInfo | null>                         // cached; null when signed out
      signIn(email: string, password: string): Promise<SessionInfo>  // unauthenticated/bad_credentials, rate_limited
      signUp(input: SignUpInput): Promise<SessionInfo>                // forbidden/bad_invite, conflict/email_taken, invalid/weak_password
      signOut(): Promise<void>                                        // clears every cached query
      changePassword(currentPassword: string, newPassword: string): Promise<void>   // signs out other devices
      completeOnboarding(patch: ProfilePatch & { handle: string }): Promise<SessionInfo>
      subscribe(fn: () => void): () => void }                         // fires on sign-in, sign-out and any 401
    // UsersRepo, CommentsRepo, LikesRepo, FriendsRepo, NotificationsRepo, DraftsRepo, PrefsRepo: signatures as in M2.2
    export interface PostsRepo { feed(viewerId: string, q: FeedQuery): Promise<FeedPage>
      byAuthor(authorId: string, limit: number, before?: string): Promise<FeedPage>; get(id: string): Promise<Post | undefined>
      create(authorId: string, input: NewPostInput): Promise<Post>; update(actorId: string, id: string, patch: PostPatch): Promise<Post>
      remove(actorId: string, id: string): Promise<void>; refreshRepoRef(postId: string, repo: RepoRef): Promise<void>; usedModels(): Promise<string[]> }
    export interface AdminRepo { accounts(): Promise<AccountSummary[]>; setPassword(userId: string, newPassword: string): Promise<void> }
    export interface DemoRepo { readonly enabled: boolean                                  // import.meta.env.DEV
      actAs(userId: string): Promise<void>; simulateActivity(targetUserId: string): Promise<number>; reset(): Promise<void> }   // M2.12 wires them; disabled → DataError('not_found') with no request
    export interface DeviceRepo { storageEstimate(): Promise<{ usage: number; quota: number } | null> }
    export interface DataLayer { session: SessionRepo; users: UsersRepo; posts: PostsRepo; comments: CommentsRepo; likes: LikesRepo
      friends: FriendsRepo; notifications: NotificationsRepo; drafts: DraftsRepo; prefs: PrefsRepo; admin: AdminRepo; demo: DemoRepo; device: DeviceRepo }
    export function createHttpDataLayer(opts: { queryClient: QueryClient; fetch?: typeof fetch; demoEnabled?: boolean }): DataLayer
    export function DataProvider(p: { layer?: DataLayer; children: React.ReactNode }): JSX.Element   // inside QueryClientProvider; creates the HTTP layer once
    export function useData(): DataLayer
    // src/data/http/client.ts
    export function request<T>(method: Method, path: string, opts: { schema: z.ZodType<T>; body?: unknown;
      query?: Record<string, string | number | undefined>; signal?: AbortSignal }): Promise<T>
    // same origin, credentials 'same-origin', JSON; 15 s timeout → DataError('server', …, 'timeout');
    // while offline (navigator.onLine false) or on a fetch TypeError → DataError('offline'), and changing requests aren't sent;
    // error envelopes → httpToDataError; any 401 also notifies session subscribers; a body failing `schema` → DataError('server')
    // src/data/hooks.ts (replaces the old M2.7 list)
    export interface DataState<T> { data: T | undefined; status: 'loading' | 'ready' | 'offline' | 'error'; error?: DataError; refetch(): void }
    export function useSession(): DataState<SessionInfo | null>
    export function useCurrentUser(): User | undefined
    export function useFeed(tab: FeedTab, filter: FeedFilter): DataState<Post[]> & { hasMore: boolean; loadMore(): void; loadingMore: boolean }   // pages of 10
    export function useUserPosts(userId: string): DataState<Post[]> & { hasMore: boolean; loadMore(): void; loadingMore: boolean }
    export function usePost(id: string): DataState<Post>
    export function useUser(id: string | undefined): DataState<User>
    export function useUserByHandle(handle: string): DataState<User | null>    // null = not found
    export function useUsers(): DataState<User[]>
    export function useComments(postId: string, latest?: number): DataState<Comment[]>
    export function useHasLiked(postId: string): boolean | undefined
    export function useLikers(postId: string): DataState<User[]>
    export function useFriendState(otherId: string): DataState<FriendState>
    export function useFriends(userId: string): DataState<User[]>
    export function useIncomingRequests(): DataState<Array<{ request: FriendRequest; from: User }>>
    export function useSuggestions(limit: number): DataState<User[]>
    export function useNotifications(limit: number): DataState<Notification[]>
    export function useUnreadCount(): number                      // 0 while unknown
    export function useAlertPrefs(): DataState<AlertPrefs>
    export function useUsedModels(): string[]
    export function useAccounts(): DataState<AccountSummary[]>    // admin only
    export function useOnline(): boolean                           // TanStack onlineManager
    ```
  - **Behavior:**
    - A method whose `actorId`/`viewerId`/`userId` stands for the current user rejects with `forbidden` **without a request** when it differs from the session user; requests never carry an actor id.
    - `likes.toggle` reads the cached `hasLiked` (fetching it if unknown) and sends PUT or DELETE; it updates `hasLiked` and the post's `likeCount` optimistically and rolls back on error.
    - Feed pages prime `hasLiked` from `likedIds` and `useComments(postId, 2)` from `latestComments`.
    - Mutations invalidate what they change: posts → feed, user posts, post, models; likes → post, hasLiked, likers; comments → comments of the post, post; friends → friend state, friends, incoming, suggestions, the friends feed; notifications → list, unread count; `users.update` and onboarding → users, user, session.
    - **Polling** (`refetchIntervalInBackground: false`): first feed page, `useUnreadCount`, `useIncomingRequests` and `useNotifications` every 30 s while the tab is visible. `staleTime` 30 s; refetch on window focus.
    - **Retry:** reads retry once on `server` errors (including timeouts), never on 4xx; changes never retry.
    - **Offline:** every hook returns `status: 'offline'` with `data: undefined` (no stale data, §6.13); changes reject with `offline`.
    - **Drafts:** `localStorage` key `pp.draft.<userId>`; a `QuotaExceededError` → `DataError('quota')`.
    - **Device:** `navigator.storage.estimate()`, `null` when unavailable.
  - **Tests:**
    - Table-driven: each repository method sends the expected method, path and body, e.g. `posts.remove(me, 'p1')` → `DELETE /api/data/posts/p1`; `friends.cancel(me, 'u2')` → `DELETE /api/data/friends/requests/to/u2`; `likes.toggle` → PUT when not liked, DELETE when liked; `session.signUp` → `POST /api/auth/sign-up/email` with `inviteCode`.
    - An `actorId` that isn't the session user → `forbidden`, and MSW saw no request.
    - **A 401 on `posts.create` → `DataError('unauthenticated')`, `useSession` becomes `null`, subscribers fire** (Review focus 3).
    - Like: `useHasLiked` flips before the PUT resolves; a 500 rolls it back.
    - After `posts.create`, `useFeed` shows the new post without a manual refetch.
    - `useUnreadCount` refetches at 30 s while visible and not while `document.visibilityState` is `'hidden'` (fake timers).
    - Offline (`onlineManager.setOnline(false)`): `useFeed` → `status: 'offline'`, `data: undefined`; `posts.create` rejects `offline` and MSW saw no request.
    - **Cold start: `GET /feed` answers 503 once, then 200 → `useFeed` ends `ready`. `POST /posts` answering 503 → rejected after exactly one request. A GET that never answers → `timeout` at 15 s, retried once** (Review focus 8).
    - A response that fails its schema → `DataError('server')`.
    - `403 { reason: 'bad_invite' }` on sign-up → `DataError` code `forbidden`, reason `bad_invite`.
    - Drafts round-trip `save` → `get` → `clear`; `setItem` throwing `QuotaExceededError` → `quota`.
    - Architecture: nothing imports `dexie`/`dexie-react-hooks` or mentions `indexedDB`; outside `src/data/`, no file contains `/api/data`, `/api/auth` or a `fetch(` call (except `src/data/api-client.ts` from M6.1 and `src/mocks/`); no file in `src/` mentions `process.env`, `DATABASE_URL`, `BETTER_AUTH_SECRET`, `INVITE_CODE` or `ADMIN_EMAILS`.

- [x] **M2.11 Auth screens, route guard, sign out, e2e harness** (§6.1, §6.2, §9; Review focus 3)
  - **Added 2026-12-08 (CP.2 review; orchestrator call, owner may override):** the own profile (`/u/me`, even while it is a placeholder) gets a **Settings** button; the shell has no other path to `/settings`, where sign out and the language switch live.
  - **Files:** `src/features/auth-ui/{WelcomePage,CreateAccountPage,OnboardingPage,RequireSession,ForgotPasswordNote}.tsx`, `src/features/auth-ui/safe-next.ts`, `src/features/settings/SignOutButton.tsx` (on the `/settings` placeholder until M8.2), router changes (remove `/welcome/check-email` and `/invite`, add `/welcome/create`, wrap app routes in `RequireSession`), i18n keys, tests. e2e: `tests/e2e/global-setup.ts`, `tests/e2e/fixtures.ts` (new `account` option), `playwright.config.ts` (`globalSetup`), `.env.e2e`, `tests/e2e/auth.spec.ts`; existing specs run signed in.
  - **Produces:**
    ```ts
    export function safeNext(next: string | null): string   // a same-origin path starting with exactly one '/', else '/'
    export function RequireSession(p: { children: React.ReactNode }): JSX.Element
    // loading → the shell skeleton; no session → <Navigate replace to={`/welcome?next=${encodeURIComponent(path + search)}`}>;
    // signed in but not onboarded → /onboarding (except on /onboarding); reacts when the session turns null mid-use
    ```
    - e2e fixture options: `account: 'member' | 'admin' | 'none'` (default `'member'`), plus `lang` and `theme` from M1.4.
    - `.env.e2e` (committed, no real secrets): `VITE_MOCK_API=1`, `DATABASE_URL=postgres://promptpit:promptpit@127.0.0.1:5432/promptpit_e2e`, `INVITE_CODE=e2e-invite`, `ADMIN_EMAILS=admin@e2e.test`, `BETTER_AUTH_URL=http://localhost:5174`, `BETTER_AUTH_SECRET=` a fixed e2e-only value (the env check allows it only with a local URL).
    - `global-setup.ts`: `db:reset promptpit_e2e` (refuses a non-local URL), then creates `member@e2e.test` (handle `e2e-member`, onboarded) and `admin@e2e.test` through the real sign-up route, and saves their storage states under `test-results/.auth/`. Specs create their own content and never assume global counts beyond the seed.
  - **Behavior:**
    - `/welcome`: Sign in (email, password), a link to Create account, Forgot password?, language toggle. Signed-in visitors go to `/`.
    - `/welcome/create`: name, email, password, invite code; then `/onboarding` with the suggested handle prefilled.
    - `/onboarding`: handle, bio, GitHub username, language → `completeOnboarding` → `safeNext(next)`.
    - Error messages by reason: `bad_credentials` "That email and password don't match."; `bad_invite` "That invite code doesn't match. Ask your course admin for the current one."; `email_taken` "There's already an account with this email. Sign in instead."; `weak_password` "Use at least 8 characters."; `handle_taken` "That handle is taken. Try another."; `rate_limited` "Too many attempts. Wait a minute and try again."
    - Submit buttons are disabled while submitting.
  - **Tests:**
    - `safeNext('/people?x=1') === '/people?x=1'`; `'//evil.com'`, `'https://evil.com'`, `'/\\evil.com'` and `null` → `'/'`.
    - Signed out, `/people?x=1` → `/welcome?next=%2Fpeople%3Fx%3D1`; after signing in it lands on `/people?x=1`.
    - Not onboarded on `/` → `/onboarding`; onboarded on `/onboarding` → `/`.
    - **The session turns null while on `/alerts` → `/welcome?next=%2Falerts`** (Review focus 3).
    - Each error reason shows its message; double-clicking Create account calls `signUp` once.
    - Forgot password? shows the admin-reset explanation.
    - e2e (phone + desktop × en + he): create an account with the invite code → onboarding → the feed placeholder; sign out → `/welcome`; sign in again → feed; a wrong password shows the message; a signed-out deep link returns after sign-in.

- [x] **M2.12 Dev-only demo tools** (§6.11; Review focus 9)
  - **Files:** `api/_data/repos/demo.ts`, `api/_data/routes/dev.ts`, `src/data/http/demo.ts` (filled in), `src/features/settings/DemoTools.tsx` (a minimal panel on the `/settings` placeholder, rendered only when `useData().demo.enabled`), tests. e2e: `tests/e2e/demo.spec.ts`.
  - **Counters (M2.8 review):** deleting an account removes its likes and comments by FK cascade, which does not touch `posts.like_count` / `comment_count`. Account deletion (`reset`/unseed here, and any other) must recount both on the affected posts (`recountLikes` / `recountComments`, `api/_data/repos/locks.ts`) in the same transaction, with a test.
  - **Routes:** `POST /api/data/dev/act-as` `{ userId }` (sets the session cookie for that person), `POST /api/data/dev/simulate` `{ targetUserId? }` (default: the caller) → `{ actions: number }`, `POST /api/data/dev/reset` → `{ inserted: number }`. All answer **404 unless `serverEnv().devTools`**, checked before the session.
  - **Produces:**
    ```ts
    export function createDemoServer(db: Db, opts: { auth: Auth; rng?: () => number; now?: () => Date }): {
      actAs(userId: string): Promise<Headers>    // Set-Cookie for a fresh session of userId (Better Auth internal adapter or admin impersonation; record which in Notes)
      simulate(targetUserId: string): Promise<number>   // seeded people like, comment and send a request through the M2.8/M2.9 server repos, so every rule and alert applies
      reset(): Promise<number> }                 // unseed + seed; local accounts and their own posts stay
    ```
  - **Tests:**
    - **`devTools` false (`VERCEL=1`, or a non-local URL with `PP_ALLOW_REMOTE_DB=1`) → all three routes 404, even for an admin session** (Review focus 9).
    - `act-as` `u-omar` → `GET /me` returns Omar; an unknown id → 404.
    - `simulate('u-dana')` with a fixed `rng` → returns ≥ 3 and adds ≥ 1 unread alert for Dana; every actor is a seed person.
    - `reset` after deleting seed posts restores the seed post count; a local account and its post remain.
    - Client: with `demo.enabled` false, `DemoTools` renders nothing and the methods reject without a request.
    - In the report: `npm run build` output has no `/api/data/dev/` string in `dist/assets` (M9.5 adds this to `check-secrets`).
    - e2e (desktop, en): Act as Omar → the header shows Omar; Act as back to the e2e member.

## M3: Feed, post cards, composer
**Done when:** all four post types (text, video link, link, prompt) can be composed (with validation and drafts) and render correctly, stored in the database through the M2 data layer; tabs, filters, infinite scroll and the polled "New posts" pill work; edit and delete work.
**Changed 2026-12-04:** no image posts, output screenshots, uploaded videos, lightbox or media tools (§6.4.1). The `lightbox` member of `OverlayView` (M1.4) is unused; M3.2 removes it from the union and the registry. Components read data through the M2.10 hooks (`DataState<T>`: render skeletons for `loading`, the shared offline state for `offline`, an error row with Retry for `error`).

- [x] **M3.1 URL and format utilities** (§6.4.1, §6.5.1, §6.4.3, §9)
  - **Closed 2026-12-10:** already built during M3.2-M3.7 as `src/lib/urls.ts` and `src/lib/time.ts` (89 tests pass). `format.ts`, `formatRelative` and `formatCount` were not written: `time.ts` covers dates and nothing calls a count formatter.
  - **Files:** `src/lib/{urls,format}.ts`, each with tests.
  - **Produces:**
    ```ts
    export function isHttpUrl(s: string): boolean
    export function parseGitHubRepoUrl(s: string): { owner: string; repo: string } | null
    export function parseVideoUrl(s: string): { source: 'youtube' | 'vimeo'; id: string; hash?: string } | null
    export function youtubeEmbedUrl(id: string): string                 // https://www.youtube-nocookie.com/embed/<id>
    export function vimeoEmbedUrl(id: string, hash?: string): string    // https://player.vimeo.com/video/<id>?dnt=1[&h=<hash>]
    export function linkify(text: string): Array<{ type: 'text' | 'link'; value: string }>
    export function formatRelative(iso: string, now: Date, lang: Lang): string   // Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
    export function formatCount(n: number, lang: Lang): string
    ```
  - **Tests:**
    - `parseGitHubRepoUrl`:
      - `https://github.com/Maya-Rosen/habit-heatmap` → `{owner:'Maya-Rosen', repo:'habit-heatmap'}`. The same result with `/tree/main/src`, `.git`, `?tab=readme`, `#readme` or the `http://` scheme.
      - These return `null`: `https://github.com/maya`, `/issues/3`, `/pull/1`, `https://gist.github.com/a/b`.
    - `parseVideoUrl`:
      - `watch?v=dQw4w9WgXcQ`, `youtu.be/dQw4w9WgXcQ`, `/shorts/`, `/live/` and `/embed/` forms → youtube with that id.
      - `vimeo.com/76979871` → vimeo; `vimeo.com/76979871/abc123` → `hash: 'abc123'`.
      - `example.com/v.mp4` → `null`.
    - `youtubeEmbedUrl('abc') === 'https://www.youtube-nocookie.com/embed/abc'`; `vimeoEmbedUrl('1','h') === 'https://player.vimeo.com/video/1?dnt=1&h=h'`.
    - `linkify('see https://a.com/x, ok')` → `[text 'see ', link 'https://a.com/x', text ', ok']`.
    - `formatRelative` for 2 hours ago: `en` gives `'2 hours ago'`; `he` equals `new Intl.RelativeTimeFormat('he',{numeric:'auto'}).format(-2,'hour')`.
- [x] **M3.2 Post card shell and text posts** (§6.4.3, §9; Review focus 1)
  - **Re-planned 2026-12-08 (clean pass; overrides anything below that conflicts):** no generic post card. Build the post page card shell (header, caption, "more" only with an action) and use `textDirection` for user text. Text posts also appear as compact rows (`PostRow`, CP.3).
  - **Files:** `src/features/post-card/{PostCard,PostHeader,PostMenu,Caption}.tsx`, `src/features/post-card/bodies/index.ts`. Test: `PostCard.test.tsx`.
  - **Produces:**
    ```ts
    export function PostCard(p: { post: Post; variant?: 'feed' | 'detail' }): JSX.Element
    export const postBodies: Record<PostType, React.ComponentType<{ post: Post }>>   // text now; others added in M3.3–M3.4
    ```
    - Kind labels (i18n): `post.kind.text` "Shared a post", `prompt` "Shared a prompt", `video` "Shared a video", `link` "Shared a link".
    - Meta is laid out with spacing; no middle dots.
    - The header avatar is `Avatar` with `src={avatarSrc(author)}` (§6.9; the initials fallback on load error comes in M5.2).
    - Removes `'lightbox'` from `OverlayView` and its registry entry.
  - **Tests:**
    - The author name links to `/u/<handle>`.
    - The time label is the `formatRelative` output.
    - The caption has `dir="auto"`, and caption URLs render as `<a target="_blank" rel="noopener noreferrer">`.
    - "edited" appears when `editedAt` is set.
    - The menu shows Edit + Delete for the author, only Delete for an admin, and nothing for anyone else.
    - **A Hebrew caption containing an English URL keeps `dir="auto"`, and the link carries `dir="ltr"`** (Review focus 1).
- [x] **M3.3 Prompt posts and the static repo card** (§6.4.3, §6.5.3, §7.1)
  - **Re-planned 2026-12-08 (clean pass; overrides anything below that conflicts):** use `PromptBlock`, `OutputBlock` and `RepoCard` from CP.3; this task adds sanitized Markdown with tables (react-markdown, remark-gfm, rehype-sanitize). No bubbles, no clamp on the post page.
  - **Files:** `src/features/post-card/{PromptBubble,OutputMarkdown}.tsx`, `bodies/PromptBody.tsx`, `src/features/github/RepoCard.tsx`, with tests. Deps: react-markdown, remark-gfm, rehype-sanitize.
  - **Produces:**
    ```ts
    export function PromptBubble(p: { prompt: string; clampLines?: number }): JSX.Element   // vermilion bubble (§6.4.3, §7.4; static reference in the MR.4 gallery); clamp 5 on phones / 8 on desktop per §6.4.3; dir="ltr"; white "Copy prompt" pill → "Copied" for 2000 ms; aria-live polite. The model name sits above the output bubble, not in this bubble
    export function OutputMarkdown(p: { markdown: string; clampLines?: number }): JSX.Element               // default 6; sanitized; links open in a new tab; no Shiki
    export function RepoCard(p: { repo: RepoRef; postId?: string; mode?: 'static' | 'live' }): JSX.Element
    ```
    - In M3, the static card's **View code** opens `repo.url` and **Open live app** opens `repo.liveUrl` in a new tab. M6.5–M6.7 switch them to the in-app viewers.
    - GitHub logo from simple-icons.
  - **Tests:**
    - "Show full prompt" removes the clamp.
    - Copy calls `navigator.clipboard.writeText` with the exact prompt, shows "Copied" and reverts after 2,000 ms (fake timers).
    - The prompt bubble has `dir="ltr"` while `<html dir="rtl">`.
    - OutputMarkdown drops `<script>` and `javascript:` hrefs.
    - RepoCard shows the full name, stars and language. "Open live app" renders only when `liveUrl` is set.
- [x] **M3.4 Video and link bodies** (§6.4.3, §6.4.1, §6.6)
  - **Re-planned 2026-12-08 (clean pass; overrides anything below that conflicts):** video before play shows the preview image if stored, the title or "<Provider> video", the provider logo and a play button.
  - **Files:**
    - `bodies/{VideoBody,LinkBody}.tsx`.
    - `src/features/post-card/VideoEmbed.tsx`.
    - `src/features/link-preview/LinkCard.tsx`.
    - Tests for each.
  - **Produces:**
    ```ts
    export function VideoEmbed(p: { source: 'youtube' | 'vimeo'; id: string; hash?: string; title: string }): JSX.Element
    // iframe with referrerPolicy="strict-origin-when-cross-origin", allow="autoplay; fullscreen; picture-in-picture"
    export function LinkCard(p: { preview: LinkPreview }): JSX.Element
    ```
    - **VideoBody:** YouTube and Vimeo embeds only (there are no uploaded videos).
    - **LinkBody** order: repo → RepoCard; video URL → VideoEmbed; stored preview → LinkCard; otherwise a plain link row showing the domain.
    - LinkCard shows the preview image from its own https URL with `loading="lazy"` and explicit dimensions; nothing is copied.
  - **Tests:**
    - The YouTube iframe `src` is the nocookie URL; the Vimeo one has `dnt=1`.
    - A GitHub link post renders RepoCard, not LinkCard.
    - A link without a preview shows its domain.
- [x] **M3.5 Feed page** (§6.3; Review focus 1, 2)
  - **Re-planned 2026-12-08 (clean pass; overrides anything below that conflicts):** the home screen is Shelves (CLEAN-PASS §4): `HomePage` with first row (tabs, chips/pill), Live this week (`LargeTile`, `liveTiles` rule), New prompts (`PromptCard`), Latest posts (`PostRow`, excluding the prompts shown), the two filtered grids, infinite scroll and the "New posts" pill. No composer card, no `LiveRow` circles. e2e `home.spec.ts`: en and he, first shelf heading at most 120 px at 390 x 844, and every button and link at least 44 x 44 px.
  - **Files:** `src/features/feed/{FeedPage,FeedTabs,FeedFilter,NewPostsPill,PostSkeleton}.tsx`, `src/features/live/{LiveRow,LiveTile}.tsx` and a pure `liveTiles(posts, now, { days?, max })` in `shared/rules/feed.ts`, with tests. e2e: `tests/e2e/feed.spec.ts`. (No `ComposerRow`: removed by Show and Tell, §6.3.)
  - **Behavior:**
    - **Live this week** (§6.3, owner decision 2026-12-07): `LiveRow` above the tabs from `liveTiles(posts, now, { days: 7, max: 10 })`: posts whose repo has a live URL, newest first, one tile per repo; a tile opens the live-app viewer; hidden when empty. Tiles per §7.4 (136 × 68 px, the repo's tint).
    - **FeedFilter:** one pill control with a menu on phones; three pills at ≥ 640 px (§7.4).
    - URL state `?tab=everyone|friends&filter=all|prompts|projects` (defaults `everyone` / `all`).
    - An IntersectionObserver sentinel calls `loadMore`. Skeletons show while loading.
    - **NewPostsPill:** `useFeed` polls the first page every 30 s while the tab is visible (M2.10). Posts by others created after the page's anchor time stay hidden behind "New posts (n)". Clicking the pill reveals them and scrolls to the top. The viewer's own new posts appear immediately.
    - Empty states: the Friends tab with no friends links to `/people`; a filter with no results offers "Clear filter".
    - Offline: the shared "You're offline" state instead of posts (§6.13).
  - **Tests:**
    - Switching tabs updates the URL.
    - The `prompts` filter renders only prompt posts (fake DataLayer).
    - An empty Friends tab shows the People link.
    - `liveTiles`: drops posts older than 7 days and posts without a live URL, keeps one tile per repo (the newest), caps at 10, newest first; with no `days` (profile use) keeps any age.
    - `LiveRow` renders nothing for an empty list; in Hebrew the row scrolls from the inline-start edge.
    - A polled page that brings a post by someone else shows the pill and doesn't shift the list; the viewer's own new post shows at once.
    - `status: 'offline'` shows the offline state and no cards.
    - e2e (phone + desktop × en + he):
      - 10 posts, then more after scrolling (the e2e database holds the seed).
      - The Friends tab shows only friends' and own posts (the e2e member's friends come from the welcome package).
      - The Projects filter works.
      - **On the phone, `document.documentElement.scrollWidth <= window.innerWidth` with the long-URL and long-prompt seeds loaded** (Review focus 2).
      - In Hebrew, the mixed-direction seed's prompt bubble computes `direction: ltr`.
- [x] **M3.6 Composer: shell, text, video, link** (§6.4.1, §6.4.2; Review focus 3, 5)
  - **Files:**
    - `src/features/composer/{Composer,ComposerPage,ComposerDialog,TypeSwitcher}.tsx` (ComposerDialog registers the overlay `compose`).
    - `fields/{CaptionField,VideoField,LinkField}.tsx`, `useComposer.ts`.
    - Tests. e2e: `tests/e2e/compose.spec.ts`.
  - **Produces:**
    ```ts
    export function useComposer(initialType?: PostType): {
      state: { type: PostType; caption: string; fields: Record<string, string> };
      setType(t: PostType): void; setField(name: string, value: string): void;
      errors: Record<string, string>; canSubmit: boolean; submitting: boolean; submit(): Promise<Post | null> }
    ```
    - TypeSwitcher: Text, Video, Link, Prompt (Prompt fields arrive in M3.7).
    - **VideoField:** one URL; `parseVideoUrl` must recognize it, else "Paste a YouTube or Vimeo link". It previews the embed.
    - **Post** is disabled while invalid or submitting. Character counters use `charCount`.
    - On success: the toast "Posted", the composer closes, and the feed scrolls to the top via the window event `pp:posted`.
    - Errors from `posts.create`: `offline` → "You're offline. Your draft is saved."; `rate_limited` → "You're posting fast. Wait a few minutes and try again."; `unauthenticated` → the M2.11 guard takes over (the draft stays).
    - **`/compose` hand-off (Notes, 2026-12-03 M1 code review):** on ≥ 640 px, loading `/compose` redirects to the current page with the `compose` overlay open, and the New post button (MR.3) doesn't call `open()` again when the overlay is already open. Add the phone `/compose` Close e2e that M1.4 left to unit tests.
  - **Double-submit (M2.8 review):** the server does not deduplicate `POST /posts` or comments, so the client guard is the only one: M3.6 must test double-submit (double click and Enter twice send one request).
  - **Tests:**
    - Switching type keeps the caption.
    - A Vimeo URL with a hash is accepted; `https://example.com/v.mp4` shows the video-link message.
    - **Post** stays disabled until the post is valid.
    - **Double-clicking Post creates exactly one post** (Review focus 5).
    - **`posts.create` rejecting with `unauthenticated` → nothing is posted, the typed caption is still in the draft after signing back in** (Review focus 3).
    - `offline` and `rate_limited` show their messages and keep the composer open.
    - On desktop, `/compose` opens the overlay over the feed; Post on the nav while it's open doesn't push a second entry.
    - e2e (phone + desktop × en + he): create a text, a YouTube video and a link post. Each appears first in the feed with the toast "Posted", and still shows after a reload (it's in the database).
- [x] **M3.7 Composer: prompt posts, repo field, drafts** (§6.4.1, §6.4.2)
  - **Files:** `fields/{PromptFields,ModelCombobox,RepoField}.tsx`, `src/config/models.ts`, draft wiring in `useComposer.ts`, tests. Extend `compose.spec.ts`.
  - **Produces:**
    ```ts
    export const MODEL_SUGGESTIONS = ['Claude Opus 5.5', 'Claude Sonnet 5.5', 'Claude Haiku 5.5', 'Claude Fable 5.2'] as const
    ```
    - **ModelCombobox:** suggestions merged with `useUsedModels()`; stores free text up to 60 characters.
    - **RepoField:** debounced 400 ms. `parseGitHubRepoUrl` produces `RepoRef { owner, name, url: 'https://github.com/<owner>/<name>' }`. Until M6.5 it always shows the optional "No live site found. Add a link to it?" field.
    - **Drafts:** saved to `drafts.save` (device `localStorage`, M2.10) 500 ms after the last change and restored when the composer reopens. **Discard** goes through ConfirmDialog, then clears the draft. A `quota` error shows "Your device storage is full, so this draft isn't saved. You can still post it." and posting still works.
  - **Tests:**
    - A prompt post requires the prompt text.
    - After posting with model "Custom X", the combobox suggests it.
    - `https://github.com/a/b/tree/main` → `{owner:'a', name:'b', url:'https://github.com/a/b'}`.
    - The draft is restored after unmount and remount. Discard removes the draft.
    - `drafts.save` rejecting with `quota` → the message, and Post still creates the post.
    - e2e: a prompt post with model, output and repo URL renders the prompt bubble, the model name over the output bubble, and the repo card.
- [x] **M3.8 Edit and delete posts** (§6.4.4)
  - **Done 2026-12-10** (7a7c179, adc288f; reviewed). Decisions: video posts edit the caption only (**open question for the owner**: §6.4.4 lists the URL, the server allows it for link posts only); a prompt post's repository and a project's live URL are not editable; a link post's repository follows its edited address; `not_found` is handled like `forbidden`; a press outside the edit dialog does not close it.
  - **Open nits:** edit errors show while typing (the composer waits for blur); focus has nowhere to land after deleting a feed's only post; a `not_found` delete and the "Live this week" tile wait for the refetch; add "edit dialog" to the SPEC §6.1 history list (do it in MS.6's spec pass).
  - **Files:** `src/features/post-card/EditPostDialog.tsx`, wiring in `PostMenu.tsx`, tests.
  - **Behavior:**
    - Editable: the caption and the type-specific text fields. The post type can't change.
    - Delete goes through ConfirmDialog (danger tone).
    - A `forbidden` from the server (e.g. the post changed hands in a race) shows "You can't change this post." and refetches.
  - **Tests:**
    - The author edits the caption → new text plus "edited".
    - An admin sees Delete but no Edit.
    - Confirming delete removes the post from the feed; cancel keeps it.
    - `posts.update` rejecting with `forbidden` → the message, and the card shows the server's version.
- **Owner checkpoint (after M3):** the core loop is ready to try locally. Give the owner run steps (`npm run db:up`, `npm run db:reset`, `npm run dev`, create an account with the invite code `local-invite`, or their own `INVITE_CODE` in `.env.local`). Then **M10.1–M10.2 run next** (see M10): list the deploy steps in the same message, end the turn and wait.

## M4: Likes, comments, likers list, post detail
**Done when:** the §6.4.3 footer, §6.7 and `/p/:postId` are complete.

- [x] **M4.1 Like button, likers line, likers list, friend button** (§6.7, §6.8)
  - **Re-planned 2026-12-08 (clean pass; overrides anything below that conflicts):** actions row without stacked liker avatars (`LikersLine`); a zero count is hidden.
  - **Files:** `src/features/engagement/{LikeButton,LikersLine,LikersDialog}.tsx` (LikersDialog registers the overlay `likers`), `src/features/people/FriendButton.tsx`, tests. e2e: `tests/e2e/engagement.spec.ts`.
  - **Produces:**
    ```ts
    export function LikeButton(p: { post: Post }): JSX.Element     // optimistic; aria-pressed; pop animation unless reduced motion
    export function LikersLine(p: { post: Post }): JSX.Element     // newest likers first
    export function FriendButton(p: { userId: string }): JSX.Element // §6.8 states; Cancel request / Unfriend in a menu; Unfriend via ConfirmDialog
    ```
    - LikersLine keys:
      - `likes.one` "{{a}} likes this"
      - `likes.two` "{{a}} and {{b}} like this"
      - `likes.many_one`/`_two`/`_other` "{{a}}, {{b}} and {{count}} others like this" (count = total − 2)
    - LikeButton calls `likes.toggle`, which sends an idempotent PUT or DELETE (M2.10); it ignores taps while its own request is in flight. Server-side concurrency is covered in M2.8.
  - **Tests:**
    - Clicking Like flips `aria-pressed` before the repo promise resolves, and the count changes by 1.
    - `likes.toggle` rejecting (e.g. `offline`) rolls the button back and shows the offline toast.
    - LikersLine for 1, 2 and 24 likers in `en` and `he`; Hebrew with 4 likers uses the `_two` form.
    - FriendButton renders each of the 5 states with the right actions (fake layer).
    - e2e (en + he): like and unlike update the count; the likers dialog opens from the line and closes with Back.
- [x] **M4.2 Comments and post detail** (§6.4.3, §6.12)
  - **Note 2026-12-11:** the "2 latest comments" and "View all N comments" feed items in this task are superseded by SPEC §6.4.3 and NETWORK §4 ("No comments inside feed cards"); e2e lives in `tests/e2e/post.spec.ts` (2026-12-08 re-plan). Built in 73fd191.
  - **Re-planned 2026-12-08 (clean pass; overrides anything below that conflicts):** the post page is CLEAN-PASS §5: Back link, one card up to 720 px, whole prompt, every comment. e2e `post.spec.ts` in en and he.
  - **Files:** `src/features/engagement/{CommentList,CommentItem,CommentComposer}.tsx`, `src/features/post-detail/PostDetailPage.tsx`, tests. Extend `engagement.spec.ts`.
  - **Behavior:**
    - In the feed: the 2 latest comments (primed from the feed page, M2.10), plus "View all N comments" linking to `/p/:postId` (hidden when N ≤ 2).
    - A failed send (`offline`, `rate_limited`, `unauthenticated`) keeps the typed text in the field.
    - **Inline composer:** disabled while sending. Enter sends on desktop; the phone uses a Send button. A counter appears from 1,800 characters.
    - **Detail page:** the post plus all comments, oldest first, plus the composer.
    - CommentItem: inline Edit for the author; Delete for the author or an admin, via ConfirmDialog. The body has `dir="auto"`.
  - **Tests:**
    - The feed variant shows only the 2 latest comments.
    - "View all 5 comments" links to `/p/<id>`.
    - An author's edit shows "edited". An admin deletes another member's comment.
    - 2,001 characters is blocked.
    - `comments.add` rejecting with `rate_limited` → "You're commenting fast. Wait a few minutes and try again." and the text stays.
    - e2e: add, edit and delete a comment; the detail page lists all of them.

## M5: People, friends, profiles
**Done when:** §6.8 and §6.9 are complete, and the Friends tab and right rail are wired.

- [x] **M5.1 People directory and requests** (§6.8) — built in **MN.6** (see its notes)
  - **Files:** `src/features/people/{PeoplePage,PersonCard,RequestsList}.tsx`, tests. e2e: `tests/e2e/friends.spec.ts`.
  - **Behavior:**
    - Search is case-insensitive (`toLocaleLowerCase`) over `displayName` and `githubUsername`.
    - Incoming requests appear at the top with Accept and Decline.
    - PersonCard: avatar, name, a 1-line bio, and FriendButton.
  - **Tests:**
    - A name query and a GitHub-username query both match.
    - Pending incoming requests are listed. Accept changes that person to `friends`.
    - e2e (en + he; Act as is a dev-only tool, available in the e2e dev server, M2.12): the e2e member sends Omar a request → Act as Omar → accept on People → Act as the e2e member → the Friends tab shows Omar's posts. The welcome-package request is listed at the top of People.
- [x] **M5.2 Profile page and profile editing** (§6.9, §6.12)
  - **Note 2026-12-11 (audit + M5.2 check):** built by MN.5 (1c65ac7) and MN.8 (c3bc2bf); the listed edit-form tests exist in `src/features/settings/sections.test.tsx`. Onboarding keeps the shared `ProfileFields` (the same fields `ProfileEditForm` uses) because onboarding must call `session.completeOnboarding`, omit name and website and carry the language picker (§6.2); a literal switch to `ProfileEditForm` would break §6.2. The "Still open: Settings #profile" line is stale.
  - **Covered by MN.5 (network layout; overrides the header, Live apps and posts-list lines below):** `ProfilePage` and `ProfileHeader` (header card, GitHub and website links, counts, admin label, avatar with GitHub `src` and initials fallback, unknown-handle state, Edit profile to `/settings#profile` or `FriendButton`), the Posts tab (Projects card, post cards, load more), the Friends tab (`people/PersonCard`, without a friend button) and `people/FriendButton` with the §6.8 states. **Still open here:** `ProfileEditForm` and its use in Settings and `/onboarding` (until then Settings has no `#profile` section), and `src={avatarSrc(user)}` in places not yet built.
  - **Re-planned 2026-12-08 (clean pass; overrides anything below that conflicts):** Live apps are large tiles; the posts list is compact rows; comment/bio direction from `textDirection`.
  - **Files:** `src/features/profile/{ProfilePage,ProfileHeader,ProfileEditForm}.tsx`, tests.
  - **Behavior:**
    - **Header:** a large round `Avatar` (76 px), the name, `@handle` (LTR), the bio (`dir="auto"`), GitHub (`https://github.com/<username>`) and website links, and the friend count.
    - **Avatars (§6.9):** `Avatar` gets `src={avatarSrc(user)}` everywhere (post header, people, likers, nav, right rail); it falls back to initials when the image fails to load (`onError`). Nothing is uploaded.
    - **Live apps** (§6.9, owner decision 2026-12-07): the shared `LiveRow` above the tabs with `liveTiles(thisPersonsPosts, now, { max: 10 })` (any age); hidden when empty. Test: a person with no live repos shows no row.
    - Admins get an "Admin" label.
    - Your own profile shows **Edit profile** (to `/settings#profile`); other profiles show FriendButton.
    - **Tabs:** Posts (`useUserPosts`, with a load-more button) and Friends (a grid of PersonCard).
    - **ProfileEditForm** (reused by Settings; `/onboarding` from M2.11 switches to it in place of its own fields): name, handle, bio with a counter, GitHub username (with a hint that it sets the avatar) and website. A taken handle shows "That handle is taken. Try another."
  - **Tests:**
    - An unknown handle shows "This profile doesn't exist" with a link to People.
    - Your own profile shows Edit profile, and an admin profile shows the label.
    - The form rejects a 161-character bio, `ftp://x` as a website and `ab` as a handle.
    - Saving updates the header; `users.update` rejecting with `handle_taken` shows the message.
    - Avatar: with `githubUsername` set, the `<img>` src is `https://github.com/<u>.png?size=192`; firing `error` on it shows the initials.
- [x] **M5.3 Desktop right rail** — dropped 2026-12-08 (clean pass), **brought back 2026-12-09 as the side columns** of the network layout: the profile summary, Live this week and People in your cohort are built in **MN.3** (NETWORK §5); nothing is left to do here except what MN.3 lists.
  - **Files:** `src/app/layouts/RightRail.tsx`, test.
  - **Behavior:**
    - Friend requests: at most 3, with inline Accept/Decline, plus "See all" linking to `/people`.
    - "People in your cohort": `useSuggestions(5)` with FriendButton.
  - **Tests:** shows requests and suggestions; accepting removes the person from the list.

## M6: GitHub routes, repo card, code viewer, live viewer
**Changed 2026-12-11 (Render, orchestrator ruling):** the proxy handlers live in `api/_proxy/` and mount in the **data router**, so the public paths are `/api/data/github/{repo,tree,file,readme}`, `/api/data/embed-check` and `/api/data/link-preview` (no new entry files; the data router's session check applies). Caching is `json(x, { maxAge })` (`Cache-Control: private, max-age`) plus the in-memory LRU, never CDN `s-maxage`. The client helper is `src/data/api-client.ts`. Two parallel misses must not both call upstream: cache the in-flight promise. Map GitHub's empty `homepage` (`""`) to `null`.
**Owner checkpoint (before M6):** ask the owner to save `GITHUB_TOKEN=` in `.env.local` themselves (§8.6), and to add it to the Vercel project for Production. Build against MSW fixtures until they confirm.
**Done when:** §6.5 and the §8.5 GitHub routes are complete, with real repos (token) and MSW fixtures; the embed check and fallbacks work; every proxy route refuses a request without a session.
**Changed 2026-12-04:** `api/_lib/http.ts`, `shared/http.ts` (`ApiErrorCode`) and the dev bridge were built in M2.6; every proxy route here is wrapped in `withSession` from M2.7 (§8.5, §13.2).

- [x] **M6.1 Proxy-route schemas, cache and the client fetch helper** (§8.5)
  - **Files:** `shared/api.ts`, `api/_lib/cache.ts`, `src/data/api-client.ts`, tests (`api/_lib/cache.test.ts`, `src/lib/api-client.test.ts`).
  - **Produces:**
    ```ts
    // shared/api.ts (zod + inferred types)
    export const RepoInfoSchema   // { owner, name, fullName, url, description: string|null, language: string|null, stars: number, pushedAt: string,
                                  //   defaultBranch: string, homepage: string|null, hasPages: boolean, live: { url: string; source: 'pages'|'homepage' } | null }
    export const RepoTreeSchema   // { ref: string; sha: string; truncated: boolean; entries: Array<{ path: string; type: 'blob'|'tree'; size?: number }> }
    export const RepoFileSchema   // { path: string; size: number; kind: 'text'|'image'|'binary'|'too_large'; content?: string; rawUrl: string }
    export const ReadmeSchema     // { html: string | null; path?: string }
    export const EmbedCheckSchema // { embeddable: boolean; reason?: 'x-frame-options'|'csp-frame-ancestors'|'unreachable'; finalUrl?: string }
    export const LinkPreviewSchema// mirrors LinkPreview (§8.4)
    // ApiErrorCode now comes from shared/http.ts (M2.6)
    // api/_lib/cache.ts
    export function createLru<V>(max: number, ttlMs: number): { get(k: string): V | undefined; set(k: string, v: V): void }
    // src/data/api-client.ts (proxy routes only; app data goes through src/data)
    export class ApiClientError extends Error { code: ApiErrorCode | 'network' }
    export function getJson<T>(path: string, schema: z.ZodType<T>): Promise<T>   // same-origin credentials; 401 → ApiClientError('unauthenticated')
    ```
    - Every proxy handler is exported as `GET = handle(withSession(…))`. Because they need a session, proxy responses use `json(x, { maxAge })` (`private, max-age`) with the TTL given wherever a task below says `sMaxAge`, so the CDN never serves a session-gated response to someone without one. The in-memory LRU keeps upstream calls low.
  - **Tests:**
    - The LRU evicts the oldest entry past `max` and expires entries after `ttlMs` (fake timers).
    - `getJson` maps a `{ error: { code: 'rate_limited' } }` 429 to `ApiClientError` code `rate_limited`, and a fetch TypeError to `network`.
- [x] **M6.2 Safe fetch, frame policy, /api/embed-check** (§8.5, §6.5.5)
  - **Files:** `api/_lib/{safe-fetch,frame-policy}.ts`, `api/embed-check.ts`, tests.
  - **Produces:**
    ```ts
    export function isPublicAddress(ip: string): boolean
    export class BlockedUrlError extends Error {}
    export function createValidatingLookup(resolve?: typeof import('node:dns').lookup): import('node:net').LookupFunction  // rejects non-public results at connect time
    export function safeFetch(url: string, opts?: { maxRedirects?: number; timeoutMs?: number; maxBytes?: number; stopAfter?: string; requireHtml?: boolean }):
      Promise<{ finalUrl: string; status: number; headers: Headers; body: string }>
      // node:http/https + validating lookup; defaults 3 / 5000 / 1_000_000; manual redirects re-validated; no cookies; literal private IPs rejected before connecting
    export function checkFramePolicy(headers: Headers, embedderOrigin: string): { embeddable: boolean; reason?: 'x-frame-options' | 'csp-frame-ancestors' }
    // GET /api/embed-check?url → EmbedCheck; network failure → { embeddable: false, reason: 'unreachable' }; sMaxAge 3600; embedderOrigin = new URL(request.url).origin
    ```
  - **Tests:**
    - `isPublicAddress` is `false` for `127.0.0.1`, `10.1.2.3`, `172.16.0.1`, `192.168.1.1`, `169.254.169.254`, `0.0.0.0`, `100.64.0.1`, `::1`, `fe80::1`, `fc00::1`, `::ffff:127.0.0.1`, `64:ff9b::a00:1`; `true` for `8.8.8.8` and `2606:4700::1111`.
    - `safeFetch('http://127.0.0.1/')` and `'ftp://x'` reject with `BlockedUrlError` before any request.
    - A redirect to `http://10.0.0.1/` is rejected; a 4th redirect is rejected.
    - The body is cut at `maxBytes`.
    - The validating lookup rejects a resolver result of `10.0.0.5`.
    - `checkFramePolicy`:
      - XFO `DENY` and `SAMEORIGIN` → `false`.
      - CSP `frame-ancestors 'none'` → `false`.
      - `frame-ancestors https://app.test` with embedder `https://app.test` → `true`; any other origin → `false`.
      - `frame-ancestors *` together with XFO `DENY` → `true` (CSP wins).
      - A Report-Only CSP is ignored.
      - No headers → `true`.
    - `/api/embed-check` without a session → 401 `unauthenticated` and no outbound request; with one, `Cache-Control: private, max-age=3600`.
- [x] **M6.3 GitHub client and /api/github/repo** (§6.5.2, §8.5, §8.6; Review focus 4)
  - **Files:** `api/_lib/{github,live-url}.ts`, `api/github/repo.ts`, `api/_test/fixtures/github/*.json`, tests.
  - **Produces:**
    ```ts
    // GitHubRepoJson / GitHubTreeJson: zod schemas in github.ts covering only the fields used
    // (repo: full_name, html_url, description, language, stargazers_count, pushed_at, default_branch, homepage, has_pages;
    //  tree: sha, truncated, tree[].path/type/size)
    export class GitHubError extends Error { code: 'rate_limited' | 'not_found' | 'upstream_error' }
    export function createGitHubClient(opts?: { token?: string }): {
      getRepo(owner: string, repo: string): Promise<GitHubRepoJson>;
      getTree(owner: string, repo: string, ref: string, opts?: { recursive?: boolean }): Promise<GitHubTreeJson>;
      getRawFile(owner: string, repo: string, ref: string, path: string): Promise<{ bytes: Uint8Array; size: number }>;
      getReadmeHtml(owner: string, repo: string): Promise<{ html: string; path: string } | null> }
    // Accept: application/vnd.github+json (readme: application/vnd.github.html+json; raw: application/vnd.github.raw+json); User-Agent: PromptPit;
    // Authorization: Bearer <token> only when set; ETag + If-None-Match only with a token; 403/429 with x-ratelimit-remaining: 0 or retry-after → rate_limited; 404 → not_found
    export function defaultPagesUrl(owner: string, name: string): string
    // name.toLowerCase() === `${owner.toLowerCase()}.github.io` → `https://${owner.toLowerCase()}.github.io/`, else `https://${owner.toLowerCase()}.github.io/${name}/`
    export function resolveLiveUrl(info: { owner: string; name: string; hasPages: boolean; homepage: string | null },
      confirm: (url: string) => Promise<string | null>): Promise<{ url: string; source: 'pages' | 'homepage' } | null>
    // GET /api/github/repo?owner=/^[A-Za-z0-9-]{1,39}$/&repo=/^[A-Za-z0-9._-]{1,100}$/ → RepoInfo; sMaxAge 600, swr 86400; token from process.env.GITHUB_TOKEN; confirm = safeFetch final URL when status < 400
    ```
  - **Tests** (msw/node):
    - `has_pages: true` with the Pages URL redirecting to a custom domain → `live: { source: 'pages', url: <final> }`.
    - `has_pages: false` with homepage `https://x.vercel.app` → `source: 'homepage'`.
    - Neither → `live: null`.
    - The repo `maya.github.io` → `https://maya.github.io/`.
    - GitHub 403 with `x-ratelimit-remaining: 0` → 429 `rate_limited`.
    - **404 → `not_found`.**
    - `Authorization` is sent only when `GITHUB_TOKEN` is set.
    - Owner `../x` → 400.
    - No session → 401 and GitHub isn't called (§13.2).
    - **Server-fetched snapshot (M2.8 review):** until now the snapshot comes from the client (length-limited, never older than the stored one, never future-dated). `PUT /api/data/posts/:id/repo` now fetches it from GitHub itself, and a test shows a client-sent snapshot is ignored.
    - **Server-resolved live URL (M2.8 hand-off):** `PUT /api/data/posts/:id/repo` now resolves `liveUrl`/`liveUrlSource` itself with `resolveLiveUrl` (keeping an existing `author` URL when nothing is found) instead of ignoring them; a test shows a client-sent `liveUrl` is still ignored.
- [x] **M6.4 Tree, file, README routes** (§6.5.4, §8.5)
  - **Files:** `api/github/{tree,file,readme}.ts`, `api/_lib/readme-html.ts`, tests. Deps: unified, rehype-parse, rehype-sanitize, rehype-stringify, unist-util-visit.
  - **Behavior:**
    - **`/api/github/tree?owner&repo&ref&path?`:** without `path` it returns the recursive tree with `truncated` set; with `path` it returns one level. sMaxAge 3600.
    - **`/api/github/file?owner&repo&ref&path`:**
      - `kind: 'image'` for png/jpg/jpeg/gif/webp/svg, with no content.
      - `'too_large'` for files over 1,000,000 bytes.
      - `'binary'` when there's a NUL byte in the first 8 KB.
      - Otherwise `'text'` with the content.
      - `rawUrl` is always `https://raw.githubusercontent.com/{o}/{r}/{ref}/{path}`. sMaxAge 3600.
    - **`/api/github/readme`:** `{ html: processed | null, path }`. A missing README returns `html: null`, not an error. sMaxAge 600.
    ```ts
    export function processReadmeHtml(html: string, ctx: { owner: string; repo: string; ref: string }): Promise<string>
    // relative src → https://raw.githubusercontent.com/{o}/{r}/{ref}/{path}; relative href → https://github.com/{o}/{r}/blob/{ref}/{path}; #anchors kept; then rehype-sanitize (default schema)
    ```
  - **Tests:**
    - `truncated: true` is passed through.
    - A 1,000,001-byte file → `too_large` with no `content`. A NUL byte → `binary`. An `.svg` → `image`.
    - The README `src="media/logo.svg"` → the absolute raw URL.
    - `<script>` and `onerror=` are stripped.
    - A missing README → `{ html: null }`.
    - Each route without a session → 401.
- [x] **M6.5 Client hooks, MSW fixtures, live repo card, composer detection** (§6.5.2, §6.5.3, §6.4.2; Review focus 4)
  - **Files:** `src/features/github/api.ts`, `src/mocks/{handlers,browser}.ts`, `src/mocks/fixtures/github/*.json`, MSW start in `src/main.tsx` (when `import.meta.env.VITE_MOCK_API === '1'`), `public/mockServiceWorker.js` (`npx msw init public`), live mode in `RepoCard.tsx`, detection in `RepoField.tsx`, tests.
  - **Produces:**
    ```ts
    export function useRepoInfo(owner: string, repo: string): UseQueryResult<RepoInfo, ApiClientError>     // staleTime 10 min; retry 1 except rate_limited
    export function useRepoTree(owner: string, repo: string, ref: string, path?: string): UseQueryResult<RepoTree, ApiClientError>
    export function useRepoFile(owner: string, repo: string, ref: string, path: string | undefined): UseQueryResult<RepoFile, ApiClientError>
    export function useReadme(owner: string, repo: string): UseQueryResult<Readme, ApiClientError>
    export function useEmbedCheck(url: string | undefined): UseQueryResult<EmbedCheck, ApiClientError>
    ```
    - **Fixtures:** one per `SEED_REPOS` entry, plus `fixture/rate-limited` (429), `fixture/missing` (404) and `fixture/empty` (no README, empty tree).
    - **MSW mocks only the proxy routes** (`/api/github/*`, `/api/link-preview`, `/api/embed-check`). `/api/data/*` and `/api/auth/*` pass through to the real local server (`onUnhandledRequest` bypasses them), so e2e uses the local e2e database (M2.11).
    - **RepoCard live mode:**
      - Shows a skeleton while loading.
      - Errors show "Preview unavailable" with **Open on GitHub**.
      - `rate_limited` shows "GitHub previews are busy right now. Try again in a few minutes."
      - Fresh data calls `posts.refreshRepoRef` when the snapshot is older than 10 minutes.
    - **RepoField:** shows the live card. The author-URL field appears only when `live` is `null`.
  - **Tests:**
    - Skeleton, then data.
    - **Rate-limited → the busy message plus an Open on GitHub link. Missing → "Preview unavailable".**
    - Detection with a `pages` fixture hides the author-URL field; with a `none` fixture it shows it.
    - With MSW running, a `GET /api/data/feed` still reaches the server (no handler matched it).
- [x] **M6.6 Code viewer** (§6.5.4; Review focus 4)
  - **Files:** `src/features/github/{CodeViewer,FileTree,FileView,ReadmeView,highlight}.tsx|ts` (CodeViewer registers the overlay `code`; RepoCard **View code** opens `{view:'code', postId}`), tests. e2e: `tests/e2e/github.spec.ts`. Deps: shiki, dompurify.
  - **Produces:**
    ```ts
    export function languageFor(path: string): string | null   // ts, tsx, js, jsx, json, css, html, md, py, sh, yaml; else null
    export function highlight(code: string, path: string, theme: 'light' | 'dark'): Promise<string>
    // shiki/core createHighlighterCore + createJavaScriptRegexEngine; languages imported lazily; bundled github-light / github-dark themes with background from --panel
    ```
    - **Header:** repo name (LTR), branch, stars, **Open on GitHub**, close.
    - **FileTree:** collapsible; loads subtrees lazily when the tree is truncated. On phones it's a drawer that opens from the inline-start side.
    - **README by default:** the server HTML, run through DOMPurify again on the client.
    - **Files:**
      - Markdown files render through OutputMarkdown, with a "View source" toggle.
      - Images use `<img src={rawUrl}>`.
      - `binary` and `too_large` show "Too large to preview here" with Open on GitHub.
      - An empty repo shows "This repository is empty".
  - **Tests:**
    - `languageFor('src/App.tsx') === 'tsx'`; `languageFor('LICENSE') === null`.
    - The viewer opens on the README. Clicking a file shows the highlighted content.
    - `too_large` shows the message. **The `fixture/empty` repo shows the empty message.**
    - e2e (phone + desktop × en + he): open the viewer from a seed post, browse the tree, open a file, close with Back.
- [x] **M6.7 Live-app viewer** (§6.5.5)
  - **Files:** `src/features/github/LiveViewer.tsx` (registers the overlay `live`; RepoCard **Open live app** opens `{view:'live', postId}`), tests. Extend `github.spec.ts`.
  - **Behavior:**
    - The embed check runs first.
    - If embeddable: an iframe with `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"`, `referrerPolicy="strict-origin-when-cross-origin"`, `loading="lazy"` and a `title`.
    - If not: "This site doesn't allow previews inside PromptPit" plus **Open in new tab**.
    - **Toolbar:** URL (LTR), **Reload** (remounts the iframe), **Open in new tab**, **Full screen**, **Close**. Full screen covers the viewport and calls `requestFullscreen()` when available, ignoring rejection.
  - **Tests:**
    - An embeddable fixture → an iframe with the exact `sandbox` value.
    - A blocked fixture → the message and link.
    - Full screen toggles the viewport mode and calls `requestFullscreen` when it's defined.
    - e2e: the Pages seed shows the iframe; the frame-blocked seed shows the fallback.

## M7: Link previews and video embeds
**Done when:** §6.6 and the video parts of §6.4 are complete, and the SSRF tests pass.

- [x] **M7.1 /api/link-preview** (§6.6, §8.5)
  - **Note 2026-12-11:** built without `open-graph-scraper` (its production override of css-what would need owner approval): `<head>` is parsed with the vetted rehype-parse + unist-util-visit (`api/_lib/og.ts`). Stored `url` is the pasted URL; `safeFetch` gained `requireOk`.
  - **Files:** `api/_lib/og.ts`, `api/link-preview.ts`, tests. Dep: open-graph-scraper.
  - **Produces:**
    ```ts
    export function extractPreview(html: string, finalUrl: string): Promise<LinkPreview>
    // open-graph-scraper with { html }; title: og:title → twitter:title → <title>; image and favicon absolutized; favicon defaults to /favicon.ico
    // GET /api/link-preview?url → safeFetch({ requireHtml: true, stopAfter: '</head>' }); a non-HTML response → { url, fetchedAt } only; BlockedUrlError → 400 blocked_url; sMaxAge 86400
    ```
  - **Tests:**
    - The og tags are parsed. A relative `og:image` is made absolute.
    - `http://192.168.0.1/` → `blocked_url`.
    - A `text/plain` response → a minimal preview.
    - No session → 401 and no outbound request (§13.2); with one, `Cache-Control: private, max-age=86400`.
- [x] **M7.2 Link previews in the composer and feed** (§6.6, §6.4.2)
  - **Files:** `src/features/link-preview/api.ts`, composer `LinkField` integration, final `LinkCard` styling, MSW fixtures for 2 sample sites, tests. e2e: `tests/e2e/links.spec.ts`.
  - **Produces:**
    ```ts
    export function useLinkPreview(url: string | undefined): UseQueryResult<LinkPreview, ApiClientError>
    ```
    - A valid URL that isn't GitHub or video fetches its preview (debounced 400 ms), and the preview is stored on the post with `fetchedAt`.
    - The feed renders only the stored snapshot.
    - YouTube and Vimeo URLs preview as an embed in the composer.
  - **Tests:**
    - The composer shows the fixture site's card, and posting stores it.
    - **The feed renders the card from the snapshot while the MSW handler is unused** (assert it was never hit).
    - e2e (en): post a link → the card appears.

## M8: Alerts and settings
**Done when:** §6.10 and §6.11 are complete, including preferences and grouping.

- [x] **M8.1 Alerts page and badge** (§6.10) — built in **MN.7** (see its notes)
  - **Files:** `src/features/alerts/{AlertsPage,AlertItem,AlertsBadge}.tsx`, `src/features/alerts/describe.ts`, badge wiring in BottomNav/IconRail/SideNav, tests. e2e: `tests/e2e/alerts.spec.ts`.
  - **Produces:**
    ```ts
    export function describeNotification(n: Notification, actors: User[], ctx: { requestStatus?: FriendRequest['status'] }):
      { key: string; values: Record<string, string | number> }
    ```
    - Like and comment alerts, by number of actors:

      | Actors | Text |
      |---|---|
      | 1 | "{{a}} liked your post" |
      | 2 | "{{a}} and {{b}} liked your post" |
      | 3 or more | "{{a}} and {{count}} others liked your post" (plural forms, `_two` in Hebrew) |

      Comments use the same pattern with "commented on your post".
    - The other types:

      | Type | Text |
      |---|---|
      | `friend_request` | "{{a}} sent you a friend request", or "You and {{a}} are now friends" once accepted |
      | `friend_accept` | "{{a}} accepted your friend request" |
      | `friend_post` | "{{a}} shared a new post" |
    - **The page:** unread items highlighted; **Mark all as read**; tapping an item marks it read and navigates (posts to `/p/:postId`, friend alerts to `/u/:handle`).
    - **AlertsBadge:** on `--brand` with `--brand-foreground` text; hidden at 0; "9+" above 9.
  - **Tests:**
    - A like with 3 actors → `count: 2` ("Omar and 2 others liked your post"), and Hebrew uses `_two`.
    - An accepted request shows the "now friends" text.
    - With a fake layer holding 4 unread alerts (Dana's seed state), the badge shows 4, then 0 after Mark all as read.
    - The badge follows `useUnreadCount()`, which polls every 30 s while visible (M2.10); a polled increase shows without a reload.
    - e2e (en + he; Simulate activity is dev-only and works on the e2e dev server): the e2e member sees the welcome-package request alert → Simulate activity → the badge rises → open Alerts → an item's text is there → tapping it opens the post → the badge drops.
- [x] **M8.2 Settings page** (§6.11, §6.9)
  - **Already built (MS.5, 2026-12-10):** the admin accounts card (`src/features/settings/AdminAccounts.tsx` + `ResetPasswordDialog.tsx`: name and email, no handle; Reset only for password accounts; Block / Unblock) and **Connected sign-ins** (`ConnectedSignIns.tsx`). Move or reuse them; do not build a second accounts section, and keep their tests. This replaces the "Accounts (admin only)" behaviour below. **Change password** is hidden for an account with no password (`useConnectedProviders()` has no `'credential'`).
  - **Files:** `src/features/settings/SettingsPage.tsx`, `sections/{ProfileSection,LanguageSection,ThemeSection,AlertsSection,InstallSection,AccountSection,AdminAccountsSection}.tsx`, the completed `DemoTools.tsx` (replacing the M2.11 SignOutButton and the M2.12 minimal panel), tests. e2e: `tests/e2e/settings.spec.ts`.
  - **Behavior:**
    - Anchors: `#profile #language #theme #alerts #install #account #accounts #demo`.
    - Language uses `setLanguage`; theme uses `useTheme`; the alert toggles use `prefs.setAlerts`.
    - **Install the app:** a placeholder until M9.3, plus **Storage used** (MB from `device.storageEstimate()`, hidden when it's `null`).
    - **Account:** **Change password** (current, new with the 8-character rule; `session.changePassword`; result "Password changed. Other devices are signed out."; a wrong current password shows "That password doesn't match.") and **Sign out** (`session.signOut()`, then `/welcome`).
    - **Accounts (admin only, `useCurrentUser()?.role === 'admin'`):** `useAccounts()` lists name, `@handle` and email (LTR); **Reset password** opens a dialog with a new password (≥ 8) and ConfirmDialog; on success "Password reset. Pass it on to {{name}} yourself." Members never see the section, and the server refuses them anyway (M2.7).
    - **Demo tools (only when `demo.enabled`, i.e. local development):** Act as (any person), Simulate activity, Reset demo data through ConfirmDialog. There is no Replay sign-in flow (signing out replaces it).
  - **Tests:**
    - With `like` alerts off, a new like creates no alert (fake layer; the server rule is tested in M2.9).
    - Change password: success message; `unauthenticated`/`bad_credentials` shows the mismatch message; a 7-character new password is blocked.
    - Sign out calls `signOut` and lands on `/welcome`.
    - The Accounts section is absent for a member and present for an admin; Reset password calls `admin.setPassword(userId, pw)` once.
    - With `demo.enabled` false, no Demo tools section and no `#demo` anchor. With it true: Act as changes the header avatar; Reset calls `demo.reset`.
    - Storage used is hidden when the estimate is `null`.
    - e2e (en + he): Hebrew persists across a reload (`dir=rtl`); dark theme persists; the admin account resets the member's password and the member signs in with the new one.

## M9: PWA, install, offline, polish
**Done when:** §6.13 is complete (including the 2026-12-04 offline behaviour) and the §10 accessibility and performance targets are met. (The §6.2 screens moved to M2.11.)

- **M9.1 (removed 2026-12-04):** sign-in, create account and onboarding are real now and built in **M2.11**. The ID stays unused.
- [x] **M9.2 PWA manifest, icons, service worker, update toast, offline** (§6.13)
  - **Files:**
    - `vite.config.ts` (VitePWA), `public/pwa-icon.svg` (per §6.13 as amended 2026-12-07: a vermilion rounded square with a heavy white "P" whose corner forms a bubble tail), `pwa-assets.config.ts`.
    - `src/features/pwa/UpdateToast.tsx`, `src/components/OfflineState.tsx` (one shared "You're offline" state used by every data screen), offline states in RepoCard, LinkCard and the viewers.
    - `vite/api-dev-plugin.ts` (also serves `api/` under `vite preview` via `configurePreviewServer`, for e2e-pwa).
    - `playwright.pwa.config.ts`, `tests/e2e-pwa/pwa.spec.ts`, tests.
    - Deps: vite-plugin-pwa, workbox-window, @vite-pwa/assets-generator.
  - **Behavior:**
    - Manifest exactly per the §6.13 table. `registerType: 'prompt'`.
    - Precache: the shell, fonts and `theme-boot.js`, excluding `mockServiceWorker.js`.
    - `/api/github/*`: StaleWhileRevalidate, 10 minutes. **`/api/data/*` and `/api/auth/*`: NetworkOnly** (never cached, §6.13).
    - **Navigations to `/api/` must reach the server** (was `navigateFallbackDenylist`; since 2026-12-15 the network-first navigation rule skips `/api/` and there is no NavigationRoute): the GitHub and Google callbacks are page navigations to `/api/auth/callback/*` and must reach the server, not the app shell (MS, 2026-12-10). Test it in e2e-pwa.
    - **UpdateToast:** "A new version is ready" with **Reload**.
    - **Offline (§6.13, 2026-12-04):** `useOnline()` comes from `src/data/online.ts` (M2.10). The shell opens; data screens render `OfflineState` instead of stale data; actions that change data show the "You're offline" toast; drafts stay. Previews show "You're offline", plus the stored snapshot when there is one.
    - **Scripts:**
      - `preview:e2e`: `vite build && vite preview --mode e2e --port 4174 --strictPort`, without MSW, with the api bridge against the local e2e database.
      - `e2e:pwa`: the PWA Playwright config (reuses the M2.11 global setup).
      - `verify` now also runs `e2e:pwa`.
  - **Tests:**
    - e2e-pwa:
      - The manifest has `name` "PromptPit", `display` "standalone" and `theme_color` "#2340D8".
      - The service worker registers.
      - After the first load, going offline (`context.setOffline(true)`) and reloading still renders the shell and nav, the feed shows the offline state (no posts), and Post shows the offline toast.
      - No `/api/data/` or `/api/auth/` response is in Cache Storage.
    - Unit: Reload calls `updateServiceWorker(true)`; `OfflineState` renders in en and he.
- [x] **M9.3 Install UX** (§6.13)
  - **Files:** `src/features/pwa/{platform.ts,useInstallPrompt.ts,InstallBanner.tsx,IosInstallSheet.tsx}`, the completed `InstallSection.tsx`, tests.
  - **Produces:**
    ```ts
    export function detectPlatform(ua: string, opts: { maxTouchPoints: number }): 'ios' | 'android' | 'desktop'   // iPadOS desktop UA + touch → 'ios'
    export function isStandalone(): boolean
    export function useInstallPrompt(): { canPrompt: boolean; prompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> }
    ```
    - **InstallBanner:** shown when `canPrompt`, visits ≥ 2 and not dismissed. `visits` increments once per app start.
    - **IosInstallSheet:** shown once, on iOS when not standalone and not dismissed.
    - **InstallSection:** per-platform steps, plus an Install button when `canPrompt` (Storage used from M8.2 stays).
    - No persistent-storage request: the device keeps only prefs and drafts (§6.13, 2026-12-04).
  - **Tests:**
    - `detectPlatform`: an iPhone Safari UA → `ios`; an iPad desktop-class UA with 5 touch points → `ios`; Android Chrome → `android`.
    - The banner is hidden on the first visit, shown on the second, and never shown after dismissal.
    - The iOS sheet is hidden when standalone.
- [x] **M9.4 Accessibility, performance, bundle budget** (§10.1, §10.2)
  - **Files:** `tests/e2e/a11y.spec.ts` (dep @axe-core/playwright), `scripts/check-bundle.mjs` (`npm run size`, added to `verify`), lazy route and overlay imports, explicit image dimensions, and audit fixes.
  - **Behavior:**
    - Lazy-loaded: CodeViewer + Shiki, LiveViewer, and the auth screens (signed-in users never load them).
    - **Size budget:** the JS the feed route loads must be ≤ 225 KB gzip, or `size` fails (owner decision 2026-12-12, SPEC §13.1; was 200 KB).
    - **Lighthouse:** one mobile run against `preview:e2e`, recorded in the Notes. Targets: Performance ≥ 90, Accessibility ≥ 95, Best Practices ≥ 95, installable. Check free RAM first; if it's under 1.5 GB, skip the run and tell the owner.
  - **Tests:**
    - axe finds no serious or critical violations on: welcome, create account, onboarding, feed, post detail, People, profile, Alerts, Settings, the composer and the code viewer, each in `en` and `he`, light and dark.
    - On the phone, the nav items and post actions measure at least 44×44 px.
    - `npm run size` passes.
  - Notes (2026-12-12): Lighthouse 13.8.0, one mobile run of the signed-in feed against the production server (`node server/index.ts`, e2e database, port 4174), reports in `.superpowers/sdd/PLAN/lighthouse/`. This machine's benchmarkIndex is about 360, so the default 4x CPU slowdown counts the slow CPU twice. Default settings: Performance 36, Accessibility 100, Best Practices 96 (TBT 3.7 s, LCP 9.7 s). CPU slowdown 1x: Performance 61, Accessibility 100, Best Practices 96 (TBT 400 ms, LCP 7.8 s, CLS 0.075). Lighthouse 13 has no PWA category; installability is covered by `tests/e2e-pwa/`. Accessibility and Best Practices meet the targets; Performance does not. The LCP element (a prompt in the first post) waits for get-session, then /me, then /feed in sequence, and the idle menu prefetches compete with the feed request. After the fixes (5a254e9, 72710d9): the idle prefetches and the side-column reads wait for the first feed page; a device with the `pp.signedIn` hint sends /me and the first feed page together with get-session (`tests/e2e/first-load.spec.ts`); a first visit has no hint and stays serial (an HttpOnly cookie cannot be read). Rerun, first visit: Performance 70 at CPU 1x (benchmarkIndex ~570), 49 at the default 4x; Accessibility 100; Best Practices 96; LCP 6.4 s. **Performance stays below the 90 target** on this machine; rerun on a faster machine or against the Render deploy. `npm run size`: 220.1 KB of 225 KB.
- [x] **M9.5 Security headers and secret check** (§8.5, §10.4)
  - **Changed 2026-12-11 (RD):** the headers live in `server/headers.ts` (`securityHeaders()`), not `vercel.json`; SEC.3 values moved there in RD.3.
  - **Files:** `server/headers.ts` (`securityHeaders()`, the CSP tuning; it exists since RD.3), `scripts/check-secrets.mjs` (added to `verify` after `build`), test.
  - **Produces:**
    - Rewrite (already there from M10.1): `{ "source": "/((?!api/).*)", "destination": "/index.html" }`.
    - Headers on `/(.*)`:
      - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; frame-src https:; connect-src 'self'; font-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`
      - `Referrer-Policy: strict-origin-when-cross-origin`
      - `X-Content-Type-Options: nosniff`
      - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
    - `check-secrets.mjs` fails if `dist/` contains any of the names `GITHUB_TOKEN`, `DATABASE_URL`, `BETTER_AUTH_SECRET`, `INVITE_CODE`, `ADMIN_EMAILS`; the value of any of those set in `process.env` (non-empty); `ghp_` / `github_pat_` patterns; a `postgres://` or `postgresql://` URL; or the string `/api/data/dev/` (M2.12).
    - **Also the four sign-in names** (MS, 2026-12-10): `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and their values when set.
  - **Tests:** `check-secrets` fails on temp dirs containing `github_pat_abc`, `postgres://u:p@h/db` or `/api/data/dev/act-as`, and passes on a clean one.

## M10: Deploy
**Superseded in part 2026-12-11 by RD (Render + Neon):** the Vercel steps below (checkpoint 1–5, M10.1 `vercel.json`, M10.2 `vercel deploy`) are replaced by RD.4 and RD.5. The README contents and the GitHub/Google owner setup of M10.1 still apply, on the Render origin.
**Ordering (changed 2026-12-04, §11):** M10.1 and M10.2 run **right after M3** (before M4), because a shared app is only useful online. After each later milestone the orchestrator redeploys with the owner's go. M10.3 runs last, after M9.
**Owner checkpoint (before M10.2):** list the steps and deploy only after the owner says go. Secrets never pass through chat; the owner sets every variable themselves.
  1. At neon.tech, create a free project in the same region as the Render service (default Frankfurt). Copy the **pooled** and the **direct** connection strings.
  2. Put the production values in `.env.production.local` (never in `.env`, which Vite and the dev bridge load in every mode): `DATABASE_URL_UNPOOLED` (direct) and the other variables. Rename any production `.env` to this name.
  3. Run the first migration and seed against Neon from the owner's terminal: `! npm run db:migrate -- --remote`, then `! npm run db:seed -- --remote` (each prints only the host). Re-run `db:migrate -- --remote` after any later schema change, before that deploy.
  4. At render.com, create a **Blueprint** from the repo (`render.yaml`: one free web service, branch `phase-1`). Enter each variable in the dashboard (values never go in git): `DATABASE_URL` = the **pooled** string, `BETTER_AUTH_URL` = `https://<service>.onrender.com` (exactly the live origin), a fresh `BETTER_AUTH_SECRET` (e.g. from `openssl rand -base64 32`), `INVITE_CODE`, `ADMIN_EMAILS` (the owner's own email), `GITHUB_TOKEN` once it exists (M6), and the GitHub and Google client values if used.
  5. Register the OAuth callbacks on the live origin: `https://<service>.onrender.com/api/auth/callback/github` (the live GitHub OAuth app) and `.../callback/google` (added to the Google client).
  6. The free service sleeps when idle: the first visit after a quiet period takes up to a minute. Render has no preview environments in this setup, so only the production URL is for classmates.
**Done when:** the Render production deploy runs against Neon with the §8.6 variables; an account can be created with the invite code and its content is visible from a second device; after M9 it has been smoke-tested installed on a real Android phone and iPhone; the README for classmates exists.

- [ ] **M10.1 Deployment config and README** (§8.8; runs after M3)
  - **Files:** `package.json` (`"engines": { "node": "22.x" }`), `vercel.json` (M2.6 created it with the `/api/data/:path*` rewrite and the SPA rewrite `{ "source": "/((?!api/).*)", "destination": "/index.html" }`; M9.5 adds headers), `.env.example` (every §8.6 variable, no values), `README.md`.
  - **README contents:**
    - what PromptPit is: a shared app for the cohort, with seeded demo people and posts alongside real ones
    - how to join: the production URL plus the invite code from the course admin; forgotten passwords go to the admin
    - installing on Android and iPhone
    - what Phase 2 adds (§12)
    - signing in with GitHub or Google: the cohort code is entered on Create account first
    - local development: Docker Desktop, `npm run db:up`, `npm run db:reset`, `npm run dev`, the local invite code `local-invite`, demo tools in local development only, `GITHUB_TOKEN` optional; never point local development at the shared database
  - **Check:** `npm run verify` green; `npm run build` output contains no secret names or `postgres://` (until M9.5 automates it, a grep recorded in the report). The names include the four GitHub and Google client variables.
  - **Owner setup for GitHub and Google sign-in** (MS, 2026-12-10; the owner does this, values never pass through chat; list these steps in the checkpoint message). `<origin>` is `http://localhost:5173` locally and the production URL live, with no trailing slash.
    1. GitHub (Settings, Developer settings, OAuth Apps): **two OAuth apps**, one local and one live, because each takes one callback. Callback URL `<origin>/api/auth/callback/github`.
    2. Google (Cloud console): **one OAuth client** (web application) with **both** redirect URIs, `<origin>/api/auth/callback/google` for local and for live.
    3. Google consent screen: **published** (in testing mode only listed people can sign in).
    4. Set the four values, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: in `.env.local` (the local GitHub app) and in Vercel **Production** (the live GitHub app). A provider with a missing value simply shows no button.
    5. `BETTER_AUTH_URL` in Vercel must equal the live origin exactly, or the providers refuse the callback.
    6. Then one real sign-up (with the invite code) and one sign-in per provider, locally and after the deploy; later also in the installed phone app (M10.3). Google refuses sign-in inside some in-app browsers; email + password is the way in there.
- [ ] **M10.2 First deploy and smoke test** (§8.8; runs after M10.1)
  1. The owner completes the checkpoint steps above.
  2. `vercel deploy --prod` after the owner says go.
  3. ui-verifier on the production URL: create an account with the invite code (a throwaway email the owner chooses), onboarding, the feed with seed posts, compose each post type, sign out and in, Hebrew. Check that a request without a session to `/api/data/feed` gets 401 and that `/api/data/dev/reset` gets 404.
  4. The owner opens the URL on a second device, signs in to the same account and sees the post.
  5. Record the results in Notes, then continue with M4.
- [ ] **M10.3 Final redeploy and device test** (§8.8; runs after M9)
  1. Run `db:migrate -- --remote` if the schema changed, then `vercel deploy --prod` after the owner says go.
  2. ui-verifier on the production URL: feed, compose, code viewer, live viewer, Hebrew, and the CSP headers present.
  3. The owner installs on Android and iPhone and reports back.
  4. Record the results in the Notes and send the final report (PROMPT.md "Phase 1 is done when").

---

## Notes and deviations

- **2026-12-09 Network layout** (owner decision, `docs/design/NETWORK.md`): SPEC amended (§6.1, §6.3, §6.4.3, §6.5.3, §6.7, §6.9, §7.4, §13.1), CLAUDE.md and ui-verifier point to NETWORK.md and network.html, the design skill was replaced, and plan milestone MN was added after CP. The Shelves tasks (CP.2 top bar items, CP.3 prompt card and post row, M3.5) are superseded; M5.3 returns as the side columns (MN.3). Colour tokens, the Ring P logo and the icons are untouched.
_(The orchestrator appends dated entries here: deviations from the spec, skipped review nits, Lighthouse numbers, owner decisions.)_

- **2026-11-29 Plan approval.** The owner said "start the build from PROMPT.md"; taken as approval of this plan.
- **2026-11-29 M0 versions** (npm, verified by research): vite 8.4.0, @vitejs/plugin-react 6.3.0, typescript 7.0.2, tailwindcss 4.3.5, shadcn 4.23.1, react 19.3.1, react-router 8.5.3, vitest 5.1.2, @playwright/test 1.65.1, msw 3.0.8, i18next 27.2.10, react-i18next 18.0.3, @tanstack/react-query 5.108.4, dexie 4.4.7, zod 4.6.7, lucide-react 1.84.0, simple-icons 16.39.0. jsdom resolved to 29.1.1 (peer range), not 31.
- **2026-11-29 M0 tooling facts for later tasks:**
  - Lint is oxlint (template default). typescript-eslint does not support TS 7 (no compiler API until 7.1), so there is no typed ESLint. The §8.3 Dexie boundary is enforced by the M2.2 architecture test.
  - shadcn CLI 4 now defaults to **Base UI** primitives (§13.3: current default). Init was `-t vite -b base -p nova --rtl`. It installed `@fontsource-variable/geist`, `tw-animate-css` and `cn`, and wrote a neutral theme into `src/index.css`. **M1.1 removes Geist and replaces the theme entirely** (§7.1).
  - Fontsource 5.3: `@fontsource-variable/archivo/wdth.css` (family "Archivo Variable", stretch 62–125%), `@fontsource-variable/heebo` ("Heebo Variable"), `@fontsource-variable/red-hat-mono` ("Red Hat Mono Variable"). There are no per-subset CSS files. To ship only Latin + Hebrew (§7.2), M1.1 writes its own `@font-face` rules pointing at the `files/*-latin-*` and `files/heebo-hebrew-*` woff2 files inside the packages.
  - MSW 3: handlers import from `msw/http`; `listen({ onUnhandledFrame: 'error' })` (renamed from onUnhandledRequest).
  - `tsconfig.node.json` (api, shared, vite, tests, root configs) uses `module: nodenext`, so relative imports there need `.ts` extensions. `shared/` is included in both tsconfigs.
  - The smoke unit test is `src/app/smoke.test.tsx` and imports `@/App` (a placeholder until M1.4).
- **2026-11-29 M0.3:** Playwright MCP was already configured at user scope and connected, so the project-scope `claude mcp add` (PROMPT.md Step 3.8b) was skipped. The custom agents loaded without a restart.
- **2026-11-29 Owner request: dependency supply-chain check.** All 404 installed packages come from registry.npmjs.org with sha512 hashes and valid registry signatures (149 also have provenance attestations), and `npm audit` found 0 vulnerabilities. The 37 direct dependencies were vetted against their official repos. This is now enforced by `npm run deps:check` (part of `verify`), the `dependency-check` skill, and a proposed PostToolUse(Bash) hook (`scripts/deps-hook.mjs`). **Every task that adds a dependency must pass `deps:check` and record the vetted package in `scripts/deps-policy.json`.**
- **2026-11-29 Owner approvals (M0.3):** `.claude/settings.json` approved as in PROMPT.md Step 3.8a, plus a second PostToolUse hook (`Bash` → `scripts/deps-hook.mjs`). Both hooks were confirmed live in-session without a restart. The owner also asked for `.npmrc` with `ignore-scripts=true`: no package runs install scripts, and `deps:check` fails if the setting is lost. A clean `npm ci` + `npm run verify` passed with it. **If a future dependency needs its install script, ask the owner; don't disable the setting.**
- **2026-11-29 M1 review decisions:**
  - **Hebrew copy style:** impersonal/infinitive phrasing ("אפשר לחזור לפיד") so the UI never picks a grammatical gender for the reader; noun-form buttons (שמירה, ביטול, מחיקה). Nav "Post" is "פוסט חדש"; the composer submit stays "פרסום" → "פורסם". Theme setting is "ערכת נושא".
  - **Language detection (§9):** the browser's *top* supported language wins (`['en-US','he']` → en). The Interfaces comment "first entry starting 'he'" is read as "first supported entry".
  - **Theme boot:** `public/theme-boot.js` (render-blocking, same-origin; no inline script because of the M9.5 CSP) applies `.dark` before first paint. M9.2 must precache it.
  - **Tokens added in M1.3:** `--signal-foreground`, `--plate`, `--plate-foreground` (fixed across themes). Tailwind `muted` is the tarmac *text* colour, so muted surfaces use `bg-line/50`, `bg-line` or `bg-panel`, never `bg-muted` as a surface. `bg-muted` is allowed only as a ≥3:1 foreground indicator (e.g. the Switch thumb).
  - **Sheet** `side` is `start | end | top | bottom` (RTL-aware). **Drawer** swipe directions are physical in Base UI; a start/end drawer (M6.6 file tree on phones) must pick `swipeDirection` from the active language.
  - `src/test/setup.ts` also stubs `Element.getAnimations` (Base UI scroll area). M1.4 must mount `<Toaster>` in providers.
  - **Dev gallery strings:** `src/app/dev/` (dev-only, not in the production bundle) may use literal English labels. This is an orchestrator decision, not a §9 exception: everything rendered by shared components still goes through i18n.
  - **Active pill text** is `text-panel` (white in light, near-black in dark) rather than literal white, because dark ink is near-white. ScrollArea thumb and Switch track use `bg-line`; the Switch thumb uses `bg-muted` as an indicator.
  - **M1.4 shell choices:**
    - One navigation is mounted per breakpoint (`useBreakpoint` via matchMedia), not CSS-hidden copies.
    - Profile nav goes to `/u/me` until M2 provides the session user. The current-user avatar links to `/settings` on phone/tablet; on desktop it's the name block at the foot of the side nav.
    - `/invite` and `/onboarding` also use AuthLayout.
    - `/compose` loaded directly on ≥640 px renders the page; M3.6 decides whether to redirect it to the overlay.
    - The overlay history marker is `location.state.ppOverlayPushed`.
    - Hebrew for "cohort" is "מחזור".
- **2026-11-29 M1.1 and M1.2 passed review** (round 3). Skipped nits, recorded for later:
  - The Hebrew title rule `[data-slot$="-title"]` also matches `popover-title` and any future `*-title` slot (they get weight 800 in Hebrew); list slots explicitly if that becomes unwanted. Being unlayered, no utility can change a Hebrew h1–h4 weight (intended).
  - `theme-boot.test.ts` copies `systemPrefersDark()` instead of importing it, and has no row for an explicit stored theme with matchMedia missing.
  - No test counts `languageChanged` listeners after a retry; a retry or HMR re-registers `initReactI18next` (harmless).
- **2026-12-03 M1.3 closed after 3 review rounds with OPEN findings (raise at the M1 checkpoint; recommended fix before M3):**
  - **Hit areas under 44 px (§10.1).** `::after` insets resolve from the padding box, so borders shrink the area: sonner close 42×42; Button `sm`/`icon-sm` 41; InputGroupButton `xs`/`icon-xs`/`icon-sm` 41; Switch 40 tall; Toggle `outline`+`sm` 42; sonner action button only label+8 px wide. Fix: one shared `@utility` hit area (centred `::after` with `min-width`/`min-height: 44px`), applied to every small control.
  - **Tests that pass when wrong:** `gallery-a11y.spec.ts` hit-area check uses the border-box height and never checks width (use `clientWidth`/`clientHeight` minus insets, assert both ≥44); `a11y-classes.test.tsx` repeats the wrong arithmetic; the contrast helper drops alpha and silently falls back to black (blend over the background, assert opaque backgrounds, use a sentinel fillStyle); the ConfirmDialog backdrop-while-pending test needs a control case proving a backdrop click dismisses when not pending.
  - Nits: sonner region-label test should match exactly; Post focus outline also checked against `--panel`; the redundant aria-disabled class test can be merged.
- **2026-12-03 M1.4 passed review** (round 3). Skipped nits: the replace-path scroll assertion in shell.spec should use `expect.poll`; the RootLayout comment gives the wrong reason for `useFocusMainOnNavigate` living there (the real reason is that its ref survives layout switches); NavItem applies the alerts-unread name to any badge (only Alerts has one); the phone /compose Close has unit tests only (add an e2e in M3.6).
- **2026-12-03 Owner decision at the M1 checkpoint:** the owner wants to feel the experience with dummy data and chose the real seed path (M2 data layer + seed world, then M3 feed/cards/composer) over a throwaway static preview. This is taken as approval of the M1 look from the gallery and shell screenshots (`.verify/M1/`). The hands-on experience comes at the M3 checkpoint.
- **2026-12-03 Added task M1.5 (hit-area utility and measurement fix):** it closes the open M1.3 findings before M2/M3 build on these components.
- **2026-12-03 M1 code review** (`/code-review medium c066d4a..HEAD`): 1 important + 5 nits.
  - The important finding (main.tsx renders only in `initI18n().then`, so an init failure leaves a blank page) is fixed in M1.5. The nits on double `initReactI18next` registration on retry and on theme sync across tabs (`storage` event) are also fixed in M1.5.
  - The dev gallery's literal English is now an explicit exception in CLAUDE.md.
  - **For M3.6:** on tablet/desktop the Post nav button opens the compose overlay even when already on `/compose` and never shows as active there; redirect `/compose` to the overlay at ≥640 px or skip `open()` on `/compose`.
  - **Known limitation:** overlay params (`view/post/type/path/i`, binding interface) can collide with a page's own query params of the same names; namespace them if a page ever needs those names.
- **2026-12-03 Flaky unit test, root cause (58cdcd9):** in `overlay.test.tsx`, tests waited on `router.state.location` and then read the hook's output via a ref set in `useEffect`. The router store updates before React commits, so the read could be stale (reproduced 1 in ~45 idle runs). Fixed by waiting on the hook's own output. **Testing rule for later tasks:** assert on what the component or hook exposes after `waitFor`, never on a ref updated in an effect right after an external store changes. A possible second cause (a lazy chunk near the 5 s default) is handled in M1.5 round 2 by preloading.
- **2026-12-03 Character counting (orchestrator decision, §6.4.1, §13.2):** text limits count Unicode code points via one helper, `charCount(s) = Array.from(s).length`, in `src/data/limits.ts`. Schemas use it, and **the M3 composer counters must use the same helper**, so the counter and validation never disagree. (zod `.max` counts UTF-16 units, which double-counts emoji. Hebrew is unaffected either way.)
- **2026-12-03 Profile clearing:** `githubUsername` and `website` accept `''`, meaning "remove it" (Settings → Profile, §6.9).
- **2026-12-04 M1.5 passed review** (round 3).
  - **Accepted deviation (§10.1):** inside an InputGroup addon, adjacent 24 px buttons have a 34 px pitch (`gap-2.5`). Their 44 px hit areas touch but never cover a neighbour, and a tap in the 10 px strip between them may land on either. Prefer one button per addon, or `icon-sm` buttons, in real UI.
  - **Pending small fix (next implementer run):** `InitFailureFallback.tsx` needs a JSX space between the en and he heading spans and around the aria-hidden slash in the Reload button, so text doesn't run together without CSS and the button gets a clean accessible name.
  - Skipped nits: the adapted bootstrap real-component test could also assert a translated `t()` string; a comment in input-group.tsx has a broken line.
- **2026-12-03 M1 gate:** `npm run verify` exit 0: typecheck, lint (warnings only: shadcn only-export-components, theme-boot unused catch params), unit 158/158, deps:check 9/9, e2e green, build OK. Initial JS 488.7 kB raw / **156.0 kB gzip** (budget ≈200); ComposeOverlay lazy 17.5 kB gzip.
- **2026-11-29 M0 done.** `npm run verify` passed: typecheck, lint (1 warning, shadcn `button.tsx` only-export-components), unit 1/1, deps:check 9/9, e2e 2/2 (phone, desktop), build.
- **2026-12-04 Plan revised for the shared database** (owner-approved design `docs/superpowers/specs/2026-12-04-shared-database-design.md`; SPEC amended in §1–§4, §6, §8, §10–§13).
  - **M2 rewritten** as M2.3–M2.12 (Docker Postgres and test harness; shared domain and rules; schema, seed, unseed; route plumbing and dev bridge; auth server; posts/comments/likes routes; users/friends/notifications/prefs routes; HTTP client layer; auth screens and e2e harness; dev-only demo tools). M2.1 and M2.2 stay unticked pending review; their superseded parts are noted under each task.
  - **Moved:** the dev bridge and `api/_lib/http.ts` from M6.1 to M2.6 (data and auth routes need them first); the §6.2 screens from M9.1 to M2.11; the first deploy (M10.1–M10.2) to right after M3, with M10.3 as the final redeploy and device test.
  - **M1.4 fixture note superseded:** the e2e fixture no longer presets `pp.session`; M2.11 adds the `account` option and storage states from real sign-ups.
  - **Planning calls made without the owner (correct them at review if wanted):** `pg` (node-postgres) as the driver everywhere, with Neon's serverless driver as the researched fallback; one catch-all function for all data routes (keeps the Vercel function count low); likes as idempotent PUT/DELETE; `refreshRepoRef` applies only the snapshot until M6.3 resolves live URLs on the server; proxy routes cached `private, max-age` instead of CDN `s-maxage`, because they're session-gated; invite code trimmed and not case-sensitive; local default invite code `local-invite`; `BETTER_AUTH_URL` added to the variables; no seeded admin, and seeded people have no GitHub usernames (initials avatars); handle rules (3–30 lowercase letters, digits and single hyphens, reserved words) and onboarding editing the handle; rate limits (sign-in 5/min per IP, sign-up 5/hour, posts 10 and comments 30 per 10 minutes); polling every 30 s while visible; 15 s request timeout with one retry for reads; no `navigator.storage.persist()` request; Replay sign-in flow dropped from demo tools.
- **2026-12-04 M2.2 passed review** (99fc154). Carried forward:
  - **To M2.4** (it extends `src/architecture.test.ts` with the `shared/` glob):
    - Dexie pattern `/['"]dexie(?:-react-hooks)?(?:\/[^'"]*)?['"]|\bindexedDB\b/`, with negative tests for bare and subpath imports and `vi.mock('dexie')`.
    - Hex pattern `/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/`, with a test that it doesn't flag anchor hrefs such as `#add` (exclude `href="#…"`).
    - The scan guard also asserts `app/providers.tsx` is present.
  - **To M2.10:** an architecture rule that `create*DataLayer(` appears only under `src/data/` and in `*.test.*`. The stub `MethodKeys` must not be reused for `DemoRepo.enabled`.
  - Skipped nits (moot after M2.10 deletes Dexie): the db-not-opened assertion, and a ts-expect-error completeness test. The bootstrap heading-space assertion is optional.
- **2026-12-04 M2.1 closed after 3 review rounds** (1aef445; `npm run check` 277/277). **Carried into M2.4's checklist** (M2.4 moves the schemas to `shared/domain/`):
  - `RepoRef.url` must equal `https://github.com/<owner>/<name>`: a `superRefine` on the object checks that the port is empty, there is no query or hash, and the pathname (trailing slash removed, case-insensitive) is `/${owner}/${name}`. The error is `{ path: ['url'], message: 'invalid_url' }`. Tests: mismatched owner or name, a port and a query are rejected; a different letter case is accepted.
  - Pin the stable codes in tests: `invalid_github_username` on `['githubUsername']`, and repo-url `invalid_url` on `['repo','url']`.
  - Trim `bio` (`'  '` becomes `''`, `' hi '` becomes `'hi'`).
  - Nits: decide whether `RepoRef.owner` reuses `GITHUB_LOGIN` (and comment why if it doesn't); embed hosts reject a non-empty port; consider rejecting bidi and zero-width characters in displayed URLs.
- **2026-12-04 M2.3 research and decisions** (bd62389, 59f62b8):
  - **Postgres:** major 18 (Neon's default for new projects); local image `postgres:18-alpine`, 512 MB cap.
  - **Driver:** `pg` 8.23 with Neon's pooled `DATABASE_URL` (PgBouncer, transaction mode). This is Neon's recommended path on Vercel. App code avoids `SET`/`RESET`, `LISTEN`/`NOTIFY`, SQL-level `PREPARE` and session advisory locks; migrations use `DATABASE_URL_UNPOOLED`. Create and release clients per request. `attachDatabasePool` is optional, revisit at M10.1.
  - **ORM:** drizzle-orm 0.45.4 plus drizzle-kit 0.31.11, the stable pair Better Auth supports. **drizzle-kit works on TypeScript 7.0.2.** The owner approved esbuild install scripts (they never run because of `ignore-scripts`). An npm `overrides` entry moves `@esbuild-kit/core-utils` to esbuild `~0.25.12` (fixes GHSA-67mh-4wv8-2f99).
  - **Migration path for later tasks:** edit `api/_db/schema.ts` → `npm run db:generate` → review the SQL → `npm run db:migrate`. Our own runner (`_migrations` with a content hash, an advisory lock, one transaction) applies the files; the drizzle-orm migrator is not used. `generate.test.ts` fails if the schema and the migrations drift apart.
  - **Owner approved deny rules** in `.claude/settings.json`, so agents can't run `npm run db:* -- --remote` or `node scripts/db-*` directly.
- **2026-12-04 Database test conventions (from M2.3; binding for M2.5 onward):**
  - Tests that need Postgres are named `*.db.test.ts` and run in the Vitest `db` project (Docker required). Everything else stays in `server` or `web` and must run without Docker. This changes test file names listed in later tasks: append `.db` wherever a test touches the database.
  - **One database per test file:** `createTestDb()` in `beforeAll`; reset state between tests with the `resetTestDb` helper (TRUNCATE every public table except `_migrations`, `RESTART IDENTITY CASCADE`) in `beforeEach`. Never create a database per test (each create/drop forces a checkpoint and costs seconds). `createTestDb({ migrated: false })` gives an empty database for migration tests.
  - The migration runner applies everything in one transaction. Files may not contain `BEGIN`/`COMMIT`; use `SET LOCAL`. `CREATE INDEX CONCURRENTLY`, `VACUUM`, and `ALTER TYPE … ADD VALUE` followed by use of the new value are not supported yet.
  - The local container runs with `fsync=off`, `synchronous_commit=off` and `full_page_writes=off` (set in `docker-compose.yml` by the 2026-12-04 fix round; the first version of this note was written before the flags existed; local throwaway data only; recover with `docker compose down -v` and re-migrate and re-seed).
- **2026-12-08 Clean pass and Shelves** (owner decision; preview approved with the calls reported: post page follows the text not the fourth mockup figure; 640–1023 px as in the preview; repo tints stay `tintFor`; videos show "<Provider> video" without a stored title; Hebrew strings in the preview are the starting wording). SPEC §6.1, §6.3, §6.4.3, §6.5.3, §6.7, §6.9, §7, §9, §13.1, CLAUDE.md and the ui-verifier amended. New milestone CP; M3.2–M3.5, M4.1, M4.2, M5.2 re-planned; M5.3 dropped; MC visual gate superseded by the CP gate.
- **2026-12-08 CP gate passed; milestone CP done** (ui-verifier on `/dev/ui` and the shell at 390/640/820/1280, light/dark, en/he; screenshots `.verify/CP/`). Unchecked: the unread badge in a browser, a desktop-width LargeTile and one without a live URL (check in M3.5).
- **2026-12-08 CP.3 passed** (c9d3192, 9f5555b, a8328cf; full e2e with `--workers=1`: 58 passed, 24 skipped, and the 2 failures were the invalid scroll test, fixed and rerun green). On this machine run e2e with `--workers=1`. CP visual gate (ui-verifier) next.
- **2026-12-09 Post page passed review** (fix round 0c9807d: sandboxed video player, double-submit guards with tests, focus after Play and after deleting a comment, more sanitizer cases, admin deletes another member's comment). Unit/typecheck/build green; post and home e2e green (40 passed); the 2 home "three shelves" desktop tests fail only under memory pressure and pass alone twice (en and he). M4.2 stays open for inline comment edit.
- **2026-12-08 Post page built; M3.2–M3.4 ticked** (888bff4, fdceda1, 7e3174c). Checks run in steps with one worker for memory: server 539, web 659 (after two test fixes), db 353 all pass; typecheck, build; e2e home, post, shell, smoke, auth, gallery green. **Not yet spec-reviewed.** Open: M4.2 inline comment edit; M3.1 only partly done (`src/lib/urls.ts`); initial JS is 258 kB gzip against the ~200 kB budget (M9.4, or earlier). Owner decision: the text-direction rule ignores web addresses.
- **2026-12-08 M2.10 passed review** (3a2758e, fix round bad6cc2 merged; `npm run check` 1424/1424). Blocker fixed: the cache is emptied when the signed-in person changes. Small leftovers for M2.11: `completeOnboarding` lacks the id/epoch guard; comment and friend writes do not cancel feed polls. **CP.3 not ticked** (a8328cf): its full e2e run was stopped by the system for low memory; rerun it and the CP gate. "keeps the scroll position" (shell.spec.ts) failed in that run, cause unconfirmed.
- **2026-12-08 M2.9 and CP.2 passed review** (c257e27 + a8c019b, merged 6658308; 978a931; `npm run check` 1277/1277). CP.2 follow-ups for CP.3: render the unread badge in the top-bar tests (e.g. 99) at 640 px en and he; active ring on the top-bar avatar; simplify `useBreakpoint`; logo click on `/` scrolls to top; drop Avatar size 20.
- **2026-12-08 M2.8 and CP.1 passed review** (bda3128 + d8b47d8; f7f65be, merged a1a576f; `npm run check` 1202/1202; the slow rate-limit test now has a 45 s timeout). CP.1 should-fix items are handed to CP.2.
- **2026-12-07 M2.7 passed review** (75b59dd, 348409c, fix round d7eb2a7; `npm run check` 1024/1024). Fixed: sign-up name validated like displayName (and `image` refused); rate limits sign-up 30/hour/IP and sign-in 20/min/IP plus 5 failed sign-ins per 15 min per email (orchestrator call; owner may override); trimmed get-session body; `requireMember` for data routes from M2.8 on; admin cannot reset their own password; data router uses `trustedOriginsFor`; no secrets in logs on the concurrent sign-up path.
- **2026-12-07 M2.6 passed review** (3c8f5da, fix round 1d38a21; `npm run check` 923/923). Fixed: HEAD on data routes, single decoding of params in both URL shapes, the dev bridge now refuses non-local hosts (DNS rebinding; probed: `Host: evil.com` → 403), `.`/`..` segments → 404, the first `__path` wins, 204/304 with no body. **Open for M10.2:** whether Vercel passes the original or the rewritten URL, and which `__path` it sends.
- **2026-12-07 MR.3 and MR.4 passed review; milestone MR done.** MR.3 (62b0b21, fix round 3f28fe2) and MR.4 (40aae8a, fix round 5869afa) were built in parallel, MR.4 in a git worktree, and merged in 5da3e69. Gate: `npm run verify` exit 0 (unit 807/807 in 52 files, deps:check green, e2e 50 passed / 20 skipped, build OK); ui-verifier PASS on `/dev/ui`, `/`, `/people`, `/alerts`, `/settings` at 390 and 1280 px, light/dark, en/he, plus 1024 px, compose on phone and desktop, and focus (screenshots in `.verify/MR/`). **For M3.3/M4.1 (actions row):** the 20 px stacked liker avatars read cramped (initials overlap, tiny text); in the real row prefer 22-24 px with a 2 px `--bg` ring and at most three, as the mockup does.
- **2026-12-07 MR.2 passed review** (13273c8, fix round fff4570; `npm run check` 735/735, build OK, e2e gallery-a11y + shell green). Should-fix fixed: `cn` is configured with the type roles, radii and shadow (import it only from `@/lib/utils`), so `text-<role>` and `text-<colour>` no longer cancel each other.
- **2026-12-07 MR.1 passed review** (f5e0209, fix round 2ac40da; `npm run check` 678/678, `npm run build` and `deps:check` green). Should-fix items fixed: the removed-token pattern now really matches (shared in `shared/design/removed-tokens.ts`, with catch tests), and the `web` project reads `.css?raw` so the architecture CSS scan is no longer empty (guarded). Owner chose light `--unread` #FEF4F0.
- **2026-12-07 Visual direction changed to Show and Tell** (owner decision; `docs/design/SHOW-AND-TELL.md`, mockups `docs/design/show-and-tell.html`). SPEC §7 replaced; §3.3, §6.1, §6.3, §6.4.3, §6.9, §6.10, §6.13 and §13.1 amended; CLAUDE.md, PROMPT.md and the ui-verifier updated. New milestone **MR** (MR.1–MR.4) runs next, before M2.6, and before M2.11 and M3. M1 tasks stay ticked: MR re-skins what they built. Later UI tasks (M2.11, M3–M9) follow §7 as amended: the post card has no container, the prompt is a vermilion bubble, avatars are round, the phone has four tabs plus the floating New post button, and the feed has no composer row. **Owner answers to SHOW-AND-TELL.md §9 (2026-12-07):** all recommendations accepted (SPEC §13.1 lists them). Both live rows are kept: the feed's Live this week (M3.5) and the profile's Live apps (M5.2) share one tile component; the MR.4 gallery shows a static tile row.
- **2026-12-07 M2.5 passed review** (3eee7ed, fix round bbfd03c; `npm run check` 609/609). Should-fix items fixed: seed inserts target their primary keys (a clashing handle or email now fails the seed instead of leaving an orphan user), and `notifications.updated_at` no longer moves when an alert is marked read. `SEED_VERSION` stays 2: nothing is deployed yet, so no seeded database needs to be treated as outdated.
- **2026-12-04 M2.3 and M2.4 passed review** (fix round b9fb382, 6e0c786; `npm run check` 517/517 after recreating the container, which now reports `fsync`, `synchronous_commit` and `full_page_writes` off). M2.4 passed with nits only, all fixed. M2.3's should-fix items (fsync never applied, unguarded `server` project, a racy marker test, `getDb()` falling back to the dev database) are fixed. Skipped: the hex rule still flags `href={'#x'}` and `to="/x#y"`; widen it if that ever bites.
- **2026-12-04 M2.3 and M2.4 review fix round:**
  - **Binding conventions (M2.5 onward):** `getDb()` (`api/_db/client.ts`) throws under Vitest, because with no `DATABASE_URL` it would fall back to the developer's `promptpit` database. Route and handler code must accept an injected `Db` (a parameter or a factory argument), and tests pass the handle from `createTestDb()`; only the thin `api/*.ts` entry point calls `getDb()`. This binds M2.7 and later tasks. The `server` project's setup (`api/_test/setup.ts`) now runs `guardTestEnv()` too, so the non-Docker tests also refuse a non-local `DATABASE_URL` and run without `VERCEL` and `PP_ALLOW_REMOTE_DB`. A test that needs no database must not be named `scripts/db-*.test.ts` (that glob is the `db` project): `scripts/db-target.test.ts` is now `scripts/migrate-target.test.ts`.
  - **M2.3:** `docker-compose.yml` really sets `fsync=off`, `synchronous_commit=off` and `full_page_writes=off` (recreate the container to pick it up); the migration pool has `connectionTimeoutMillis: 10_000`; the bad-file-name cases of the migration runner are database-free tests in `api/_db/migrate.test.ts`; the harness tests hold a run marker for fake runs that must survive a concurrent run's sweep, and wait for a released marker session to disappear before the follow-up sweep; `src/architecture.test.ts` bans `api/`, `pg`, `drizzle-orm` and the server secrets (`GITHUB_TOKEN`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `BETTER_AUTH_SECRET`, `DEV_AUTH_SECRET`) from `src/`.
  - **M2.4:** feed cursors validate the timestamp with calendar arithmetic (V8's `Date.parse` rolls `2026-02-30` over, Postgres rejects it); `RepoRef.url` is stored as `https://github.com/<owner>/<name>` (`www.`, a trailing slash and the host's case are dropped; the case of owner and name comes from those two fields, not from the typed url); `repo`, `repo.snapshot` and the link preview are strict objects (nothing relied on stripping); regex classes use `\u` escapes and `\p{M}`, and U+061C (Arabic letter mark) joins the invisible set; `LIMITS.cursorMax` is the one cursor length cap (`feedQuerySchema.before` and `decodeCursor`).
  - **Dropped:** the M2.1 round-3 item "reject empty seed path segments" went away with `MediaRef` in M2.4 (there are no uploads or media paths left to validate).
- **2026-12-07 M2.5 notes (schema, seed, unseed; not ticked):**
  - **Better Auth tables** (researched against 1.7.30, `packages/core/src/db/get-tables.ts` and `plugins/admin/schema.ts` at tag v1.7.30): `user` (`id`, `name`, `email` unique, `email_verified`, `image`, `created_at`, `updated_at`, plus admin(): `role`, `banned`, `ban_reason`, `ban_expires`), `session` (`id`, `expires_at`, `token` unique, `created_at`, `updated_at`, `ip_address`, `user_agent`, `user_id` cascade, `impersonated_by`; index on `user_id`), `account` (`id`, `account_id`, `provider_id`, `user_id` cascade, the token columns, `scope`, `password`, timestamps; index on `user_id`), `verification` (`id`, `identifier`, `value`, `expires_at`, timestamps; index on `identifier`), `rate_limit` (`id`, `key` unique, `count`, `last_request` bigint). They are in `api/_db/schema.ts` with camelCase keys = Better Auth field names, snake_case SQL, text ids, timestamptz. `user.role` is nullable with no default; `toUser` maps `'admin'` to admin and anything else (null included) to member, and never exposes the email. **M2.7 does:** `drizzleAdapter(db, { provider: 'pg', schema: { user, session, account, verification, rateLimit } })`, `advanced.database.generateId: () => ulid()`, `rateLimit.storage: 'database'`, `plugins: [admin()]`, then re-checks with the Better Auth CLI. Unverified: drizzle-orm 0.45 compatibility of 1.7.30, an `id` column on `rate_limit`, generated index names. A migration is needed only if the CLI differs.
  - **Migration:** `drizzle/0001_schema_core.sql` (all tables, partial unique indexes, check constraints, FKs with cascade). Descending indexes are written `.desc().nullsFirst()` so they match Postgres' default `DESC` ordering (Drizzle's bare `.desc()` emits `NULLS LAST`, which a plain `ORDER BY ... DESC` cannot use).
  - **Deviations from the table spec:** (1) `user` has no `is_seed` column (it is Better Auth's table); a seed person is a `profiles` row with `is_seed = true`, and `unseed` deletes those users. (2) The `friendships` check is `user_a COLLATE "C" < user_b COLLATE "C"`, so it matches `pairOf`'s byte order whatever the database collation (Neon is glibc). (3) Extra check constraints: `type`, `status` and notification `type` value lists, `profiles.handle = lower(handle)`, `profiles.locale in ('en','he')`, both counters `>= 0`; and an extra index `friendships(user_b)` for lookups by the second person. (4) `SEED_REPOS` entries carry one more field, `ref: RepoRef` (the canonical ref and snapshot a post attaches). (5) No `alert_prefs` rows are seeded: a missing row means all five default to on. (6) `api/_test/schema-compare.ts` quotes the table name (`user` is a reserved word).
  - **Seed repos** (5 unauthenticated `api.github.com/repos/...` calls on 2026-12-07, no token): `mdn/dom-examples` and `mdn/webaudio-examples` (`pages`: `has_pages=true`, `https://mdn.github.io/...` answers 200 with no framing headers); `vitejs/vite` (`homepage`: `has_pages=false`, homepage `http://vite.dev`, stored as `https://vite.dev`, no framing headers); `octocat/Hello-World` (`none`: no pages, empty homepage); `vercel/next.js` (`frame-blocked`: homepage `https://nextjs.org` sends `X-Frame-Options: DENY`). Videos checked through the YouTube and Vimeo oEmbed endpoints: YouTube `jNQXAC9IVRw`, `dQw4w9WgXcQ`; Vimeo `76979871`, `1084537`. The snapshots in `api/_db/seed/repos.ts` are those responses, so stars and push dates will drift from live GitHub; that is fine for seed data.
  - **Seed world** (`SEED_VERSION = 2`): 16 people, 36 posts (10 text, 4 video, 8 link, 14 prompt), 66 likes, 50 comments, 28 friendships, 6 friend requests (Dana: 5 friends, 2 incoming, 1 outgoing pending; 4 unread plus 2 read alerts), 224 rows in all (228 after the M2.5 review round). Dana's like and comment alerts are derived from the like and comment rows, so their actors always match. The welcome package is maya, omar (English), yael, noam (Hebrew) as friends and priya as the requester; ids `welcome-req-<userId>` and `welcome-ntf-<userId>` make it idempotent, and a declined request is not resurrected.
  - **Scripts:** `db:seed`, `db:unseed` (local by default, `--remote` owner-only, host only in the output), `db:reset [name]` (local only; refuses `--remote` and any non-local `DATABASE_URL` before it imports the database code). Tests that need no Docker: `scripts/reset-target.test.ts`, `api/_db/seed/data.test.ts`, `api/_db/mappers.test.ts`.
  - **M1.5 carry-over:** the `InitFailureFallback` spaces were already fixed in c72ad7f (with the accessible-name test in `src/bootstrap.test.tsx`), so no new commit.
  - **2026-12-07 M2.5 review fix round (not ticked):** (1) seed and welcome inserts now target their primary keys (`onConflictDoNothing({ target })`), so a real person holding a seed handle or email makes `seed()` reject and roll back instead of leaving an orphan user; welcome stays idempotent by its fixed ids. (2) `notifications.updated_at` is a plain `defaultNow()` (no `$onUpdate`), so marking an alert read keeps its place; only Better Auth tables auto-update `updated_at`; `db:generate` reports no schema change. (3) `applyWelcomePackage` runs in `db.transaction` (a savepoint inside the sign-up transaction). (4) Dana's p-09 and p-14 have read like and comment alerts (`n-dana-7`..`n-dana-10`), still 4 unread; the seed is now 228 rows (10 notifications). (5) Seed users are created 21 days before `now`. (6) `toUser` treats a comma-separated role list containing `admin` as admin. **For M2.7:** confirm only a single role is ever stored; Better Auth's admin plugin can store comma-separated roles. (7) `data.test.ts` asserts no pending request between friends.
- **2026-12-07 MR.1 built (not ticked).** Tokens, fonts, `tintFor`, theme colour.
  - **Deps:** added `@fontsource-variable/rubik@5.3.1` and `@fontsource/dm-mono@5.3.1` (exact pins; OFL-1.1; repo `github.com/fontsource/font-files`; maintainers jwr1 and lotusdevshack; registry signatures and SLSA provenance; ~227k and ~614k downloads last week; no install scripts) to `scripts/deps-policy.json`. Removed `@fontsource-variable/{archivo,heebo,red-hat-mono}` from `package.json`, the lockfile and the policy. `npm run deps:check` green (full, online).
  - **Fonts:** DM Mono's package CSS has no `unicode-range`, so `fonts.css` uses the package's `unicode.json` `latin` range (the same string as Rubik's Latin range). The `files/*.woff2` exports resolve.
  - **Deviation, `--muted`:** MR.1 Produces says shadcn `--muted` maps to `--surface`, but SPEC §7.1 defines `--muted` as the secondary-text colour and `--muted-foreground` points at it, so shadcn's `--muted` is not mapped (components must use `bg-surface`, never `bg-muted`; the a11y test already forbids `bg-muted`).
  - **Deviation, test location:** the token, contrast and font tests are in `scripts/design-tokens.test.ts` (node project), not `src/design/`: vitest's web project serves every `.css` import, even `?raw`, as an empty string. **`src/architecture.test.ts` (review fix):** its CSS scan was vacuous for the same reason; the `web` project now sets `css: { include: [/\.css\?raw$/] }` in `vitest.config.ts` so `?raw` CSS is read, and a guard asserts `src/design/tokens.css` contains `--bg:`. The removed-token regex lives in `shared/design/removed-tokens.ts` (a regex literal, so its word boundary is real) and is used by that rule and by the `stylesheets` test in `scripts/design-tokens.test.ts`, both with planted-violation catch tests. The `tintFor` seed-spread test is in `api/_db/seed/tints.test.ts` because `shared/` tests may not import `api/`.
  - **`tintFor`:** FNV-1a over the trimmed, lowercased key, then a partial murmur3 finalizer (first xor-shift-multiply step), mod 4. The 16 seed handles split butter/sky/mint/blush 4/5/5/2 (plain `fnv % 4` gave 6/2/2/6). Pinned for five keys in `shared/rules/avatar.test.ts`.
  - **Fixed (owner chose #FEF4F0, 2026-12-07):** light `--brand-text` #CC3D18 on `--unread` was 4.47:1, 0.03 under AA. Light `--unread` is now #FEF4F0 (`--brand-text` 4.57:1, `--muted` 5.33:1); SPEC §7.1, §13.1 and SHOW-AND-TELL.md §3 updated, and the contrast test asserts the pair at 4.5. No UI uses `bg-unread` yet.
  - **Theme colour:** nothing set it before, so `index.html` now has `<meta name="theme-color">` #FFFFFF (light) and #111318 (dark) with `media` attributes. It follows the system scheme, not the in-app theme override; making the override update the meta tag, and the manifest (`background_color` #FFFFFF), are M9.2.
  - **Stop-gaps for MR.2 and MR.3 (each to be replaced, then the alias deleted):**
    1. `--radius-control` (now 14), `--radius-card` (20) and `--radius-plate` (round) in `tokens.css` keep the Pit Board class names (`rounded-control` and others, 30 uses) compiling on the new shapes. MR.2 swaps them for pill, `rounded-input`, `rounded-bubble` and the avatar, then deletes the aliases. The shadcn `--radius-sm..4xl` scale is pinned to 8/12/14/20.
    2. `Button`: `primary` is now `bg-primary` (ink) instead of `bg-brand`; `secondary`, `ghost` and `danger` (still filled; the spec forbids it) and all sizes are unchanged. MR.2 owns the variants.
    3. `Badge`: the `signal` variant is gone; the unread count uses `variant="brand"` (`bg-brand text-brand-foreground`). `NavItem` and its test follow.
    4. `AvatarPlate`: `ink` tone is `bg-ink text-bg` and it is round via `--radius-plate`; no tint yet (MR.2 renames it to `Avatar` and adds `tintFor`).
    5. `Switch`: checked track stays `bg-brand` (vermilion is fills-only, so this is allowed but MR.2 should decide) with a `bg-brand-foreground` thumb.
    6. All `wdth-*` classes were removed from components (the utilities are gone). `Wordmark` (22/850 arbitrary values), `PageHeader` (`text-2xl font-extrabold` = 26 now), `NavItem`, `RightRail` and `CurrentUserLink` keep Pit Board sizes and weights for MR.3. `UiGallery` keeps its Pit Board prompt board with brand tokens until MR.4.
    7. `--text-xs..3xl` are pinned to the new roles (12.5, 13.5, body, 17, 23, 26, 26); `--text-small` and `--text-meta` moved into `@theme`.
    8. `Switch` (review): the dark checked border `dark:data-checked:border-nav-on` was removed (it drew a near-white ring around the vermilion track); MR.2 still decides the checked-track colour.
  - **Initial JS size (review):** 216.8 kB gzip against a budget of about 200 (§10.2); it was 156 kB at the M1 gate. MR.1 added no JS; the growth came during M2 (likely shared zod schemas reaching the client). Investigate in M9.4 or earlier.
  - **Type roles (review):** the wordmark and page-title roles carry weight 800 and letter-spacing -0.025em, the profile name 700 and -0.015em, via `--text-<role>--font-weight` and `--text-<role>--letter-spacing` in `tokens.css`; MR.3 should drop the hard-coded weights on `Wordmark` and `PageHeader`.
  - **Stop-gap for MR.4 (review):** the `UiGallery` Copy prompt tab is `bg-brand` on a `bg-brand` board, so it has no visible edge; the rebuilt gallery should give it a distinct treatment (white pill per §7.4).
- **2026-12-07 MR.2 built (not ticked).** Restyled components, round `Avatar`.
  - **Button:** variants `primary` (`bg-ink text-bg`), `secondary` (`bg-bg`, 1 px `border-line-strong`), `accent` (`bg-brand`, only Post and New post), `text` (`text-brand-text`, no fill), `destructive` (`border-danger text-danger`, never filled; `hover:bg-danger/10` only), `ghost` kept for icon buttons (close, input-group addons). The filled `danger` variant is gone. Sizes: `default` 44, `lg` 48, `icon` 44 (no `hit-area` needed), `sm` and `icon-sm` 34 px pills with `hit-area` (the 44 px target). The §7.4 table says "44 px pill" for primary and §7.3 says 34 inside 44; both are available. Font size is `text-[length:var(--text-button)]`: `cn` (tailwind-merge) does not know the custom `text-button` utility and dropped it as a colour conflict.
  - **Others:** Tabs pill 34 px (active `bg-ink text-bg`, inactive `text-muted`, no fill); Toggle/ToggleGroup chips (inactive `bg-surface` weight 500, pressed ink weight 600); Input, Select trigger, InputGroup 48 px, `rounded-input`, `border-input` (= `--line-strong`), `bg-bg`; Textarea `min-h-12`; Badge is a pill, `secondary` is `bg-surface`; dialog, sheet, drawer, dropdown, select, popover and command surfaces are `bg-panel dark:bg-surface`, dialog 20 px (`rounded-bubble`), sheets `rounded-*-bubble`; tooltip and skeleton `rounded-input`; toast bg `--panel`, radius `--radius-input`.
  - **Switch:** checked track is ink (`bg-ink`, `bg-bg` thumb). Vermilion is reserved for prompts, posting and unread (§7.1), so it is not a switch colour. Finishes stop-gap items 5 and 8.
  - **Tokens:** `--on-tint: #15171c` (+ `text-on-tint`) is the text on a tint; `--dialog-shadow` (+ `shadow-dialog`) is the one shadow, `0 8px 24px` ink at 14 % in light, black at 50 % in dark, used on dialog, sheet and drawer. The radius aliases `--radius-control`, `--radius-card`, `--radius-plate` are deleted and every class use migrated (pill, `rounded-input`, `rounded-bubble`, `rounded-md` for menu items); `src/architecture.test.ts` has a rule that fails on `rounded-control|card|plate` (and `-t-`/`-b-` forms) or the variables, and `scripts/design-tokens.test.ts` asserts they are gone. Finishes stop-gap items 1, 2, 3, 4.
  - **Avatar:** `AvatarPlate` is now `src/components/Avatar.tsx` (`git mv`, test renamed). Props: `name`, `handle` (tint key, falls back to `name`), `src`, `size` 20 | 38 | 44 | 76, `variant` `tint` | `ink`, `decorative`. Round (`rounded-pill`), weight 600, tint via `bg-tint-*` + `text-on-tint`; image falls back to initials on error and retries when `src` changes. The old `sm|md|lg` sizes and `tone` are gone.
  - **Left for MR.3:** `NavItem` (`rounded-pill`, still Pit Board sizes and hover tint), `CurrentUserLink` (38 px ink `Avatar`), `Wordmark`, `RightRail`, `AuthLayout` radius (now `rounded-bubble`) and every shell layout; `PageHeader` now uses `text-page-title` (26/800 from the token). **Left for MR.4:** `UiGallery` is only migrated to the new names (new Button variants, Avatar sizes); its Pit Board prompt board and the Copy prompt tab remain. `ConfirmDialog` keeps its `tone="danger"` prop (it maps to `destructive`).
- **2026-12-07 MR.2 review fix round (binding for later tasks).** `cn` is now **configured**: `src/lib/utils.ts` builds it with `createCn` from `cn/config`, extending the theme with the type roles (`text-wordmark` ... `text-body`), the radii (`rounded-pill/bubble/tile/input/cover`) and `shadow-dialog`. The stock `cn` read `text-meta` as a colour and dropped one of `text-meta text-muted`. **The only allowed import is `import { cn } from "@/lib/utils"`**; `from "cn"` anywhere else fails `src/architecture.test.ts`. A new type role, radius or shadow in `tokens.css` must also be added to the lists in `utils.ts` (`utils.test.ts` compares them). The `text-[length:var(--text-button)]` workaround in Button, Tabs and Toggle is gone (plain `text-button`, so the role's line height applies). Also: `Avatar` with an empty name renders its initials `aria-hidden` (no empty-labelled image); the `sm` Select trigger has the `hit-area` utility; the command root is `rounded-input` (14 px) and the command dialog keeps 20 px; SPEC §7.3 depth names sheets and drawers.
- **2026-12-07 MR.3 built (not ticked).** App shell: four tabs, floating New post, desktop nav, right rail.
  - **Phone:** 52 px top bar (wordmark at the inline-start, 38 px ink `Avatar` link to Settings at the inline-end; no bottom border, as in the mockup). 64 px `bg-panel` tab bar (63 px of items plus the 1 px `border-line`), four items in order Feed, People, Alerts, Profile, `text-tab-label` weight 500 (active 600, `text-nav-on`). The Post item is gone from `nav-config.ts` (`NavId` has four ids); routes are unchanged. Alerts badge on `bg-brand`, 18 px, at the icon's inline-start edge.
  - **Filled icons:** lucide has no filled variants, so the active icon gets `fill-current` (Feed, Alerts, Profile; `fillWhenActive` in `nav-config.ts`, as the mockup does). People is made of open strokes and gets `stroke-[2.75]` instead.
  - **`NewPostButton`** (`src/app/layouts/NewPostButton.tsx`, one component, three variants). `floating` (phone): `<Link to="/compose">`, `size-14 rounded-pill bg-brand text-brand-foreground shadow-fab`, `fixed end-4`, 4 px above the tab bar plus `env(safe-area-inset-bottom)` (the mockup's `bottom: 68px`), `aria-label` from `nav.newPost`. `rail` (tablet, 44 px accent circle) and `side` (desktop, 48 px labelled accent pill) are `Button variant="accent"` and call `useOverlay().open({ view: 'compose' })`. i18n: `nav.post` became `nav.newPost` ("New post" / "פוסט חדש"); the key `nav.post` is gone.
  - **Where it shows:** the floating one is mounted by `AppLayout` wherever the phone tab bar is: Feed, People, Alerts, Profile, Settings, post detail and not-found; never on `/compose` (that route has `chrome: false`), and `NewPostButton` itself returns null on `/compose` and, for `floating`, while any overlay is open (compose or a viewer: likers, code, live, lightbox). Tablet and desktop have no floating button, as SPEC §6.1 says: the rail and side buttons are in the nav.
  - **Deviation (task text vs. SPEC):** the rail and side buttons are hidden on `/compose` but not behind an open overlay. A modal dialog already blocks clicks, and unmounting the button would lose the focus-return target the existing e2e checks (`toBeFocused` after Back and Escape). They ignore a click while the compose overlay is open (the 2026-12-03 "For M3.6" note): no second `open()`, no extra history entry. Tests: unit (key unchanged after two clicks) and e2e (a scripted click on the hidden button leaves one dialog and the same URL).
  - **Desktop:** 232 px left nav (`w-58`, no border; the centre `main` has the `border-x`), `Wordmark` with `text-wordmark` (hard-coded weight and spacing dropped), 46 px pill rows (`text-name`, 500, active 600 on `bg-surface`, ink; inactive ink as in the mockup), badge at the row's inline-end, New post pill, then the current user directly below it (the mockup puts it there, not at the bottom). Centre column max 640 px (`max-w-160` wrapper inside `main`), right rail 320 px with `bg-surface rounded-bubble` cards (`text-button` 600 headings, placeholder behaviour unchanged). Container widened to `max-w-[80rem]`.
  - **Stop-gaps closed:** `NavItem`, `CurrentUserLink`, `Wordmark`, `RightRail` (MR.1 items 6, MR.2 "Left for MR.3"). `PageHeader` already used `text-page-title` (MR.2). No hard-coded weights or sizes remain in the shell.
  - **Tokens:** `--fab-shadow` (`0 8px 20px`, accent at 35 % in light, black at 50 % in dark), `--shadow-fab`, `fab` in the `cn` shadow list (`SHADOWS`); `utils.test.ts` and `scripts/design-tokens.test.ts` cover them.
  - **Tests:** `NewPostButton.test.tsx` (all variants, routes, overlays, Hebrew, no double open), `NavItem.test.tsx` (order, filled and stroke icons, desktop badge), `shell.test.tsx` (four tabs, floating button on every main route, absent on `/compose` and behind a viewer, tablet and desktop buttons, one open), `tests/e2e/shell.spec.ts` on phone and desktop in English and Hebrew (tab bar 64 px, FAB 56 px and 16 px from the end edge, mirrored to the left in Hebrew).
  - **Left for MR.4:** ui-verifier pass (light/dark, he/en) of the shell against the mockup. Known: the "keeps the scroll position" e2e failed once under a three-spec run and passed 3 of 3 alone (timing of the scroll assertion, unrelated to MR.3).
- **2026-12-07 MR.3 review fix round.** The phone `main` bottom padding is now `--phone-bottom-clearance` (tab bar 64 + gap 4 + button 56 + inset 16 + `env(safe-area-inset-bottom)`, about 140 px), so the last row scrolls clear of the floating button. The numbers live in `src/index.css` (`--tabbar-h`, `--fab-size`, `--fab-gap`, `--fab-inset`) and the tab bar, the button and the padding use them; `--toast-bottom` lifts Sonner's `offset` and `mobileOffset` above the button on phones (24 px from 640 px). `NewPostButton` hides only behind a registered overlay (`overlayRegistry[view]`), so an unknown `?view=` leaves it; its tests mock a registered `likers`. The active Alerts bell keeps its clapper open (`openLastPath`). The scroll-position e2e polls both checks (3 of 3 stable). New tests: `src/design/shell-geometry.test.ts`, the e2e that scrolls a tall page and checks the last control against the button's box. Item 4 (the 1024 px width) is for the MR.4 visual pass.
- **2026-12-07 MR.4 (first half: gallery and reference pieces; the verify gate and ui-verifier pass are the orchestrator's).** `UiGallery` is rebuilt: sections Color tokens (every `§7.1` token, light and dark hex, contrast labels computed in `ShowAndTellReference.tsx`; a test compares the hex values with `tokens.css`), Fonts and type scale, Pill tabs and chips, Avatars (every size x every tint + ink), Post pieces and Live tiles row. The post pieces and tiles render in 4 frames (light/dark x LTR/RTL, each RTL frame in Hebrew through `i18n.cloneInstance`) at phone (390) and desktop (640) widths; the frames are `@container`s. The Pit Board prompt board and "Avatar plates" are gone. **M3.3 and M3.5 should adopt these, not rebuild them:** `src/features/post-card/PromptBubble.tsx` (`{ prompt, clampLines?, className? }`; no `clampLines` means 5 lines in a narrow container and 8 in a wide one, via `@post:`; the `dir="ltr"` is on the prompt text, the bubble itself follows the page so its indent and tail mirror; "Show full prompt" appears only when the text really is clipped; keys `postCard.prompt.{label,copy,copied,showFull}` exist in en and he), `OutputBubble.tsx` (`{ model?, children }`: the name row with ink dot plus the `--surface` bubble; `OutputMarkdown` goes inside as children and owns "Show more"), `src/features/live/LiveTile.tsx` (`{ repo, authorName, tint?, href? | onOpen? }`; `LiveRow` is a horizontally scrolling flex of them, see `LiveRowReference` in the gallery) and `src/lib/tints.ts` (`TINT_BG`). **Container rule:** these pieces size by `@container`, not by viewport, so the M3.3 post article must carry the `@container` class (`@post:` applies from `--container-post: 33.75rem` = 540 px, defined in `src/index.css`, below the 1024-1279 px desktop feed column; with no container ancestor they keep the phone layout). The M3.3 PromptBubble test "has `dir="ltr"` while html is rtl" is satisfied by the prompt text element (see the PromptBubble test), because putting `dir="ltr"` on the whole bubble would stop its tail and indent mirroring in Hebrew (the mockup mirrors them). The gallery's repo card and actions row are inline static references in `ShowAndTellReference.tsx` (`RepoCardReference`, `ActionsRowReference`), with literal demo labels; M3.3's `RepoCard` and the post actions row implement them with i18n. `UiGallery.test.tsx` runs with a 20 s per-test timeout (the page renders about twelve frames). New e2e check in `gallery-a11y.spec.ts` (Copy prompt pill contrast and 44 px button) is untested until the orchestrator runs it.
- **2026-12-07 MR.4 review round (binding for M3.3 and M3.5).** (1) The `@container` class goes on the **post card article** (M3.3) and the page-level Live row needs none; `PromptBubble`, `OutputBubble` and the repo card use `@post:` for their desktop layout (indent 56 px, clamp 8, buttons in the row). (2) **Tokens:** `--radius-tail: 6px` (`rounded-ee-tail`, `rounded-es-tail`; registered in `utils.ts`); `.light` is a theme scope next to `:root` in `tokens.css`, and `@custom-variant dark` is `(&:is(.dark *):not(.light *))`, so the gallery's light frames stay light when `<html>` is dark (do not use `.light` in the app itself). (3) `Avatar` has a third variant `onTint` (fixed `--on-tint` circle, white initials) for the mini avatar on Live tiles; `ink` flips to near-white in dark and must not be used on a tint. `Avatar` now takes its tint classes from `src/lib/tints.ts`. (4) `PromptBubble` shows an error toast (`postCard.prompt.copyFailed`) when the clipboard write fails or `navigator.clipboard` is missing, and does nothing if it finishes after unmount. (5) The prompt and output bubbles are `role="group"` with a label, not region landmarks. (6) **M3.5:** the tile is 136 x 68 px (fixed width) in the phone row only; on desktop the mockup lays the tiles out as an auto-fit grid, `grid-template-columns: repeat(auto-fit, minmax(min(132px, 100%), 1fr))` with a 10 px gap (`show-and-tell.html:901`), so `LiveRow` must switch layouts and `LiveTile` must accept a width class from the row. SPEC §7.4 "Live rows" now says the tile's repo name is Rubik 600 (as in the mockup).
- **2026-12-07 M2.6 (route plumbing, data router, dev bridge).**
  - **Research (docs-researcher):** per-method named exports (`export function GET(request: Request)`) with Web `Request`/`Response` are documented for non-Next.js Node functions (https://vercel.com/docs/functions/functions-api-reference). Catch-all filenames (`api/data/[...path].ts`) are **not** documented outside Next.js and were not relied on. Hobby allows 12 functions per deployment (https://vercel.com/docs/functions/runtimes); request body limit 4.5 MB; the default Node runtime is 26.x. Rewrites append captured params as query params (https://vercel.com/docs/routing/rewrites); whether `request.url` inside the function shows the original or the rewritten path is **unverified**, so the router accepts both (verify on the first deploy, M10.2: GET `/api/data/does-not-exist` must be a JSON 404 and a POST to a real route must reach it).
  - **Fallback used:** `api/data/index.ts` exports `GET, POST, PUT, PATCH, DELETE` from `createRouter(dataRoutes, …)`. `vercel.json` rewrites `/api/data/:path*` to `/api/data?__path=:path*` (before the SPA fallback `/((?!api/).*)` → `/index.html`, which never swallows `/api/*`). `resolveRoutePath` (api/_data/router.ts): a pathname under `/api/data/` wins and a client-supplied `__path` is ignored; only when the pathname is exactly `/api/data` is `__path` the route path. `__path` is stripped from `ctx.url` and from `parseQuery`. Caveat: a `%2F` inside one segment becomes a `/` in the rewritten shape; ids and handles never contain one.
  - **No auth rewrite yet:** M2.7 must decide how Better Auth gets its URL. If `request.url` shows the rewritten path inside a function, Better Auth's `basePath` matching (`/api/auth/...`) would break behind a `/api/auth/:path*` → `/api/auth?__path=…` rewrite. Prefer a shared `api/auth/index.ts` plus a rewrite only after checking that on a deployment, or keep `api/auth/[...all].ts` and verify it on the first deploy (M10.2) with the rewrite as the fallback.
  - **Function count (Hobby: 12):** keep API entry files at 12 or fewer. One per area: `api/data`, `api/auth` and (later) the GitHub routes must also be shared entries, never one file per route. Planned entries today: `api/data/index.ts`, `api/auth` (1), `api/github/{repo,tree,file,readme}.ts` (4), `api/embed-check.ts`, `api/link-preview.ts` = **8**, so M6/M7 fit; adding more than 4 new entry files needs a shared `api/proxy/index.ts` (router like the data one) instead. Vercel turns every `.ts` under `api/` whose path has no `_`-prefixed segment into a function, so helpers and tests live only under `api/_*/` (`api/_test/` holds the test harness; `api/_auth/entry.test.ts` and `api/_data/entry.test.ts` test the entries); `api/_lib/entries.test.ts` (SEC.2) fails when a test file or a 13th entry appears there.
  - **Node:** `package.json` already has `"engines": { "node": ">=22.22" }`; left unchanged (this machine runs 24.14). M10.1 pins the major.
  - **Dev bridge** (`vite/api-dev-plugin.ts`, `apply: 'serve'`, registered in `vite.config.ts` except when `process.env.VITEST` is set, so Vitest never loads env files): `/api/<path>` → `api/<path>.ts`, else the nearest ancestor `api/<dir>/index.ts` (original URL kept), else JSON 404. Only the segments naming the file or its directories must match `[A-Za-z0-9-]` starting with a letter or digit and not be `test`, so `api/_*/**`, `api/_test/**` and `*.test.ts` are never served; later segments are the router's. `HEAD` runs the `GET` export without a body; a missing method export gives 405 + `Allow`. Env: `loadEnv(mode, envDir, '')` into `process.env` only for unset keys, and **never `VERCEL`** (closes the M2.3 guard TODO; tests in `vite/api-dev-plugin.test.ts`). A handler or load error is logged by name only (plus the message for `ConfigError`) and answers 500 JSON. `PP_ALLOW_REMOTE_DB` from an env file is still honoured: it is the owner's explicit opt-in.
  - **Decisions:** 405 uses `ApiErrorCode` `not_found` (no method code in the §8.5 list). The router checks Origin before routing, so a cross-origin write to an unknown path is 403, not 404. `handle` hides the message of server-class `DataError`s (500). `httpToDataError` maps `bad_origin` to `forbidden` with reason `bad_origin`, `blocked_url` to `invalid`, `upstream_error` to `server`; `quota`/`offline`/`server` all come back as `server`.
- **2026-12-07 M2.6 review fix round.**
  - **HEAD:** the router treats HEAD as GET (no Origin needed, GET routes match) and returns the status and headers with no body; `api/data/index.ts` also exports `HEAD`; the bridge runs a `HEAD` export if present, else the `GET` export, and drops the body.
  - **One decoding in both shapes:** the router re-encodes each `__path` segment (`searchParams` had decoded it once), then decodes each segment once, so `posts/x%2541` gives id `x%41` in dev and on Vercel. This assumes the rewrite places the wire-form path in the query unencoded; **M10.2 verifies** that, and which `__path` Vercel sends when a client supplies one too (the router takes the **first** value).
  - **Dot and empty segments** (`.`, `..`, `//`, also percent-encoded) answer 404 in either shape. A literal `..` in a direct URL is resolved by the URL parser before the router sees it.
  - **Dev host check:** the bridge refuses (403) a request whose Host is not loopback, an IP literal or in `server.allowedHosts`, because the router's same-origin test trusts the URL built from Host (DNS rebinding). In Vite 8.4 its own host check also answered first for the cases tried, so this is defence in depth.
  - `json(x, { status: 204 | 304 })` sends a null body. A test edits a handler file and sees it served without a restart (Vite's watcher invalidates the module).
- **2026-12-07 M2.7 (server auth: Better Auth 1.7.30; built, not ticked).**
  - **Research (docs-researcher, recorded):** `better-auth@1.7.30` (peers all optional: `pg ^8`, `drizzle-orm ^0.45.2 || >=1.0.0-rc.1`, `drizzle-kit >=0.31.4`, `vitest ^5`; depends on `@better-auth/drizzle-adapter` 1.7.30). `auth.handler(request)` is a Web `Request -> Response` and matches on the URL pathname against `basePath`. 1.7.0 keyed accounts on (issuer, accountId) for OAuth; the CLI shows no such column for email + password (below). `hooks.before = createAuthMiddleware(...)` with `APIError`; `databaseHooks.user.create.after` is queued until the adapter transaction commits (not inside it); `admin()` stores roles as a comma-separated string (`defaultRole`, `adminRoles`) and `setUserPassword` / `revokeUserSessions` need an admin session in `headers`; rate limit `storage: 'database'` with `customRules`, default IP header `x-forwarded-for` is forgeable; cookies `better-auth.*`, HttpOnly, Secure only for an https base URL (or `useSecureCookies`), session 7 days, `updateAge` 1 day. Sources: the research file for this task plus the installed package source (`node_modules/better-auth/dist`, `@better-auth/core`, `@better-auth/drizzle-adapter`).
  - **Dependency:** `better-auth` pinned `1.7.30` (exact), vetted per the skill: repo `github.com/better-auth/better-auth`, npm provenance attestation, created 2024-04, about 21 M downloads a week, no install scripts; `deps:check` green. Commit `chore(M2.7): better-auth 1.7.30 (vetted)`. The schema CLI was run with `npx auth@1.7.30 generate` (same org and repo, provenance) and never installed.
  - **Schema diff: no migration.** `npx auth@1.7.30 generate` (throwaway config with the Drizzle adapter, `admin()`, `rateLimit.storage: 'database'`, run offline of our schema) produced tables identical to M2.5's in columns, types, nullability, defaults, uniques, FKs (cascade) and the `rate_limit` columns (`id`, `key`, `count`, `last_request`). Differences are cosmetic: it emits `timestamp` without time zone (ours is `timestamptz`, which Better Auth reads and writes fine) and index names `session_userId_idx` etc. (ours `session_user_id_idx`). **No `account.issuer`** in 1.7.30 for the credential flow, so the "expected gap" did not materialise. `db:generate` reports nothing to do. The temp config and output were deleted.
  - **Files:** as listed, plus `api/_auth/handler.ts` (URL normalisation, allow-list, origin check, error mapping), `api/auth/index.ts` (not `[...all].ts`: M2.6's catch-all-filename finding), `api/_data/routes/{deps,index}.ts` (route modules take `RouteDeps = { db, auth, now? }` thunks; `createDataRoutes(deps)` for tests, `dataRoutes` for production), `api/_test/request.ts` (`createTestApp(db, { env, now })` -> `authFetch`, `dataFetch`, `signUp`, `signIn`, `cookieOf`), `api/_data/repos/profile.ts` (`ensureProfile`, `getSessionInfo`, `updateProfile`). Tests live in `api/_auth/{auth.db,handler,invite}.test.ts`, `api/auth/index.test.ts`, `api/_data/routes/{me,admin}.db.test.ts`, `api/_data/repos/profile.db.test.ts`, `shared/data-api.test.ts` (route tests are `.db.test.ts` by the database convention). `createAuthHandler({ auth, db, trustedOrigins })` takes thunks, so `api/auth/index.ts` imports without a database.
  - **Rewrite and URL reconstruction:** `vercel.json` has `/api/auth/:path*` -> `/api/auth?__path=:path*` before the SPA fallback. `resolvePrefixedPath(url, prefix)` (extracted from M2.6's `resolveRoutePath`, same single decoding, first `__path` wins, dot and empty segments -> 404) feeds `normalizeAuthRequest`, which builds `new Request('/api/auth' + path + other query)` from the **allow-list entry**, never from the raw input, so Better Auth always sees its basePath. Tests: both shapes (also `%2F`, trailing slash, extra query kept, client `__path` ignored when the pathname names the route) give the same URL, and sign-in plus get-session reach the same Better Auth route in both shapes. Function count: `api/auth/index.ts` + `api/data/index.ts` = 2 (a test asserts the list and <= 12).
  - **Allow-list (decision):** over HTTP only `GET /get-session`, `POST /sign-up/email`, `/sign-in/email`, `/sign-out`, `/change-password` are served; every other Better Auth path (update-user, the admin plugin's routes, list-sessions, password-reset, ...) is a JSON 404, so the admin plugin is reachable only through `auth.api.*` on the server (tested: `/api/auth/admin/set-user-password` etc. -> 404, password unchanged). Writes need a same-origin `Origin` (our own check, because Better Auth only checks origin when a cookie is sent): `trustedOriginsFor(env)` = the `BETTER_AUTH_URL` origin, plus `localhost:5173/5174` and `127.0.0.1:5173/5174` off Vercel with a local database (the e2e server is :5174).
  - **Config:** explicit `baseURL` (`env.authUrl`), `basePath: '/api/auth'`, `secret` from `serverEnv` (the fixed dev secret off Vercel with a local DB; Vercel throws without a >= 32 char `BETTER_AUTH_SECRET`; Better Auth's hard-coded fallback is never reachable), `drizzleAdapter(db, { provider: 'pg', transaction: true, schema: { user, session, account, verification, rateLimit } })` (the adapter's `transaction` defaults to **false**; it is on so sign-up writes user + account atomically), `advanced.database.generateId: () => newId()` (ids are our ULIDs; tested), `emailAndPassword { enabled, autoSignIn, requireEmailVerification: false, min 8, max 128 }`, `plugins: [admin({ defaultRole: 'user', adminRoles: ['admin'] })]`, `rateLimit { enabled: true, storage: 'database', customRules: sign-in 5/60 s, sign-up 5/3600 s }`, `advanced.ipAddress.ipAddressHeaders: ['x-vercel-forwarded-for', 'x-real-ip']` (a forged `x-forwarded-for` does not change the bucket: tested), a logger that prints only the message (error objects carry SQL parameters; tested: a failed sign-in or sign-up writes no password to `console.*`). **Env change:** `ServerEnv.authUrl` is now always a `string`: `http://localhost:5173` by default off Vercel with a local database, required and https on Vercel, http(s) absolute everywhere (`BETTER_AUTH_URL is not set` etc.; `env.test.ts` updated, including the Vercel "full configuration" cases that now set it). `.env.example` documents it.
  - **Invite code:** `hooks.before` on `/sign-up/email` reads `ctx.body.inviteCode`: **Better Auth does not strip the extra body field** (its body schema is `z.object(...).and(z.record(z.string(), z.any()))`), tested with the real route, so no `x-pp-invite` header is needed. `inviteCodeMatches` trims, lowercases, hashes both sides with SHA-256 and `timingSafeEqual`s them; unset or blank expected, blank or non-string given -> false. Wrong, blank, missing and non-string codes -> 403 with `reason: 'bad_invite'` before any row is written (no user, no cookie; the message is `Invalid invite code` and never echoes either code); with `INVITE_CODE` unset every sign-up is 403; after rotating to `cohort-8` the old code is 403.
  - **Error envelope on `/api/auth/*`:** failures are mapped to `{ error: { code, message, reason? } }` with fixed messages: `bad_invite` 403 `forbidden`; `weak_password` 400 `invalid_input` (also over 128); `email_taken` 409 `conflict`; sign-in failure 401 `unauthenticated` + `bad_credentials`; wrong current password on change-password 400 + `bad_credentials`; 429 `rate_limited` with `Retry-After`. Successes keep Better Auth's native JSON (`{ token, user }`, `get-session` -> session/user or `null`), plus `Cache-Control: no-store`. **For M2.10:** the HTTP client reads those two shapes. Two sign-ups for one email at once: the loser hits the unique index, Better Auth says `FAILED_TO_CREATE_USER`, and the handler re-checks the email in the database and answers `email_taken` (tested with `Promise.all`: one 200, one 409, one user row).
  - **Welcome package and profile: atomicity choice.** `ensureProfile(db, { id, name, email })` does the profile (handle from `handleFromName`, `nextHandleCandidate` on a handle unique violation, up to 20 attempts, one transaction per attempt), alert prefs (all true) and `applyWelcomePackage` in **one transaction**, and is idempotent (an existing profile is left alone). Better Auth queues `databaseHooks.user.create.after` until its own transaction has committed, so the profile cannot be part of the account's transaction (and a `before` hook cannot insert it: the user row does not exist yet). So: the `after` hook runs `ensureProfile`; a failure is logged by error name only and does **not** fail sign-up (the account is committed and signed in); the profile is repaired by `GET /me` (`getSessionInfo` creates a missing one) and by the sign-in hook. Tested: a failure after the profile and prefs inserts (invalid date in the welcome insert) leaves no profile, no prefs and no half welcome package, sign-up still returns 200, and the next `/me` creates all of it. Two "Maya Rosen" at once -> `maya-rosen` and `maya-rosen-2` (tested); with `seed()` applied the seed Maya already holds `maya-rosen`, so a real one gets `maya-rosen-2`. `session.create.before` (sign-in only; skipped on sign-up because the new user row is uncommitted and a second pooled connection inside the open transaction could deadlock a busy pool) re-syncs the role and repairs a missing profile.
  - **Roles:** `user.role` is written `'admin'` or `'user'` only (`databaseHooks.user.create.before` from `ADMIN_EMAILS`, trimmed and case-insensitive; `session.create.before` promotes and demotes at every sign-in); tests read the column to confirm a single role is stored. `toUser` and `getSessionUser` still accept a comma list containing `admin`. A demotion takes effect at the next sign-in, not for sessions already open (<= 7 days): accepted, since the list changes rarely; revoke by resetting the password if it matters.
  - **Sessions on data routes:** `getSessionUser` / `requireSession` / `requireAdmin` / `withSession(fn, auth?)` in `api/_auth/session.ts`; `unauthenticated` -> 401 and `forbidden` -> 403 through `handle`. Known limit: they call `auth.api.getSession({ headers })` and do not forward the `Set-Cookie` Better Auth would send when it extends a session (`updateAge` 1 day), so the browser's cookie keeps its original 7-day `Max-Age` unless the client also calls `/api/auth/get-session`. M2.10 should call it on boot or accept a fixed 7-day sign-in.
  - **Routes:** `GET /me` (`SessionInfo`; no password, token or hash fields), `POST /me/onboarding` (profile patch with `handle` required; unknown keys, a reserved handle or a missing handle -> 400; taken -> 409 `handle_taken`; sets `onboarded_at` once), `GET /admin/accounts` (credential accounts only, so no seed people; newest first), `POST /admin/accounts/:userId/password` (`requireAdmin` first; 204; 404 for an id without a password account, which includes every seed person; `setUserPassword` then `revokeUserSessions` through `auth.api`; only that person's sessions die). Member -> 403 with nothing changed, visitor -> 401 (tested).
  - **Cookie attributes observed** (dev server and tests): `better-auth.session_token=<token>.<sig>; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax` on http; with an https `BETTER_AUTH_URL` the name becomes `__Secure-better-auth.session_token` and `Secure` is set (tested). Cookie cache is off.
  - **Dev smoke (local dev server on :5173, local database only):** sign-up with `Origin: http://localhost:5173` and invite ` Local-Invite ` -> 200 with `Set-Cookie`; `/api/auth/get-session`, `/api/data/me` and `/api/auth?__path=get-session` worked with that cookie; a wrong invite -> 403. The throwaway user and the rate-limit rows were deleted from the local database afterwards (16 users, 28 friendships, 10 notifications as before).
  - **Unverified, for M10.2:** (1) which URL Vercel gives `api/auth/index.ts` (original or rewritten) and what `__path` looks like: both are handled and tested, but check on a preview deploy that sign-up and get-session work and the cookie is `Secure`. (2) Whether Vercel sends `x-vercel-forwarded-for` to Node functions; `x-real-ip` is the second choice, and with neither Better Auth uses one shared "no-trusted-ip" bucket per path (5 sign-ins a minute for everyone: safe, but check the logs for the "could not determine a client IP" warning). (3) A multi-address `x-forwarded-for` is rejected by Better Auth's IP parser, which is why we do not list it. (4) `BETTER_AUTH_URL` must equal the production origin exactly (https, no path); preview deployments need their own value or are refused by the origin check.
  - **Gate:** `npm run check` 65 files, 1004 tests passed (db project included); `npm run build` OK; `npm run deps:check` green.
  - **Notes for later tasks:** sign-up rate limit 5 per hour per IP will bite e2e runs and a class on one network (all local tests share `127.0.0.1`): M2.11's e2e should create accounts in global setup or clear `rate_limit`. `RouteDeps` thunks are the pattern for M2.8, M2.9 and M2.12 routes. The scrypt hashing makes each sign-up take roughly 0.2 to 1 s, so database auth tests are slow (about 40 s for the file).
- **2026-12-07 M2.7 review fix round (spec review of 348409c).**
  - **Sign-up name and image:** `hooks.before` on `/sign-up/email` now runs the invite check first, then `displayNameSchema` (new export of `shared/domain/schemas.ts`, the rule `profilePatchSchema` already used: trimmed, 1 to 60 code points via `charCount`; it has no invisible or bidi rule, so none is added here). Blank, whitespace-only, over 60, missing or non-string names -> 400 `invalid_input`, nothing written; the trimmed name is what is stored. A non-empty `image` -> 400; `user.image` is always stored null. Tests include 60 emoji accepted and 61 refused.
  - **Rate limits (ORCHESTRATOR CALL, the owner may override):** classroom Wi-Fi shares one IP, so per-IP limits are now sign-up **30/hour** and sign-in **20/minute** (were 5/hour and 5/minute), plus a **per-email lockout: 5 failed sign-ins per 15 minutes**, stored in `rate_limit` under `signin-fail:<sha256(trimmed lowercase email)>` (never the raw address; `api/_auth/lockout.ts`). Only failures count (a `INVALID_EMAIL_OR_PASSWORD` 401, unknown emails included, so there is no enumeration signal); the window starts at the first failure and is not extended; a success touches no counter, so one person signing in never changes another's. A locked email gets 429 `rate_limited` with `Retry-After` **before** Better Auth checks the password (so even the right password is refused until the window ends). Tests: 6th attempt after 5 failures -> 429 while another email on the same IP signs in; 21st sign-in a minute from one IP -> 429; 31st sign-up an hour -> 429 (wrong-invite attempts count: the limiter runs before the hook); an expired window starts over.
  - **IP headers:** `x-real-ip` first, then `x-vercel-forwarded-for` (never `x-forwarded-for`). With no valid IP in either header the shared per-path bucket allows **10 times** the limit instead of one strict global bucket (custom rule functions; tested at 200/201). Off Vercel (dev) requests without headers therefore get the loose bucket. **M10.2 checklist:** verify Vercel overwrites client-sent forwarding headers (`x-real-ip`, `x-vercel-forwarded-for`), i.e. that a client cannot choose its own rate-limit bucket.
  - **Trimmed responses:** get-session returns `{ user: { id, name, email, role, image? }, session: { expiresAt } }` (no token, IP, user agent or ban fields; `null` when signed out). I applied the same trim to sign-up and sign-in successes (`{ user }`, no `token`): the session token is in the HttpOnly cookie and should not also be readable by script. Set-Cookie is kept. M2.10's client reads `user`.
  - **Admin and members:** `/admin/accounts` left-joins `profiles`, so an account whose profile step failed still lists (`AccountSummary.handle` is `string | null`). `POST /admin/accounts/:userId/password` refuses an admin resetting their own password (403 `forbidden`, "Use change password for your own account"); resetting **another admin is allowed**. New `requireMember(request, db, auth?, now?)` in `api/_auth/session.ts` = `requireSession` + profile repair (`ensureProfile`): **M2.8 and later data routes use `requireMember`**, `requireAdmin` stays for admin routes.
  - **Origins on the data function:** `api/data/index.ts` allows `trustedOriginsFor(serverEnv())` (the same list the auth function uses, including the dev/e2e origins), not just `authUrl`; test posts from `http://localhost:5174` and `127.0.0.1:5173` (routing continues) and `localhost:9999` (403).
  - **Logging:** the console test now includes the same-email race (`FAILED_TO_CREATE_USER` path) and asserts that no password, no stored password hash and none of the emails appear in any `console.*` call; Better Auth's logger was already reduced to messages only, so no further change was needed.
- **2026-12-07 M2.8 (posts, comments and likes: server repositories and routes; built, not ticked).**
  - **Files:** `api/_data/repos/{posts,comments,likes,events,locks}.ts`, `api/_data/routes/{posts,comments,likes}.ts` (registered in `routes/index.ts`), `shared/data-api.ts` (`FeedPageWire`, `LikeResult`, `FEED_PAGE_SIZE`, query and body schemas, path builders), `repoRefSchema` exported from `shared/domain/schemas.ts`, `api/_test/cast.ts` (sign up a cast once per file, `clearContent`, `client(app, cookie)`). Tests: `routes/{posts,comments,likes,access}.db.test.ts`, `repos/events.db.test.ts`, `shared/data-api.test.ts`. Every handler starts with `requireMember`.
  - **Counters without lost updates (decision):** every writer of one post (like, unlike, comment add and remove) first takes `SELECT ... FOR NO KEY UPDATE` on the post row (`lockPost`, also the 404 and the guard against a concurrent delete), then changes its rows, then **recounts** `like_count` / `comment_count` from the rows in a new statement. A bare `SET n = (select count(*) ...)` without the lock can miss a concurrent commit (Postgres re-checks the WHERE after a lock wait but not the subquery), so the lock is what makes the recount exact; with it the count can't drift either. Mutation-checked: without the lock the `PUT, DELETE, PUT`, three-at-once and delete-during-like tests fail. Likes insert with `ON CONFLICT (post_id, user_id) DO NOTHING` and alert only when a row was really inserted, so two devices of one person (Review focus 6) give one row, count 1, group [B]. Lock order: person (`lockPerson`) before post, never the reverse.
  - **Rate limits are exact (decision):** `lockPerson` locks the author's `profiles` row (`FOR NO KEY UPDATE`) before counting rows in the window and inserting, so 12 posts at once give exactly 10 created and 2 `rate_limited` (tested). Window = `created_at > now - 10 min`, `RATE` in `events.ts`. Seed accounts acting through these repos (M2.12 `simulate`) are limited the same way.
  - **Alerts:** `notify` / `retract` take the caller's `tx`. Grouped types select the unread group `FOR UPDATE`, apply the shared `addActor` / `removeActor` (not re-implemented in SQL), and insert with `ON CONFLICT DO NOTHING` (the unique unread-group index) with up to 3 passes, so racing first likes of different people end in one row naming all (tested with 6 and 3 writers). Self-actions are skipped, a missing `alert_prefs` row reads as on, a read group is never touched (a later like opens a new unread group; an unlike after reading leaves the read alert). `notifyFriendsOfPost` (create) = one query for the friends, one for the opted-out, one multi-row insert. Comment remove: retract the comment author from the post owner's unread group only when they have no other comment on that post. Deleting a post removes its alerts by the FK cascade (tested incl. `friend_post`).
  - **Feed query shape:** `SELECT posts.*, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') ... WHERE [friends: author = me OR author IN (friendships.user_b where user_a = me) OR author IN (user_a where user_b = me)] [AND type = 'prompt' | has_repo] [AND (created_at, id) < ($cursorAt::timestamptz, $cursorId)] ORDER BY created_at DESC, id DESC LIMIT n+1`, then **three** statements for a page of any size (likes of the viewer `IN (ids)`, the 2 latest comments per post by `row_number() over (partition by post_id ...)`; tested: same statement count for 2 and 10 posts). The cursor carries **microseconds** from the database (CURSOR_TIME accepts up to 6 digits), so posts that differ only below the millisecond still page without a skip or repeat (tested). The `projects` SQL (`has_repo`) is checked against `matchesFilter` as an oracle. A cursor that fails `decodeCursor` (including `2026-02-30`) is `DataError('invalid')` = 400 `invalid_input`, never 500; `limit` is digits only, 1 to 50, default 10; unknown query keys are 400 (strict).
  - **Edit rules (decisions):** `PATCH` validates with `postPatchSchema`, then **rejects fields the post's type doesn't have** (400): text and video take `caption`; link `caption` + `url`; prompt `caption`, `prompt`, `model`, `output`. `''` clears caption, model and output (a **text** post's caption can't be cleared: 400); an empty patch is 400; a patch that changes nothing returns the post and **does not set `edited_at`**; a changed link `url` drops the stale `preview` and keeps `repo` (M3/M6 decide whether editing the url should re-detect the repo). The repo of a post can only be refreshed through `PUT /posts/:id/repo`. Admin PATCH is 403 (`canEditPost`); admin DELETE works (`canDeletePost` takes `me.role` from the session, so a demotion applies at the next sign-in, see M2.7).
  - **`PUT /posts/:id/repo`:** body validated with `repoRefSchema` (strict, canonical url); owner and name compared case-insensitively with the post's repo (post with no repo, or another repo: 400; unknown post 404); only `snapshot` is written (`liveUrl` and `liveUrlSource` from the body are ignored, `edited_at` untouched); no snapshot in the body is a no-op 204. Done under the post row lock, so it can't race a PATCH.
  - **Wire facts for M2.10:** `GET /feed` and `/users/:id/posts` return `FeedPageWire` (`items, hasMore, nextCursor, likedIds, latestComments`; a post with no comments is absent from `latestComments`). **There is no per-post likers preview in the page** (the M2.8 entry doesn't specify one): the line "Omar and 22 others" needs `GET /posts/:id/likers` (newest first, `User[]`), or a later addition to `FeedPageWire`. `PUT` / `DELETE like` return `{ liked, likeCount }` (idempotent; `DELETE` of a missing like is 200 with the current count); `GET like` returns `{ liked }`; delete post/comment return 204, and a second delete is 404. `POST` calls with another `Origin` are 403 `bad_origin`. Posts are 201 with the `Post`; comments 201 with the `Comment`. Errors carry only fixed messages (no SQL, no values). `GET /models` is the used names only (the built-in suggestions stay in code on the client); at most 50.
  - **For M2.9:** register `/users/by-handle/:handle` **before** `postsRoutes` in `createDataRoutes` (or the handle `posts` would match `/users/:id/posts` with id `by-handle`); `RESERVED_HANDLES` doesn't list `posts` or `friends`. `notify` takes a `Tx`, so the friend routes can call it in their own transactions (`friend_request`, `friend_accept` insert one row each; the pending-request FK cascade deletes them).
  - **Dev smoke** (dev server started for it on :5173, local database only): signed up a throwaway user (invite `local-invite`), `GET /feed?limit=3` gave 3 seed posts with a cursor and `likedIds`, the next page continued without overlap, `before=zzz!` gave 400 `invalid_input`, PUT like twice gave count 2 then 2, DELETE twice gave 1 then 1 (the seed post had 1), POST post 201, POST comment 201 (`commentCount` 1), DELETE 204 then GET 404, DELETE of a seed post as a member 403, no cookie 401. The throwaway user (cascade), its posts and the `rate_limit` rows were deleted; the local database is back to 16 users, 28 friendships, 10 notifications, 36 posts. The server was stopped afterwards.
  - **Gate:** `npm run check` exit 0: Test Files 75 passed (75), Tests 1161 passed (1161), db project included; `npm run build` OK. No new dependencies. One earlier run that was cut off by a 580 s shell timeout showed the existing M2.7 auth test "no trusted IP header ... 10 times the limit" over its 15 s limit under load (it passed in the full run); worth watching on this machine.
- **2026-12-08 M2.8 review fix round (not ticked).** Snapshot strings are limited (`LIMITS.repoDescription` 500, `repoLanguage` 60, `repoBranch` 255) and `pushedAt` / `fetchedAt` are ISO datetimes (UTC `Z`). `refreshRepo` ignores (204) a snapshot older than the stored one, and also one dated more than 5 minutes ahead of the server (added beyond the review item: a future date would block every later refresh); M6.3 makes the server fetch snapshots itself. **For M2.10:** `FeedPageWire.latestLiker` and `GET /posts/:id` (`PostWire`) carry the newest liker for the likers line; `GET /posts/:id/comments` without `latest` and `/likers` return the newest `LIST_MAX` = 500 (with more, the line's count comes from `likeCount`). An unchanged comment edit keeps `edited_at`. Migration `0002_comments_author_idx`. `notify` swallows only the unread-group conflict.
- **2026-12-07 MC.1 built (not ticked).** Community look: tokens, components, five-tab shell, gallery. Choices:
  - **Tokens:** every SPEC §7.1 value in both themes; new `--page`, `--brand-soft`, `--card-shadow`, `--tabbar-shadow` (the same colour, `0 -2px 12px`), `--radius-card` (16 px, `rounded-card`), `shadow-card`, `shadow-tabbar`; `--unread` = `--brand-soft`, `--nav-on` = `--like` = `--brand-text`, `--focus` literal violet; shadcn `--primary` now `--brand`. `--fab-*`, `--shadow-fab` and the phone FAB clearance are gone (`--phone-bottom-clearance` = tab bar + 16 px + safe area; `--toast-bottom` = tab bar + 8 px). `html`/`body` paint `--page`. `utils.ts` `RADII` gains `card`, `SHADOWS` is `dialog, card, tabbar`. `index.html` dark theme-colour is `#121216`. `src/architecture.test.ts` no longer bans `rounded-card` (it is the new 16 px radius); `rounded-control` and `rounded-plate` stay banned.
  - **Components:** Button `primary` = violet fill, `secondary` = violet outline, `accent` removed (3 call sites migrated); Tabs underlined (42 px, `before:` bar so `hit-area` keeps `::after`); Toggle pressed and Switch checked are violet too (one accent for every active state; not named in the plan, say if the owner wants ink back); Avatar `ink` renamed `brand` (violet, white initials), `onTint` kept; new `Card` (`src/components/ui/card.tsx`, `as` prop, 16 px padding, overridable) used by the right rail and the gallery; new `FilterPill` (`src/components/FilterPill.tsx`, trigger only, M3.5 wraps it in the menu).
  - **LiveTile** is a 72 px wide tile with a 64 px circle (tint, repo initials via `repoInitials`, `ring-2 ring-brand ring-offset-2`), the repo name under it; props unchanged, the author's first name is only in the accessible name (`habit-heatmap, Maya`). M3.5's `LiveRow` needs `gap-[18px]`, vertical padding for the ring, `overflow-x-auto`.
  - **Shell:** `nav-config.ts` exports `NAV_ITEMS` (4, rail and desktop) and `PHONE_TABS` (5: Feed, People, Post, Alerts, Profile; Post is `CirclePlusIcon` linking `/compose`); `BottomNav` is 5 columns with `shadow-tabbar`; `NewPostButton` has only `rail` and `side` (violet primary); active nav rows on `bg-brand-soft`; AppLayout on `bg-page`, desktop `border-x` removed, `SideNav` has no panel fill (sits on the page); `RightRail` uses `Card`; `AuthLayout` is a `Card`-like panel on `--page`. i18n: `nav.post` ("Post" / "פרסום").
  - **Gallery:** `ShowAndTellReference.tsx` renamed `CommunityReference.tsx`; frames sit on `--page` with post cards; new sections: underlined tabs, Live story circles (heading with "View all"), composer card + tabs + filter pill (`FeedTopReference`), cards. Headings renamed ("Underlined tabs and chips", "Live story circles"). Post cards are `Card as="article"` with `@container`.
  - **Spec numbers that do not hold (tests pin the real values):** dark `--brand` #7C3AED on dark `--bg` is 2.98:1 and on `--brand-soft` 2.61:1 (non-text 3:1 not met; the unread dot is never the only signal and `--brand-text` clears 4.5 there); ink #212121 on `--tint-blush` is 12.74:1 (SPEC says above 13; tests assert 12.5).
  - **Flaky test fix:** `UiGallery.test.tsx` theme and language toggle tests render the exported `ThemeAndLanguage` alone instead of the whole gallery.
  - **Not run here (orchestrator gate):** Playwright (`shell.spec.ts` rewritten for five tabs, no floating button, violet active states and cards; `gallery-a11y.spec.ts` only a title edit), `npm run check`, build. Check in the visual pass: tab bar shadow and active violet, Live ring clipping at the row top, the 44 px targets of the Post tab and filter pill, desktop active row, dark-mode card edges.
- **2026-12-07 MC.1 review fix round (not ticked).** (1) New token **`--brand-mark`** (light #7C3AED, dark = `--brand-text` #A78BFA; Tailwind `brand-mark`) for non-text violet marks, because dark `--brand` is 2.98:1 on `--bg` and 2.61:1 on `--brand-soft` and white on #A78BFA is only 2.72 (orchestrator decision; SPEC §7.1 and COMMUNITY-LOOK.md §3 updated). Used by the active tab underline, the Live ring (`ring-brand-mark`), the checked Switch track and border (thumb `bg-bg`), and the pressed Toggle chip's 1 px ring (fill stays `--brand` with white text). **The future unread dot (M5/M8) must use `bg-brand-mark`.** The `pinned` exception in `scripts/design-tokens.test.ts` is gone: the 3:1 pairs are asserted for `--brand-mark` on `--page`, `--bg`, `--surface`, `--brand-soft`, `--unread` in both themes, plus `--bg` on `--brand-mark` for the switch thumb. (2) Tint text is asserted above 12.7 (blush is 12.74); SPEC §7.1 says "above 12.7". (3) The vacuous NewPostButton "no floating variant" test is deleted (`shell.spec.ts` covers "nothing fixed except the tab bar"). (4) SPEC §7.1: shadcn `--primary` = `--brand`. (5) Live circle initials are `dir="ltr"`. (6) The static composer card group is labelled with its placeholder text. **For M3.5's `LiveRow`:** `gap-[18px]`, top padding for the ring, `overflow-x-auto`.
- **2026-12-07 MC.1 prompt panel (owner change, not ticked).** The prompt text sits on an inner panel in the violet bubble (`data-slot="prompt-panel"`: `bg-bg text-ink rounded-panel mt-2 me-2 px-3 py-2.5`); new token `--radius-panel: 12px` (`rounded-panel`, in `utils.ts` `RADII`). The clamp and `dir="ltr"` stay on the `<p>` inside the panel (padding on the clamped element would let clipped lines show). Dark: the panel is `--bg` #1C1C22 with `--ink` text, not white (orchestrator decision: a white box would glare); ink on `--bg` is 16.1 light and above 14.5 dark, asserted in the contrast test. "Show full prompt" stays a white underlined link in the frame under the panel. SPEC §6.4.3, §7.4 and COMMUNITY-LOOK.md §4 updated.
- **2026-12-08 CP.1** (not ticked; gate is CP). Type roles are now `title`, `heading`, `body`, `name`, `label`, `meta`, `small`, `code` (`text-xs`..`text-3xl` stay pinned onto them); old `wordmark`/`page-title`/`profile-name` -> `title`, `screen-title` -> `heading`, `button` -> `label`, `tab-label` -> `small`; `small` is now 12 px and `meta` 14 px. Radii: `pill`, `card` (16), `panel` (12). Avatar lost its `variant` prop, gained size 28, and shows no initials below 28. Pressed Toggle chips fill `--ink`. `textDirection` is in `shared/rules/direction.ts` (not yet used by any screen). PromptBubble/OutputBubble only lost their tail and radius (CP.3 replaces them); the Copy pill text is `--brand` because dark `--on-tint` is now light.
- **2026-12-08 CP.2** (not ticked; gate is CP). The shell is `layouts/TopBar.tsx` (from 640 px) or the phone logo bar plus `BottomNav`; `SideNav`, `IconRail`, `RightRail`, `CurrentUserLink`, `nav.settings` and `rightRail.*` are gone. `main` is `max-w-[1184px]` with no 640 px column, so screens set their own narrower widths (post page 720 px, M3). Home/Feed on `/` scrolls to top and keeps the query. **No UI path to `/settings` until own-profile Edit profile (M5.2) or a link added earlier** (M2.11/M2.12 put sign-out and demo tools there; their e2e must `goto('/settings')`). The current user is still the "Demo user" placeholder (`layouts/MyAvatar.tsx`). `tooltip.tsx` lost its arrow's 1 px radius (caught by the extended class check). Avatar size 20 stays: the gallery's old stacked-liker reference still uses it; drop both in CP.3. Two e2e failures that predate CP.2 were fixed: the gallery's Live row widened `/dev/ui` to 430 px on phones (`relative` on the row; CP.3's `LargeTile` row needs the same if it has `sr-only` text), and the Tabs hit-area locator matched three Friends tabs (`.first()`). The overlay scroll-position e2e can fail once on a freshly started dev server (reads 0); it passed 5/5 repeated.
- **2026-12-08 M2.9** (people, friends, alerts and prefs routes; built, not ticked). Calls: (1) every friend write locks both profile rows in `pairOf` order, so double taps and crossed requests run one at a time; (2) `POST /friends/requests` answers 200 with the `FriendRequest` (crossed: the other request, `accepted`); between friends with no request on record (seed, welcome) it returns an unstored `accepted` one; (3) accept of a declined or cancelled request, and decline of an accepted one, are 409; repeats are 204 no-ops, as are cancel and unfriend with nothing to remove; (4) limits: `/notifications` 50 (max 100), `/friends/suggestions` 5 (max 50), `/users`, friends, friend ids and incoming `LIST_MAX`. **For M2.10:** types and paths are in `shared/data-api.ts` (`IncomingRequest`, `UnreadCount`, `DATA_ROUTES`); a `friend_request` alert keeps only `requestId`, so the "now friends" text (§6.10) comes from `GET /friends/state/:actorId`.
- **2026-12-08 M2.9 review fix round (not ticked).** (1) Friend-request sends are limited to 20 per 10 minutes per person (429 `rate_limited`; **orchestrator call, the owner may override**; `RATE.friendRequests`). (2) The unstored `accepted` request has the stable id `friendship:<userA>:<userB>`. (3) **For M2.10:** `GET /notifications` returns `NotificationWire[]` with `requestStatus?`; show Accept and Decline only for `pending` (this replaces the `/friends/state` call above). `accepted` stays after an unfriend, so a "now friends" line can outlive the friendship. `/notifications` has no cursor: at most 100 rows.
- **2026-12-08 M2.10** (HTTP data layer, hooks, polling, offline, drafts; Dexie removed; built, not ticked). Calls: (1) `session.current()` re-reads after 30 s (get-session first, which extends the cookie, then `/me`); the actor check uses the cached value. (2) A 401 with `bad_credentials` (wrong password at sign-in) is not a session expiry: no subscriber call. `subscribe` also fires on onboarding. (3) Drafts have no session check, so they save after expiry or offline. (4) Only the first feed page is polled and merged into the cached pages (`mergeFeedHead`); more than a page of new posts resets to page 1. (5) Added `useLatestLiker(postId)` (primed by feed pages and `usePost`). (6) `useNotifications` returns `NotificationWire[]` (`requestStatus`; no cursor, cap 100). (7) `useFeed(tab, filter)` caches each pair separately, so M3.5 can call it several times (newest prompts: `prompts`; latest list: `all`; "Live this week" filters `projects` by date and live URL on the client). (8) Demo methods reject `not_found` even when enabled until M2.12. (9) Test helper: `src/data/http/test-server.ts` (msw server, wire fixtures). (10) The architecture secret rule now bans any `process.env` or secret name in `src/`. The CLAUDE.md edits in this task's Files were made by the orchestrator.
- **2026-12-08 CP.3** (not ticked; gate is CP). `post-card/` has `PromptBlock`, `OutputBlock`, `PromptCard`, `PostRow`, `LikersLine`, `PostActions` (`LikeButton`, `CommentLink`); plus `live/LargeTile`, `github/RepoCard` (`status`: loading, error, rate-limited). Props are plain data; View code, Open live app, likers and like are callbacks for M3/M4 to wire. `OutputBlock` shows plain text until M3.3 passes Markdown as children (`output` still sets the direction). New helpers `lib/time.ts`, `lib/bidi.ts`, `lib/useUiDir.ts`; avatar sizes are 28/36/38/44/76. CP.2 follow-ups done (badge tests, avatar ring, `useBreakpoint` is phone|wide, logo scrolls to top). The gallery lost the composer-card reference (no composer card, CLEAN-PASS §3). e2e not run in the worktree (`gallery-a11y` Copy test rewritten for the new block). Verified with `fake-indexeddb` stubbed out of `src/test/setup.ts` for the last run, because the shared `node_modules` had already dropped it.
- **2026-12-08 M2.11** (auth screens, route guard, sign out, e2e harness; built, not ticked). Calls: (1) `next` is left out when it is the feed, travels through `/welcome/create` and `/onboarding`, and is dropped after a deliberate sign-out (a session that ends on its own keeps it). (2) `/welcome*` is guarded by `SignedOutOnly`; it and `RequireSession` do all the post-sign-in, sign-up and onboarding redirects. (3) Offline, the guard keeps the screen (never unmounts what is being typed); a session read that fails shows a Retry screen. (4) Email, handle and GitHub username inputs are `dir="ltr"`, other inputs `dir="auto"`. (5) Added client-side checks with their own messages (empty fields, email shape, name over 60, bad handle, bio over 160, GitHub name); a reserved handle reads "taken". (6) The `/settings` placeholder has the language switch as well as Sign out. (7) Choosing a language in onboarding switches the UI at once and is saved as `locale`; signing in does not apply the saved `locale` to the device (M8.2 to decide). (8) `completeOnboarding` ignores an answer that arrives after the session changed. (9) e2e: global setup wipes `promptpit_e2e` and signs up `member@`/`admin@e2e.test`; a spec that signs out uses `account: 'none'` and its own account. **Open:** the top bar and Profile tab still show the "Demo user" placeholder avatar (`MyAvatar.tsx`); CLAUDE.md still describes e2e mode as "/api mocked by MSW" (only the proxy routes will be, M6.5).
- **2026-12-08 M2.11 review round** (ticked). Public dev/e2e auth secrets are refused off local; offline, the guard keeps the screen only for a signed-in, onboarded session (else an offline notice, so typed onboarding input is lost if the connection drops there); auth fields carry aria-invalid; onboarding has Sign out; e2e global setup refuses a server not on the e2e database.
- **2026-12-08 M3.5** (Shelves home, built ahead of M3.1 to M3.4; not ticked; e2e `home.spec.ts` written, not run). Calls: (1) `HomePage` replaces `FeedPage`; the h1 "Feed" is screen-reader only; tabs and chips are link groups, not `nav` landmarks (the shell has the one navigation). (2) "New posts": the screen holds others' posts newer than the newest it first showed (server times), in all three shelves; the count comes from the `all` feed. (3) Live this week also loads further `projects` pages while they are still inside the 7 days. (4) Large tiles have only their own action (Open live app, else View code, new tab), no link to the post (CLEAN-PASS §5). (5) A failed next page is asked for again only after scrolling away and back. (6) `components/DataStates.tsx` has the shared `OfflineState` and `ErrorState`; `/p/:postId` is still the placeholder. (7) `app.demoUser` is gone; `MyAvatar` and the unread badge read the data layer; `MY_PROFILE_PATH` stays `/u/me`.
- **2026-12-08 M3.5 review round, ticked.** Retry on a failed next page, `authors` in the feed page, focus to Latest posts after the pill; `home.spec` run (18 passed, 2 phone-only skips).
- **2026-12-08 Post page** (not ticked. M3.2, M3.3, M3.4: scope built, tick after the gate. **M4.2 open: inline comment Edit.** Gate pending: the run of home.spec, npm run check and npm run build was stopped for low memory before any of them finished; post.spec passed 24/24 and deps:check passed after the install). Calls: (1) no generic PostCard or postBodies map: PostDetailPage composes PostHeader, Caption, PostBody; Back is history back, or home when opened directly. (2) More has Delete only (author or admin) until M3.8; delete goes home. (3) Markdown images render as links (nothing loads from pasted addresses); headings are all one size; if the Markdown chunk fails, the output shows as plain text. (4) Video posts store no title or image, so they show a tint and "<Provider> video"; play autoplays. (5) A link card always goes to the post URL, not preview.url. (6) The likers line is plain text until M4.1 passes onOpen. (7) Send is secondary (Open live app is the card primary); a typed comment survives going offline. (8) From M3.1 only linkify, parseVideoUrl, embed URLs and hostOf exist (src/lib/urls.ts); lightbox overlay view removed. (9) textDirection counts a URL as Latin letters, so a short Hebrew caption with a long URL lays out left to right (follows SPEC §9; owner may want URLs skipped).
- **2026-12-09 M3.6 and M3.7 composer, ticked.** Calls: (1) `ComposeOverlay` is replaced by `ComposerDialog` (registered for `compose`); `ComposerPage` is the phone screen (own Close, `h1`, Post pinned to the bottom) and from 640 px redirects `/compose[?type=]` to `/?view=compose[&type=]` (replace), so the New post button needs no change and never stacks a second entry. (2) Prompt and output fields use the prompt-block and output-block looks (SPEC §7.4 Composer row amended; not the old 2 px `--brand` border); the prompt textarea is `dir="ltr"` like the post, caption, output and model keep `dir="auto"`, URLs `ltr`. (3) Draft wiring (restore, 500 ms save, flush on unmount and on a failed send, clear on success, quota message) is in `useComposer` from M3.6, because the unauthenticated test needs it; M3.7 added Discard (ConfirmDialog, then the form closes) and the quota text. A late-arriving draft never overwrites what was typed first; offline the last known person keeps owning the draft. (4) Never reset the in-flight guard after a success, so a late second click cannot post twice; the server still does not deduplicate. (5) `parseGitHubRepoUrl` and `isHttpUrl` (M3.1 items that were missing) are in `src/lib/urls.ts`; `repoRefFromUrl` builds the RepoRef. A GitHub URL in a Link post becomes `repo` (so it shows the repo card), the live-site field fills `repo.liveUrl` with `liveUrlSource: 'author'`. (6) **Waits for M6:** no repo or live-site lookup (no `Live site found` tile in `--success`, no snapshot); the optional live-site field is always shown once a repo is read. (7) The post page, not the feed row, is where a new prompt post is checked in e2e (prompts leave the Latest posts shelf). (8) `pp:posted` also leaves a 3 s memory so a feed that mounts after the composer closes still scrolls to the top (`useScrollToTopOnPosted` in `HomePage`). (9) The type pills are `aria-pressed` buttons, not a radio group. e2e `compose.spec.ts` deletes every post it makes through the API.
- **2026-12-13 IM.12, RC.1, RC.2 ticked; RC started early** (owner: "yes" to starting RC.1 in parallel with IM.9; RC.1–RC.3 use no IM code). Calls and notes for later tasks:
  - **IM.12:** `npm run lambda:install` is needed once per clone or worktree before `npm run check` (CLAUDE.md updated, owner-approved). `build.mjs` also runs `npm audit signatures` on the shipped packages and removes `@img/sharp-wasm32` and `@emnapi`. The Lambda re-reads the original's `state` tag after its Put; the race closes only because `setStateTag` tags originals first, then thumbs (IM.9).
  - **RC.2:** `previewOf(m, handleOf)` takes a second argument (mention tokens shown as `@handle`), cuts text at ~140 chars, and has a sixth key `chat.preview.system` with the `system` payload: RC.4 adds it to `ConversationRowWire.preview`, RC.14 adds en/he copy (`chat.system.<kind>`) and tests the system preview. `nextOwner` falls back to a blocked active member; `undefined` only when nobody is active. `unreadIn`/`canEdit` test `system`, not a missing `authorId`.
  - **Before RC.6:** decide how the membership-period predicate (`visibleIn`) is applied in SQL for pages of 30 (no filtering in JS after paging), and stamp `joinedAt`/`leftAt` and message times from one JS `now` (Postgres keeps microseconds, `visibleIn` compares milliseconds).
- **2026-12-13 IM.9 ticked** (5 review rounds; `npm run check` on phase-1 after the merge: 189 files, 3835 tests). Calls and notes for later tasks:
  - **Staging key (owner decision 2026-12-13):** the presigned POST targets `uploads/<id>`; `complete` locks the media row (`SELECT … FOR UPDATE`, `SET LOCAL lock_timeout = '3s'` → 409 "try again"), checks the staging object, `copyIfMatch` to `media/<id>` on the checked ETag, deletes staging, then marks ready. Recovery (staging gone, `media/<id>` present) runs the same checks. `BlobStore` gains `copyIfMatch` and `head().etag`; `setStateTag` tags originals first, then thumbs. S3 client: connect 3 s, request 5 s, 2 attempts.
  - **GIF side cap (owner decision 2026-12-13):** 1600 px per side, server (`checkUpload`) and browser (`ImageError('gif_too_wide')`). **IM.17** (or the first task that maps `ImageError` codes to copy) adds en/he text for `gif_too_wide`.
  - A non-ready row is `not_found` for everyone, owner included. `media_invalid` has two messages ("not arrived yet, retry" keeps the row; "refused" deletes it); the UI maps the reason, never the text. `DELETE` of attached media → 409.
  - **IM.10 attach:** the stale-row sweep no longer holds `lockPerson`. Attach must take the row with `update media set attached_at … where id = ? and attached_at is null and status = 'ready' returning` (or `for update`) and answer `invalid_input` when no row comes back, never a 500 from a `post_images` FK error. Consider refusing a row near 24 h old. Tag with `setStateTag` (originals first).
  - **Owner AWS step (pending):** `npm run aws:setup -- --dev --bucket promptpit-k7q2x --profile lesson --region eu-north-1 --apply`, then `--verify`, then `npm run test:s3` (new lifecycle rule `expire-uploads`, `uploads/*` in the app policy and its `s3:ListBucket` prefix). Same for production when it is set up. Until then `--verify` fails on the policy and a `complete` before arrival gives 500 on the dev bucket. IM.23's Lambda trigger must stay `s3:ObjectCreated:*` (the copy fires `ObjectCreated:Copy`).
- **2026-12-13 RC.3 ticked.** Calls and notes for later tasks:
  - `RoutedEvent` is a plain structural union (no index signature), so `interface` wire types are accepted. **RC.4:** type the parameter as `ServerEvent` and add a type-level test `audienceFor(x as ServerEvent)`.
  - **RC.4:** `alert.changed { unread }` names no recipient, so `audienceFor(e, recipientId?)` returns `null` without it. `Publisher.publish(e, recipientId?)` (or `publishTo(userId, e)`) must carry the recipient from `Outbox.alertChanged(userId)` / `flush`, or every alert is dropped silently.
  - **RC.5:** `AudienceContext` is `{ members(id), friends(userId), showsOnline(userId), connected(): Iterable<ID>, blocked(userId) }`. The plan's `presenceFriends` loader is now `friends` (all friends); presence goes only when both people have `showsOnline` on. `createHub` loaders add `showsOnline` (read `profiles.show_online` only on a cache miss, ruling 4; invalidated through `invalidateUser`, RC.7); `hub.onlineFriends(me)` uses the same both-on rule. `connected` is only used for the `everyone` audience; the hub skips people with no sockets for the others. A hub test must cover a former member who still has an open socket (gets no `message.new`).
  - `presenceMs` is the online window, not a refresh timer (ruling 3). `typingServerMinMs` throttles per person and conversation. `read` goes to all members (the reader's other tabs too).
  - Do not write the word "WebSocket" in `shared/`, `src/` (except `src/data/realtime.ts`) or `public/`, even in comments: the RC.1 architecture test matches it.
- **2026-12-13 IM.10 ticked** (2 review rounds; `npm run check` on phase-1 after the merge: 190 files, 3909 tests). Calls: `lockMedia(tx, ownerId, ids)` locks only the caller's rows in id order with `SET LOCAL lock_timeout = '3s'` (55P03 → retryable `conflict`); `writeImages` locks `removed ∪ added` before any delete; tagging is the last statement in each transaction; attach with no blob store → `conflict`/`uploads_paused`; rows older than 23 h are refused on attach. Repos take `blobs` as a thunk called only when ids exist; `routes/blobs.ts` `blobStoreOf(deps)` caches the store or its absence. `console.error` with the error name only (`logFailure` lives in `server/`). `edit-post.ts` `PatchField` excludes `images` until IM.17. Account deletion still cascades media rows without deleting objects: IM.11 orphans catch them.
- **2026-12-13 IM.23 owner decision:** one thumbnail Lambda and role per environment (`promptpit-thumbnails` for production, `promptpit-thumbnails-dev` for `-dev`), each role reaching only its own bucket; runtime `nodejs26.x`. The IM-spec "Thumbnail Lambda" dev-bucket text changes with IM.23. The pending owner `aws:setup --dev --apply` step now needs `npm run lambda:build` first and also deploys the dev Lambda and its trigger.
- **2026-12-13 IM.23 ticked** (3 review rounds; `npm run check` on phase-1 after the merge: 190 files, 3965 tests). The Lambda step is idempotent (writes only on drift, code update only when the zip SHA-256 differs from `CodeSha256`), retries `create-function` only for a new role, and `--verify` requires exactly one inline policy and only `AWSLambdaBasicExecutionRole` on the role, no wildcard bucket ARN, and no thumbnail trigger of either environment on `-test`. `renderLambdaPolicy` takes one bucket.
  - **Owner step (pending, replaces the IM.9 one):** `npm run lambda:build`, then `npm run aws:setup -- --dev --bucket promptpit-k7q2x --email <address> --profile lesson --region eu-north-1` (dry run), the same with `--apply`, the same with `--verify`, then `npm run test:s3`. This applies the IM.9 `expire-uploads` rule and the `uploads/*` IAM changes and deploys `promptpit-thumbnails-dev` with its trigger on `promptpit-k7q2x-dev`. Production (IM.23a) after RD.5.
  - **Seed images (later task):** the stale rule of `media:orphans` deletes unattached rows older than 24 h, seed rows included. A seed image must be attached (set `attached_at`), or the stale rule must exclude `is_seed`.
- **2026-12-13 IM.11 ticked** (2 review rounds). The script reads ids from `promptpit` and, locally, also `promptpit_e2e` (an object is an orphan only when no database has its row); the stale cutoff uses the database clock; the stale DELETE re-checks unattached, age, post-image and avatar references and deletes objects only for rows it removed; `BLOB_STORE` other than `s3` is refused; keys outside `uploads/`, `media/`, `thumbs/` are never touched. `npm run check` after the merge: 3985 passed, 1 failed: `src/features/people/FriendButton.test.tsx` "an incoming request has Accept…", which passes alone (12/12) and failed the same way under load on 2026-12-13 in the IM.9 worktree; `src/features/settings/settings.test.tsx` "shows what is connected…" flaked once the same way. **Open: a load-flake fix task for these two web tests (do not weaken them).**
- **2026-12-13 RC.4 ticked** (2 review rounds; `npm run check` on phase-1 after the merge: 194 files, 4076 tests). Migrations `0004_chat` and `0005_chat_no_time_defaults` (no SQL default on `conversation_members.joined_at` or `messages.created_at`: stamp both from one JS `now`). Accepted deviations: `conversations.created_by` nullable with `set null`; no SQL length check on `messages.body` (mention tokens); `uploadRequestSchema` refuses `kind: 'message'` and `readKey` answers `not_found` for message media until RC.8 ships the membership-period read rule in the same commit; `before`+`after` refused together; `feed.posted` keeps `authorId` (its actor). `Outbox.add` refuses `alert.changed`/`pong` (use `alertChanged(userId)`); `Outbox.invalidateUser(id)` runs with conversation invalidations before any event. `MemberWire.user` (former members too), `ChatPreview.users` for system previews, `avatars` ≤ 2 (direct: `[other]`). Notes for later tasks:
  - **RC.6:** `editMessageSchema` lets `''` remove text or code; run `messageHasContent` on the merged message and answer `invalid_input`. `clientId` is unique per author across conversations: a hit in another conversation → `invalid_input`; return the stored message only for the same conversation. Enforce the `avatars` cap.
  - **RC.7:** when the last member leaves and the conversation is deleted, delete its `mentions` rows (`source_type='message'`, no FK) in the same transaction. Deleting an owner's account cascades their membership: run `nextOwner` there, or compute it when an ownerless group is read. Call `Outbox.invalidateUser` for both people on unfriend, accept and `showOnline` changes.
  - **RC.8:** `NotificationWire.conversationName?`, `conversationId?`, `messageId?` (already in its Files).
  - **RC.11:** a frame with a known `t` that fails to parse (a newer server's enum value) invalidates `messages(conversationId)`.
- **2026-12-13 Load-flaky web tests fixed** (closes the open item from the IM.11 entry). `FriendButton` had a real race (a second tap between the action and the re-render acted on the old state): the buttons now stay held until the new state shows (1.5 s safety release). `src/test/setup.ts` `asyncUtilTimeout` 3 s → 10 s (measured 0.4–1.4 s per whole-app render step under load). `npm run check` after the merge: 194 files, 4077 tests, while two implementers worked.
- **2026-12-13 RC.5 ticked** (2 review rounds, one blocker fixed: a queued `message.new` reached a member added after it; `fanOut` now applies `visibleIn([{ joinedAt }], createdAt)` to `message.new`/`message.edited`). `npx vitest run --project server api/_realtime shared` after the merge: 594 passed; implementer's `npm run check`: 4122 passed. API: `HubLoaders { members(id): Iterable<{ userId, joinedAt }> (active members, current period start), friends, showsOnline, blocked }`; `createHub(loaders, now?)`; `getHub()` singleton starts fail-closed (sends nothing, logs once) until `setLoaders`; `add(userId, sessionId, socket, expiresAt)`, `remove`, `touch`, `isMember` and `onlineFriends` (Promises), `size`, `cacheSize`, `closeAll`, `idle`; `WS_CLOSE` lives in `shared/rules/realtime.ts` (4001, 4003, 1008, 1001, 1011). Empty member lists are never cached. Notes for later tasks:
  - **RC.6:** widen `RouteDeps.hub` to `() => Publisher & Pick<Hub, 'onlineFriends' | 'isMember'>` (the global `getHub()` in route tests has fail-closed loaders). Tests with a real hub await `hub.idle()`. `GET presence` uses `await onlineFriends(me)`.
  - **RC.7 and every write:** run `Outbox.flush` right after the commit, with no `await` between (until the flush, the fast path still uses the old member list). Every path that deletes a user (account deletion, demo unseed) calls `closeUser` and invalidates that user's conversations, not only sign-out, password change, block and reset.
  - **RC.9:** call `getHub().setLoaders(dbLoaders)` once at startup (not `createHub`); call `hub.remove` on every close (also after `terminate()`), `hub.touch` on each protocol pong and each frame, `closeAll(1001)` at shutdown; `await hub.isMember(...)` and drop the frame on rejection. Limit typing frames per socket and bound the throttle map: a conversation with no active member is re-read from the DB on every `isMember`.
  - **RC.11:** the hub sends no current presence to a new socket: invalidate `presence` on every open, including the first.
- **2026-12-13 IM.14 ticked** (2 review rounds; `npm run check` on phase-1 after the merge: 197 files, 4168 tests). `DataLayer.media`: `process`, `upload(img, kind, onProgress, signal?)` (ticket → XHR multipart POST to `uploads/<id>`, `file` last → `complete` with retries for "not arrived" and lock timeouts; a failed or stopped upload discards its own row), `remove` (`not_found` = success), `urlFor`, `usage`; `useMediaUsage` (`keys.mediaUsage`); new route `GET /api/data/media/usage` (ready + pending bytes, seed and swept rows excluded). `DraftsRepo.restore(userId) → { draft, expired }` (HEAD per image, redirect not followed; `opaqueredirect`/302 = exists). New reason `upload_failed` (client only). Rule: `XMLHttpRequest` only under `src/data/`. Notes for later tasks:
  - **IM.17 (composer):** call `drafts.restore` (not `get`) and show "Some images in your draft expired" when `expired`; map `upload_failed`, `media_invalid`, `quota_exceeded`, `uploads_paused`, `offline` and the `ImageError` codes (`gif_too_wide` included) to en/he copy; enable the image edit control (`edit-post.ts` `PatchField` excludes `images` today).
  - **IM.17 and IM.20:** invalidate `keys.mediaUsage` after a post delete, an edit that removes images, and an avatar replace or remove.
- **2026-12-13 RC.6 ticked** (3 review rounds, two blockers fixed: a racing first direct send could store a message nobody could see; a departed member saw people who joined later). `npm run check` on phase-1 after the merge: 199 files, 4252 tests. Calls:
  - **Visibility in SQL:** `visibleToSql(userId)` (an EXISTS over the reader's periods, mirroring `visibleIn`) in every query that returns or counts messages; keyset paging on `id`, pages of 30, no JS filter after the page; `shared/rules/__fixtures__/visibility-cases.ts` runs against both `visibleIn` and the SQL.
  - **One `now` per write, taken after `lockPerson`;** a message is stamped `max(now, seat joinedAt)` (direct: all active seats; group: the sender's seat). `insertMessage` ids come from `newId()`, so ids and `created_at` agree only without an injected clock.
  - **Orchestrator ruling: a former member is read-only.** Send, edit and delete of their own messages after leaving → `forbidden`/`not_member` (RC-spec §5 "read-only access" wins over §4 "delete your own message at any time").
  - **A departed caller** sees only members whose periods overlap theirs, `active` as it was when they left (`wasInFor`), avatars by the same rule, no `lastReadMessageId` of others. **Accepted limit:** `role` is the current one, so a departed caller can see an owner handover after they left (no role history is stored; RC.7 may derive it from system lines).
  - `markRead` is one conditional update (never backward); `PUT read` 204; 23505 on `(author_id, client_id)` re-reads the stored message with no event; send answers 200 for new and retried messages; `images` refused until RC.8; first send emits `conversation.changed`; `RouteDeps.hub` is `() => Publisher & Pick<Hub, 'onlineFriends' | 'isMember'>`; `RATE.messages = { max: 60, windowMin: 1 }`.
  - **RC.8:** message delete removes `message_images` rows only; it must also delete the media rows and objects (attached media keep `attached_at`, so `media:orphans` never removes them).
  - **Load flakes seen today, passing alone:** `api/_data/routes/media.db.test.ts` (two rate-limit tests, 15–16 s), `api/_auth/signin-limit.db.test.ts` (12 s), `src/app/shell.test.tsx`, `LiveViewer.test.tsx`, `auth.test.tsx`. Watch them; a fix task if one repeats.
- **2026-12-13 IM.16 ticked** (2 review rounds; after the merge a combined type error with RC.6 — the chat shared-post query lacked `media.thumb` — fixed in `2be96a9`; `npm run check`: 201 files, 4305 tests). `PostImageView.thumbReady` (true only for `thumb = 'ready'`); under reduced motion a GIF without a ready thumbnail is a `bg-surface` placeholder with a play button and no `<img>` until pressed, in the grid and the viewer. The client wire schema now parses `image` posts and `images` on prompt and link posts (it refused every image post before). Viewer keys via `onKeyDown` on the popup (ignores IME and fields); Previous/Next stay with `aria-disabled`; counter `aria-live`. Open items:
  - **GIF thumbnail never checked (fix task, before IM.22):** the server checks a thumbnail only on `?v=thumb`, and the grid loads a GIF's original, so `thumb` can stay `unknown` and reduced-motion readers always see the placeholder. Plan: in `src/data/`, when a post page has a GIF with `thumbReady` false, send one HEAD to `/api/data/media/<id>?v=thumb` (redirect not followed; the server throttles to once a minute per id and settles `ready`/`none` within 5 min), and refresh the post after.
  - **At the IM gate:** a real-browser layout pass of the grid at 390, 640 and 1280 px, en and he, light and dark (ui-verifier); dev-gallery image cards (1–4 images, a GIF, a prompt post with Screenshots) with IM.21 seed media or IM.22.
- **2026-12-13 RC.7 ticked** (2 review rounds, one blocker fixed: turning `showOnline` off lost the `online:false` event when the hub queued it). `npm run check` on phase-1 after the merge: 203 files, 4381 tests. Calls:
  - **Named-person events:** `audienceFor(e, recipientId)` gives `{ kind: 'user' }` for `presence` and `conversation.changed` when a recipient is given; `Outbox.addTo(recipientId, event)` sends them after the invalidations. Used for: hiding presence (each friend gets `online:false`), unfriend (each gets the other's `online:false`), the removed person and the leaver (`conversation.changed`, also when the conversation is deleted), mute (caller only).
  - **Lock order person → conversation row (`FOR NO KEY UPDATE`) → one `now`** in group writes and in RC.6 `send`, `sendDirect` (existing conversation), `edit` and `remove` (`lockForWrite`): a send racing a removal can no longer store a message after `left_at`.
  - Groups: ≥ 2 friends, ≤ 20 active, blocked don't count, name ≤ 60; owner leaving → `nextOwner` (blocked fallback); an ownerless group's derived owner is written on its next group write; the last leaver deletes the conversation, its message mentions, `message_images` and media rows, and the objects after commit. `hub.isOnline(userId)` added (optional in `RouteDeps.hub`). `demo.ts` reset closes seed sockets right after `unseed` and invalidates after the welcome package; `unseed` runs `repairConversations` and leaves image objects to `media:orphans`. No account-delete route exists yet: a future one must close the user's sockets, invalidate their conversations and run the ownerless repair.
- **2026-12-13 IM.17 ticked** (2 review rounds; `npm run check` on phase-1 after the merge: 206 files, 4456 tests). Every upload ends attached or deleted: Remove, Discard, unmount (abort), retry, 5th pick, Video (images deleted after the post), edit dialog closed without saving, and Back during an edit save (deletes only if the save failed). Shared hook `src/features/composer/useImages.ts`. A Text post with images is sent as Image (pressing Text shows "Remove the images to make a Text post"). Refused posts map `uploads_paused` and an expired image to their own copy; "uploads paused" uses the IM-spec §3 text and offers no Retry. Paste keeps text from Office apps; file drops are handled in every type. `tests/e2e/composer-images.spec.ts` runs only with `PP_E2E_S3=1` (after the owner AWS step). Open for the IM gate: dev-gallery entries for `ImageThumb`/`ImagesField`, and the real-browser layout pass.
- **2026-12-13 RC.9 ticked** (2 review rounds; `npm run check` on phase-1 after the merge: 208 files, 4516 tests). `server/realtime.ts` (`createUpgradeHandler`, `realtimeFromEnv`, `closeRealtime`, `TypingThrottle`), `api/_realtime/loaders.ts` (`dbLoaders`, `liveHub` installs the loaders once, also lazily from the dev bridge and the route entries). Calls:
  - **Production wiring fixed:** `dataRoutes` and `api/auth/index.ts` now pass `hub: liveHub`; before this, production routes published to no hub. Route tests still inject their own hub (`createTestApp`), default `noopPublisher`.
  - Upgrade: path `/api/ws` → exact `Origin` (403) → cookie (401) → `findSession` with `disableRefresh` (blocked 403). `perMessageDeflate: false`, `maxPayload: 1024` (1009), binary 1003, `autoPong: false` with client pings counted in a 50 frames/s burst limit (1008), send buffer cap 512 KB (socket cut), ping 25 s, drop 60 s, typing ≤ 1 per 2 s per (person, conversation) and ≤ 4 per 2 s per socket, throttle map ≤ 10,000 keys.
  - The hub remembers closes for 60 s: an upgrade that checked its session before a `closeSession`/`closeUser` is refused (4001/4003). Shutdown: upgrades in progress get 503, sockets 1001, stragglers terminated after 2 s. Admin reset closes sockets right after the first session revoke.
  - CSP `connect-src` gets the `wss://` (or `ws://` for http) origin via `socketOrigin()`. The origin is read on every response; a misconfigured production process exits at its first request.
  - `vitest.config.ts` `DB_TESTS` += `server/**/*.db.test.ts` — **RC.24:** name it in CLAUDE.md's `db` project description.
- **2026-12-13 IM.18 ticked** (2 review rounds; `npm run check` on phase-1 after the merge: 210 files, 4570 tests). Crop overlay `avatar` (drag computed from the drag start, zoom 1–4, arrows move 8 **preview** px — what the person sees — `+`/`-` 0.1); 256×256 avatar upload then profile patch; every failure path discards the upload; Cancel held while the patch runs; Remove photo is a danger outline behind `ConfirmDialog`; files > 15 MB refused before the crop; `avatarSources(user)` replaces `avatarSrc` (uploaded → GitHub → initials, no loop). New admin-only `GET /api/data/media/cohort` (`usedBytes`, `cap`, `uploadsThisMonth`, `uploadsCap`; seed excluded; UTC month) with `useMediaCohort`; `keys.mediaCohort` invalidated with every `keys.mediaUsage`. Under reduced motion a picked animated GIF previews as its first frame.
- **2026-12-13 RC.10 ticked** (2 review rounds; `npm run check` on phase-1 after the merge: 4614 of 4615 passed; the one failure, `server/realtime.db.test.ts` "shutdown > cuts, after 2 s, a client that ignores the close frame", also failed once when its file ran alone and passes in isolation: order or timing dependent within the file, fix task sent to the RC.9 implementer). Calls: likes, comments, posts, mentions, notifications and friends publish through an `Outbox` flushed right after the commit (`flushOutbox(db, opts, outbox)`); `alert.changed` once per person per request with counts from one grouped query (`unreadAlertCounts`), none when the publisher is the no-op one; one `unreadAlerts` rule (`events.ts`) used by chat and notifications; demo simulation passes the hub; comment edit and delete lock post → comment before reading counts or alert recipients. Notes:
  - **RC.11:** treat `alert.changed` as a hint: set the value and also invalidate `keys.unread` (two near-simultaneous writes can deliver counts out of order).
- **2026-12-13 Flaky shutdown test fixed** (`8413e59`). Cause: one socket server per process is shared by all tests, and `closeRealtime`'s grace timer from an earlier test terminated every client of that server, including the next test's. `closeRealtime` now terminates only the clients of the hub it closes (a `WeakMap<WebSocket, Hub>`); a regression test covers two hubs. `server/realtime.db.test.ts` passed 41/41 three times in a row after the merge.
- **2026-12-13 IM.19 ticked** (2 review rounds, one blocker fixed: a new ref callback each render moved the caret to the end on every key in the comment editor). `npm run check` after the merge: 4695 of 4696; the failure, `src/features/post-card/edit-delete.test.tsx` "says \"You can't change this post.\"…", passed alone twice (35/35): a load flake, added to the watch list. `MentionInput` (`value` stored, `onChange`, `maxLength` measured as shown, `candidates?` for RC.16), `MentionPicker` (≤ 6, friends first, niqqud-insensitive, `ModelCombobox` styles), `useMentionState`; captions and comment fields are now `role="combobox"` (accepted ARIA deviation required by IM-spec §4; all unit and e2e locators updated, e2e not yet run). Unknown-person tokens stay tokens; pick/remove use `execCommand` so undo works; `fieldErrors`/`buildInput` take a `Measure { handleOf }`. Open for the IM gate: dev-gallery entry and a real-browser check of the mirror alignment and picker placement; run the e2e specs whose locators changed (`compose`, `composer-images`, `home`, `links`, `post`, `tests/e2e-pwa/pwa`).
- **2026-12-13 IM.20 ticked** (2 review rounds, one blocker fixed: the `#c-<id>` anchor re-ran on every overlay open/close and stole focus). `npm run check` after the merge: 4729 of 4730; the failure was `vite/api-dev-plugin.test.ts` "upgrade for /api/ws with the real server/realtime.ts" (timed out at 5 s once in two isolated runs: the first `ssrLoadModule` of the real module is slow and logs `UPGRADE /api/ws failed (Error)`) — fix task sent. `MentionText` (token → `/u/<current handle>` link with `<bdi dir="ltr">`, unknown → `@unknown`, loading `@…`), `MentionPreview`; comment anchor acts once per arrival (not on overlay changes, not on Back/Forward); accepted deviation: under reduced motion the 2 s comment mark stays but does not animate (a colour change is not motion); `prefs.setAlerts(me.id, { mention })` (the plan's `prefs.update` does not exist); Mentions setting "Mentions in posts and comments" / "אזכורים בפוסטים ובתגובות", on by default. Known limit: `useComments` returns the newest 500 comments, so an anchor to an older comment does nothing. Notes for RC.8: add `conversationId`/`messageId` to the client notification wire schema, a message case in `mentionKey` and `pathOf`, a new alert key.
  - **Load-flake watch list, second failure:** `src/features/composer/composer-images.test.tsx` "…announced again by clearing the live region first" (RC.10 and IM.20 runs) — fix task due.
- **2026-12-13 RC.11 ticked** (2 review rounds, two blockers fixed: no restart after a 4001 close for a still-signed-in user; catch-up could skip messages when a live one arrived mid-paging). `npm run check` after the merge: 4808 of 4810; the two failures are the known flaky tests under a fix task (`composer-images` live region, `vite/api-dev-plugin` real-module upgrade). `src/data/realtime.ts` `createRealtime` (states, backoff, 10 s connect timeout, JSON ping 25 s / pong wait 10 s with close 4000, hidden tab keeps the socket, visible/online reconnect at once; 4001/4003 → `stale()` + session re-read, restart when the same user is still signed in). Catch-up on every reopen: `after=` paging from a fixed cursor (≤ 50 pages), then each active thread's newest page is re-read (orchestrator ruling: edits and deletes made during an outage show); first open refreshes the polled keys. Polling only while the socket is down (`poll(live)`). `@/data` exports only `ConnectionState`, `useConnectionState`, `useLive`; RC.12's `chat.typing` uses `realtimeOf(queryClient)?.sendTyping(id)` inside `src/data/`. Cache shapes RC.12 follows: `messages(id) = { items oldest first, hasMore = older remain }`, `typing(id) = string[]`, `presence = string[]`. `quietSocket()` is part of `sessionHandlers()` in `src/data/http/test-server.ts`.
- **2026-12-13 Two more flaky tests fixed** (`8fe9613`). `vite/api-dev-plugin.test.ts` real-module upgrade: the first `ssrLoadModule('/server/realtime.ts')` (better-auth, drizzle, zod, ws) takes 4–6 s cold, up to 11.6 s under load, inside a 5 s test; it is now loaded once in `beforeAll` with its own 60 s limit (the logged "transport was disconnected" was the aftermath of the timeout). `composer-images.test.tsx` live region: the real 50 ms announce timer fired before the assertion under load; the test now uses fake `setTimeout` and advances 50 ms. Both passed 10/10 under a CPU burner; after the merge 3/3 and 2/2. Note: `logFailure` logs only the error name, which hides causes like this one.
- **2026-12-13 RC.8 ticked** (2 review rounds). `npm run check` after the merge: 4858 of 4860; the failures (`edit-delete.test.tsx` prompt-post edit at 15 s, `settings.test.tsx` "offers Retry") pass alone (74/74) — fix task sent. Message images: `kind: 'message'` uploads; `readKey` serves a message image only through `message_images` ⋈ `messages` (not deleted) on `visibleToSql(viewer)`, the owner before attach, `not_found` otherwise; attach in `insertWithParts` follows IM.10 (lock order person → conversation → media); message delete removes mentions, unread alerts, `message_images`, media rows and objects after commit. Mentions in messages only of members whose period covers the message time (`mentionableIn(tx, id, at)`); alerts ignore mute (RC-spec §6) and respect `prefs.mention`; `deleteConversation` sends `alert.changed` to holders of deleted unread alerts. `NotificationWire.conversationName` is the current name (orchestrator ruling: consistent with the RC.6 list for former members). `visibleToSql` moved to `api/_data/repos/chat-visible.ts`. `syncMentions(tx, source, stored, now, outbox?, allowed?)`; `MentionSource` is a discriminated union. Notes:
  - **RC.12/RC.16:** client upload types still exclude `'message'` (`src/data/repos.ts`, `src/data/http/media.ts`).
  - **RC.13:** chat mention alerts link to `/messages/:id#m-<messageId>`; the e2e must check the `#m-` landing.
  - **RC.18:** alert keys `alerts.mention.group`/`direct`, `describe.ts` `mentionKey` and `pathOf` are done.
- **2026-12-13 Owner: MK may start alongside IM and RC** ("maybe we can add the MK also in parallel?"; owner rule "do the recommended"). Orchestrator ruling: still ≤ 2 implementers (machine limit), so MK tasks fill a free slot when they share no file with the work in progress — first MK.1 ∥ MK.2, then the server/schema tasks MK.3–MK.7 (migrations stay serial across milestones); MK.8 waits for RC.12 (`src/data/`); UI tasks of RC (RC.13–RC.20), IM and MK (MK.9–MK.15) take turns in one serial line (shared `src/i18n/*.json`). M6.3 and M6.6 are done, so MK.5 and MK.10 are unblocked.
- **2026-12-13 Owner: "wait with starting MK until the others are finished".** The previous entry is withdrawn: MK starts only after IM and RC are finished, as the original order says.
- **2026-12-14 IM.21 ticked** (2 review rounds). Full `npm run check` on a quiet machine after the merges (2308 s): 4901 of 4902; the IM.21 seed test, `signin-limit.db.test.ts` and `harness.db.test.ts` that failed under load all passed; the one failure, `src/features/github/highlight.test.ts` "colours a source file…" (Shiki output without colour spans, 1.8 s), passed alone 6/6 — first failure, on the watch list. Seed: 6 image posts (2 prompt + screenshot, 2 link + screenshot, one with 3 pictures, one animated GIF), 3 avatars, mentions on posts with and without images; flat generated art only, 108 KB; rows `is_seed`, `ready`, `thumb='ready'`, `attached_at` set; objects `attached` under `media/`/`thumbs/`. Without a blob store the seed skips image posts and avatars (says so) and a later run with a store adds them. Demo reset: rows → close sockets → seed → object delete (failure only logged).
  - **Owner step — seed ids changed (accepted deviation):** seed people now have ULID ids (`01SEED…`, `SEED_VERSION` 3) because mention tokens accept only ULIDs (real users are ULIDs; `u-maya` could never be mentioned). A database seeded before needs `npm run db:unseed` then `npm run db:seed` (locally, or Settings → Demo tools → Reset, which also reapplies the welcome package). `db:unseed` + `db:seed` removes friendships, requests, chat seats, likes and comments between real accounts and seed people and does not reapply the welcome package. Production (Neon) probably has no seed yet (RD.5 not done); if it has seed v2, this is an owner decision before RD.5.
  - Seed media keys are shared by every database on the `-dev` bucket: unseeding one database removes objects that another still points at; `db:seed` or the dev reset puts them back.
- **2026-12-14 More load-flaky tests stabilised** (`f97e9f5`): `edit-delete.test.tsx` warms all its lazy chunks in `beforeAll` and asserts the dialog is gone before the typed text; `settings.test.tsx` drops two 4 s local waits that were below the 1 s retry plus render under load; web `hookTimeout` 60 s for app warm-up hooks (measured 3–7.5 s cold, > 10 s under load); `UiGallery` uses the 15 s project limit. No assertion weakened.
- **2026-12-14 RC.12 ticked** (2 review rounds, two blockers fixed: a thread refetch dropped messages that arrived during the GET — the query now reads the cache after the await and `mergeNewest` keeps newer cached items; the send queue could post a cleared or discarded entry, or the previous person's message after a session switch — each send now stores the session epoch and is refused with no request when it differs). Full `npm run check` after the merges: 222 files, 5028 tests, all passed. Accepted deviations: the queue lives in each data layer (`createChatQueue`), not a module-level Map; `PendingSend` adds `authorId`, `error`, `epoch`; `ChatRepo` adds `pendingSends`, `onPendingChange`, `retry`, `discard`; `unreadCount(): Promise<number>`; `usePendingSends()` returns the array (RC.16 uses `.length > 0` for beforeunload). Other rulings: a fetch `offline` error while the browser is online retries every 5 s; `conflict` is transient only for `{ userId }` (first direct send) targets; after the first direct send the remaining `{ userId }` sends are retargeted to the new conversation; message images take the post image pipeline (GIFs kept, downscale on decode).
  - **For the chat UI tasks (RC.13–RC.20):** `useMessages(id, { withUser })` shows pending sends of an unsent `to:<userId>` thread; offline, `useMessages` returns `status: 'offline'` **with** the cached `data` and the pending sends after it, so the thread must render data in that state; a pending message that shares a post carries `pendingSharedPostId` (show a placeholder).
  - **Open nits:** `presence.ts` — two quick privacy changes that both fail can restore the first optimistic value (fix in RC.20: when the newest change fails while an earlier one was in flight, invalidate `keys.privacy` instead of restoring); `chat-cache.ts` — an empty newest page keeps all cached items (harmless while deleted messages stay as tombstones). A `MaxListenersExceededWarning` on BroadcastChannel shows in test runs (not yet traced).
- **2026-12-14 IM.16 follow-up: GIF thumbnail check** (`971eb98`, 2 review rounds). `src/data/http/gif-thumbs.ts`: for a GIF with `thumbReady` false, HEAD `/api/data/media/<id>?v=thumb` (runs `nextThumbState`) at +3 s, +23 s, then every 61 s, and a post read after each look; on ready it patches the post, feed, `userPosts` and `userProjects` caches. Stops on 404, sign-out, 6 min, or (after at least 2 looks) when the later of `editedAt`/`createdAt` is over 5 min 5 s old. At most 7 HEAD + 7 GET per GIF per reader; a JSON status for `?v=thumb` could remove the extra post read later.
- **2026-12-14 `highlight.test.ts` fixed** (`f311fc0`). It failed alone on phase-1: Shiki's JavaScript regex engine compiles patterns on first use, and on a busy device the first line passed Shiki's 500 ms per-line limit, so the rest of the line became one plain token (real users on slow phones too). After a grammar loads, one warm-up line is tokenized with no limit; the file's lines keep the 500 ms limit.
- **2026-12-14 RC.13 ticked** (2 review rounds). Full `npm run check` after the RC.13 + IM.24 merges: 224 files, 5090 tests, all passed; `tests/e2e/shell.spec.ts` on phone and desktop: 41 passed, 1 failed (the phone Post-tab check timed out on a cold first load, because the earlier count-0 checks passed before the app rendered); fixed in `3afa1bf` (wait for the Feed h1 first), then 3 of 3 passed. Rulings: top-bar items are `min-w-[64px] px-1.5` below 768 px and keep NETWORK §2 76 × 60 from 768 (six items do not fit at 640 otherwise); `NavConfigItem.badgeKey` names each badge; the five chat routes render a placeholder until RC.14–RC.19; the shared `sessionHandlers()` answers the chat unread poll with 0. `docs/design/NETWORK.md` and the `promptpit-design` skill now describe six items. The `#m-<id>` landing is only checked to keep the hash; scrolling to the message stays with RC.15.
- **2026-12-14 IM.24 ticked** (2 review rounds, three blockers fixed: the client ticket schema refused the relative upload URL; the production server capped every body at 1 MiB; the store shared the app pool inside transactions, so 5 concurrent uploads could deadlock). Design: HMAC key derived from `BETTER_AUTH_SECRET` with a label; upload URL `/api/data/media/blob/uploads/<id>?mime&max&exp&sig` checked before any body is read, read capped at min(signed max + 64 KB, `MEDIA_UPLOAD_BODY_LIMIT`), the form repeats the same values; reads `?exp&sig` (same week rule), `uploads/` never served; ETag SHA-256; the store has its own pool of 3; `createDb` sets `connectionTimeoutMillis: 10_000` for every pool; new error code `payload_too_large` (maps to `invalid`). Under `BLOB_STORE=db` the cohort cap is `DB_STORE_TOTAL_CAP` 350 MB (Neon free is 0.5 GB) and no thumbnails are made (no Lambda), so `thumb` ends `none`. For IM.26: `.env.example` (`BLOB_STORE=db`) and `docs/DB-ARCHITECTURE.md` (`media_blobs`). Open nits: the contract ETag regex accepts 33–63 hex digits; the store pool opened by `createBlobStore` in a test is not closed (no `close()`); `signedGetUrl` could also refuse `uploads/` keys.
- **2026-12-14 IM.25 ticked** (3 review rounds, one blocker fixed: the documented order "export, switch, empty the bucket" lost uploads made between the export and the redeploy, and a rerun after the switch always failed). Full `npm run check` after the IM.25 + RC.14 merges: 5153 of 5154; the one failure, `api/_test/harness.db.test.ts` (the setup sweep with a held marker session), ran while another worktree ran db tests and passed alone 29/29 — still on the load watch list. Rulings: `--from/--to` s3|db either way; the final check verifies rows against the **target** (every ready row has `media/<id>`, originals sum to the row bytes, every `thumb=ready` row has its thumbnail) and every source key is in the target with the same SHA-256; skips compare content (DB target via its SHA-256 ETag, others read back); `--to db` defaults `--max-bytes` to `DB_STORE_TOTAL_CAP` (350 MB) and refuses more (Neon free 0.5 GB), other directions 700 MB; a dry run reads and hashes the source (same egress as a real run). **Owner procedure (for IM.26 docs):** `media:export --from s3 --to db --remote`, set `BLOB_STORE=db` on Render, run the export again (copies the switch-window uploads; must say OK), then empty the bucket. `cli(argv, env, deps)` is exported for tests.
- **2026-12-14 RC.14 ticked** (2 review rounds). Rulings: unread rows show a 10 px `--brand-mark` dot (RC-spec §2 and the Alerts pattern), not a count badge; the count, "Muted" and "Online" are in the row link's accessible description; muted unread rows are bold with the muted icon and no dot; the presence dot comes from `useOnlineFriends()` (else the row's `online`), direct rows only; system previews use the UI direction (they are our sentence; names isolated), actor/targets resolved by id; from 1120 px the list is a left pane with an h2 "Conversations" and the thread supplies the one h1; plain DropdownMenu for the row menu (lazy route). `ConversationsState` gained `loadMoreError`. Note for the server: text previews carry the rendered `@handle`, so Latin handles count toward the preview direction (§9 wants the stored text).
- **2026-12-14 RC.21 ticked** (2 review rounds). Full `npm run check` after the merge: 5170 of 5176; the 6 failures (`PageError`, `CodeViewer` ×3, `FeedControls.pending`, `og.test` "stays fast on hostile text") were timeouts while RC.15 ran tests in its worktree, and all 4 files passed alone (1, 21, 1, 19). Seed: 3 directs (Dana–Maya, Dana–Yael, Maya–Omar) and the 5-person group "Cohort study group" (Dana owner); Dana has 3 unread conversations (Maya 2, Yael 1, group 3) with a code block, a shared post (`p-01`) and a mention alert. Rulings: message/conversation/seat ids are `00SEED…` Crockford ids so they sort before real ULIDs; `SEED_VERSION` 4 (a record only; ids did not change, so `npm run db:seed` alone adds the chats — **owner step**); a real direct chat between two seed people makes the seed skip that seed chat and log it; mention rows and alerts are written only for messages inserted in this run (a deleted/edited message is not revived); unseed removes seed conversations through `deleteConversation` (message images included).
- **2026-12-14 IM.26 merged, not ticked:** its check is `npm run verify`, run at the IM gate. Docs review: 15 corrections (upload lifecycle, seed media go to S3 only, the architecture test wording, `media:orphans` flags, the export check, the stale-row sweep, migration step 0). Open code nits from it: `scripts/aws-setup-lib.mjs` defaults to `eu-central-1` (the owner passes `--region eu-north-1`); `render.yaml` has no `BLOB_STORE` (dashboard only); `src/architecture.test.ts` does not match `AWS_REGION`/`BLOB_STORE`.
- **2026-12-14 RC.15 ticked** (2 review rounds). Full `npm run check` after the merge, while 3 agents ran: 5166 passed, 20 failed in 11 files — all timeouts or pg connection timeouts (the 512 MB container under three concurrent runs) plus one `ECONNRESET` in `server/app.test.ts` "request body cap"; each of the 11 files passed alone and the body-cap block passed 3/3. Watch list: the body-cap test can see the server close the socket while the client still writes a too-large body. Rulings: chat code blocks are plain monospace LTR with Copy and collapse at 12 (no Shiki); under reduced motion the `#m-<id>` jump is instant and the highlight is static for 2.5 s; "Seen by N" opens a dialog; pending/failed sends render inside `MessageBubble`; the unsent `to/:handle` thread is `UnsentThread` inside `ThreadPage` (RC.18 adapts it, no `DirectThreadPage`); `?view=image&msg=<id>` opens a message's images; the log is `aria-live=off` and a persistent status region announces only new messages from others; each bubble has an sr-only author; a `#m-` anchor does not mark the thread read; `markRead` retries when the connection state changes (no test). Open: in the unsent thread a blocked person still gets Add friend (the client cannot know).
  - **For RC.19 (dock):** add a presence dot on `ChatHead`/`DockWindow` (RC-spec §4 list); `ImageViewer` finds the conversation from the route (`/messages/:id`), so images opened in a dock window show "Unavailable" — carry the conversation in the overlay (e.g. a `conv` param).
  - **For RC.24 (docs):** SPEC §6.11 needs a Privacy row ("Show when I'm online", "Chats are private between their members").
- **2026-12-14 RC.16 and RC.20 ticked** (2 review rounds each). Full `npm run check` alone after both merges: 5349 of 5351; the 2 failures were merge interactions, fixed in the follow-up test commit (the composer test named `/api/data/media/:id` outside `src/data` — now `PATHS.mediaOne`; the alert ring test looked for the ring on the avatar face, which RC.20 moved to the outer box); the three files then passed (103, 38, 34).
  - **RC.16 rulings:** no `PendingBubble` (`MessageBubble` shows Sending…/Not sent); the `beforeunload` warning is `useWarnWhilePending` in `AppLayout` (any page, while any send is pending); `DraftsRepo.restoreChat` drops images the server no longer has (expired notice); after the first direct send the `Navigate` carries `{ focusComposer, draftFrom: 'to:<id>' }` so focus and the newest text move to the new thread; Enter sends from 640 px and never during IME composition (`composingKey`); typing is reported on each change and throttled to 3 s in the repo; self-mentions allowed (no alert, IM-spec); paste and drag-and-drop of images on desktop; code length counts code points (`charCount`); `ChatDraft.images` keeps optional width/height/mime.
  - **RC.20 rulings:** dots on People cards, the profile header, the conversation list and the thread header (dock heads in RC.19); reciprocity confirmed in `api/_realtime/hub.ts` (off hides yours and theirs); `Avatar` always renders its outer box (caller `className` goes there; no remount when presence arrives); dot `size-4` on 76/112 px avatars; after failed privacy changes the client refetches privacy, presence and conversations; test defaults `presenceDefaults()` in test-server; Hebrew hint "בזמן שימוש באפליקציה".
- **2026-12-14 RC.17 and RC.18 ticked** (2 review rounds each). Full `npm run check` after both merges ran with the machine thrashing (an e2e agent and a leftover e2e dev server): 25 failures in 12 files; all 12 passed alone. Two were real and are fixed in `8b85558`: Better Auth `updated_at` took the database clock on insert and the server's on update (a Docker clock a few ms ahead moved it backwards) — both now use the server's clock, DDL default kept, no migration; and the body-cap test wrote whole refused bodies and raced the server closing the socket (ECONNRESET about 1 in 2) — over-cap checks now send headers only (6/6). The i18n merge of RC.17 and RC.18 conflicted on sibling keys; both kept.
  - **RC.17 rulings:** `info` is a child route of `:conversationId` (the thread stays mounted: scroll, draft and uploads survive; a dialog from 640 px, the info page alone on phones); a neutral "New group" link heads the conversation list; Add sends one request per friend and stops at the first failure; Leave copy for the last member (the group is deleted) and for the owner (ownership passes to the earliest-joined); `ConfirmDialog` has `errorText`; offline forms keep what was typed (`useKept`).
  - **RC.18 rulings:** the post more menu shows for every signed-in user (others see only "Send in a message"; order Edit, Send in a message, Delete); `MessageButton` (neutral, friends only, busy guard); `useOpenChat()` is the seam RC.19 switches to the dock; `ConversationRowWire.readOnly` (`left`/`blocked`/`not_friends`) and the share picker hides those rows; a refused share is discarded from the queue; offline the picker sends nothing.
  - **Follow-up (server):** `friendsOf` (api/_data/repos/friends.ts) still lists admin-banned friends, so they get a Message button, appear in the share and group pickers, and a group create with one fails as a whole. Fix: drop banned accounts from the friends list (or return the refused user id).
- **2026-12-14 Owner: "remove accounts from the block list"** (read as the RC.17/RC.18 follow-up: admin-blocked accounts out of friend lists; merged `68243f8`, 2 review rounds). Server: `friendsOf`, `friend-ids` (one joined query, limit kept), suggestions and incoming requests leave out `user.banned`; a request to, or accepting a request from, a blocked account is 403 `blocked` (a repeated Add to a blocked friend too, by design); decline, cancel and unfriend still work; no rows are deleted, so an unblock restores everything. `GET /users` still returns blocked accounts with `User.blocked: true` (mentions, alert actors and authors resolve names through it). Client: People hides them; no Message button, no Add friend/Accept (Decline/Cancel/Unfriend stay); the unsent thread shows the blocked footer; post/comment mention pickers leave them out (stored mentions still resolve); a 403 `blocked` toasts `friend.blocked` and refetches. **Owner-visible choice:** a blocked account's profile shows "This account is blocked" to every member (the RC-spec already showed it in chats) — the owner may veto.
- **2026-12-14 RC.19 ticked** (2 review rounds, one blocker fixed: `pp.ui.dock` was per device, so the next account saw the previous person's windows — the dock now stores its owner, `dockStore.bind(user)` shows only the owner's dock, sign-out clears it, and an account change drops the tab's copy). Full `npm run check` after RC.19 + RC.24: 238 files, 5536 tests, all passed. e2e after the follow-up fixes (`51c0e8a`): `shell.spec` 42 passed and `chat-start.spec` 18 passed with `--workers=1`. Two product fixes from e2e: the empty dock rendered an `<aside>` landmark (now only with a window or head), and a Message click while the lazy `Dock` chunk loaded lost its focus request (`settle()` moved to `ChatDock`). One test fix: `/messages/x#m-y` is not a conversation, so the settled h1 is "Page not found". Rulings: RC-spec §3 — from 1120 px, off `/messages*`, the nav Messages item opens the compact list popover (no separate launcher); below 1120 and on `/messages*` it is a link; the dock (windows/heads) is an `<aside aria-label>` at the inline end; a dock window marks read only with focus inside it; `--dock-clearance` pads `main`, toasts and the install banner; `Dock` is a lazy chunk; Close moves focus to the next window, else the newest head, else the nav Messages item; `ThreadBody` is shared by ThreadPage and DockWindow.
  - **e2e under load:** with the default 2 workers and little free RAM, a few tests (different each run) time out at 5 s while the page still boots; they pass alone. Watch list also: `shell.test.tsx` "at 1120 px there is one navigation…" (Vitest, under load).
- **2026-12-14 RC.22 ticked** (2 review rounds). Full `npm run check` after the merge: 238 files, 5542 tests, all passed. New specs `chat` (8), `chat-group` (2), `chat-offline` (6), `live` (4): phone 16/16 and desktop 16/16 with `--workers=1`. Product fix from e2e (`1d649e5`, `7a30995`): offline, the unsent thread (`/messages/to/:handle`) and its dock window replaced the composer with "You're offline", so a first message could not be queued — they now keep the last-seen person, "no conversation yet" and "nobody" answers; a thread never read online still says offline. Deviations: `VITE_MOCK_API` does not exist (browser MSW removed in M6.5), so the first spec asserts the real `/api/ws` opens and frames arrive; the specs make fresh friend accounts per test (`people(tag, count)` fixture, tagged per project/language/retry) instead of the two seeded friends. Not in e2e (unit-tested): presence across contexts, mute, leave/remove, the dock with two contexts, chat images and code blocks.
- **2026-12-15 Dev AWS set up (owner asked Claude to run it).** The first `--verify` found 11 failures: the `promptpit-dev` policy predated the `uploads/` staging key (S3 `AccessDenied` on `s3:PutObject uploads/<id>`, so `composer-images` failed 4 of 8), no `expire-uploads` lifecycle rule on either bucket, and no thumbnail Lambda; `lambda/thumbnails/dist/thumbnails.zip` was a truncated 583 KB file (rebuilt: 11.7 MB, linux-arm64 sharp). After `npm run lambda:build` and `aws:setup -- --dev ... --apply` (access key kept): `--verify` all ok (exit 0), `npm run test:s3` 15/15, `PP_E2E_S3=1 npx playwright test tests/e2e/composer-images.spec.ts --workers=1` 8/8. Full e2e on `e159055`: 26 specs and PWA pass (3 stale specs fixed: Settings Privacy order, GIF 1600 px cap, loading-screen wordmark read retried). Still open: IM.22 (images/mentions/avatar specs), ui-verifier pass, RC.23 Render smoke, then IM.26 and RC.24.
- **2026-12-15 Production: Neon migrated (owner), prod AWS set up, re-seeded, Render vars set.** Owner ran `db:migrate -- --remote`, then `db:unseed -- --remote` and `db:seed -- --remote` (the old seed version was refused by `db:seed`). Claude ran `aws:setup -- --bucket promptpit-k7q2x --origin https://promptpit.onrender.com ... --apply` at the owner's request: bucket, user `promptpit-app` with a new key (in `.env.production.local`, values not shown), Lambda `promptpit-thumbnails` and its trigger; `--verify` exit 0. Owner copied the 4 values to Render and redeployed. Unsigned live smoke (subagent, 18:04 UTC): health 200; CSP `connect-src` has `https://promptpit-k7q2x.s3.eu-north-1.amazonaws.com` and `wss://promptpit.onrender.com`; `/api/ws` right Origin without session 401, evil Origin 403, no Origin 403; unsigned bucket object and listing 403; `/api/data/media/<seed id>` without session 401; nosniff, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, Referrer-Policy and Permissions-Policy present. **No HSTS header** (SPEC does not ask for one; owner to decide). Still open, signed in: upload 302 to amazonaws with a stable `Location`, thumbnail within 1 min, 101 with a session, two-device chat, sign-out closes the other tab's socket, 20-min keep-awake.
- **2026-12-15 IM.22 ticked** (2 review rounds; merge `ce8f8e6`). New specs `images` (8), `avatar` (4), `mentions` (4); shared `tests/e2e/image-helpers.ts` (`expectLoaded` polls `complete && naturalWidth > 0`). On phase-1 in the main checkout: `npm run check` 243 files, 5559 tests; with `PP_E2E_S3=1` against the real `-dev` bucket and Lambda: images 8/8, avatar 4/4, composer-images 8/8; mentions 4/4 (no bucket needed). **Global-setup "empty promptpit-e2e" dropped:** `tests/e2e/global-setup.ts` already resets and reseeds the `promptpit_e2e` database before every run; the upload specs use fresh `people` accounts and delete their posts in `finally` (the server deletes their images); an object left by a crashed run sits in the shared `-dev` bucket until `npm run media:orphans -- --delete` or the 1-day `uploads/` expiry. Nits left: the avatar toast comment says "newest" for `.last()` (Sonner lists the newest first; the new `src` and load checks are the proof); `expectLoaded` on the grid relies on the new post being the top card.
- **2026-12-15 PWA navigations are network-first (production upload bug).** The precached `index.html` answered navigations, so the browser kept the CSP header of an old deploy (no bucket in `connect-src`) and S3 uploads failed until the SW was cleared. Fix `de54566` (merge `2ca7aa5`, reviewed, APPROVE): `navigateFallback` undefined, `directoryIndex: null`, a first runtime rule for same-origin navigations except `/api/` does `fetch` and falls back to the precached shell only when offline; no timeout (Render cold starts); the fetched shell is never cached. Users on the old SW get the update toast and one Reload fixes it. pwa-options unit 15/15, e2e-pwa 16/16. Accepted nits: a navigation to the literal `/index.html` still comes from the precache; a server 5xx now shows the server's error page instead of the shell. Open: `src/features/messages/groups.test.tsx` "allows the 19th friend…" timed out at 15 s on the loaded machine (also alone) — check before IM.26/RC.24 `verify`.
- **2026-12-16 `db:befriend` (owner request: friends to try the chat).** `npm run db:befriend -- --email <address> [--count N] [--remote]` (`scripts/db-befriend.mjs`, rules in `api/_db/befriend.ts`, tests `scripts/db-befriend.test.ts`). Friendships are written like the welcome package (`pairOf` order, `is_seed`), so `db:unseed` removes them. `--count` is the total number of seed friends the account has afterwards (default 5), not "N new ones", so a rerun adds nothing; the welcome package friends count toward it. A pending request between the pair is deleted with its alert; no alert is created. Production: `! npm run db:befriend -- --email <address> --remote`, then restart the Render service (the hub caches friend lists in memory; only presence is affected, the friend list and chats read the database).
- **2026-12-16 IM.26 and RC.24 ticked (milestone gate).** `verify` run step by step at 38cedae (the full command is reaped on this machine): web 2649, server 1706, db 1229, test:s3 15, deps:check, e2e groups 2 and 3, S3 e2e 20 (`PP_E2E_S3=1`), e2e:pwa 16, build, size 220.6/225 KB, check:secrets all pass. Group 1 had 5 chat failures, all test defects, fixed in `8f7dd68` (merge `1f0a647`, reviewed): `smallTargets` measured a dialog mid zoom-in (43.35 px), the chat-layout helper matched the top-bar Messages button, and the badge test raced the first unread read. That race was also a product bug: an invalidation during a query's first fetch joined it and kept the stale answer while polling is off. Fixed in `src/data/realtime.ts` (`f2becd6`, `ee93b69`, merge `d01fad7`, 2 review rounds): wait on the query's own fetch, then one exact re-invalidate. A deterministic e2e variant (held first read, released after Bo's socket gets `message.new`) failed 4/4 before the fix; `chat.spec.ts` 12/12 and `src/data` 480 after. Also merged today: UI-gate should-fix items (`38cedae`), PWA network-first navigations (`2ca7aa5`), owner script `db:befriend` (`28d1354`; the owner ran it on production: 5 seed friends). Still open: RC.23 and IM.23a owner live checks; HSTS decision.
- **2026-12-16 MK.1 trigram locale (local result).** `api/_db/trgm-locale.db.test.ts` on an empty `template0` clone of the local Postgres 18 container: `create extension pg_trgm` works; `datctype` and `datcollate` = `en_US.utf8`, `datlocprovider` = `c` (libc), encoding UTF8. `show_trgm('שלום')` returns 5 trigrams (4 letters + padding, printed as hex hashes because they are multibyte; `show_trgm('---')` is empty), so Hebrew letters are word characters. `similarity('שלום עולם','שלום')` = 0.5, `word_similarity('שלום','שלום עולם')` = 1. Decision: **`MARKET.fuzzy = true`** for MK.2 (ILIKE over `title_key`/`search_text` stays the matcher; MK.7 ORs in `word_similarity(q, title_key) >= 0.4`). TODO (first deploy that includes MK, owner/controller step): repeat the same three queries (`show_trgm('שלום')`; `similarity('שלום עולם','שלום')` and `word_similarity('שלום','שלום עולם')`; the `pg_database` locale row) on Neon after the migration creates `pg_trgm`; if `show_trgm('שלום')` is empty there, set `MARKET.fuzzy = false` (search stays correct through ILIKE).
- **2026-12-16 HSTS on the production server (owner decision, recommended option; closes the live-smoke note "No HSTS header").** `securityHeaders({ hsts: true })` adds `Strict-Transport-Security: max-age=31536000`; `createApp` passes it when `serveOverHttps(origin)` holds (the public origin is `https:` and not localhost/127.0.0.1/::1). Render ends TLS and the process sees plain http, so the configured origin is the signal. No `includeSubDomains` (single host, `onrender.com` is not ours) and no `preload` (shared platform domain, near-permanent). Tests in `server/headers.test.ts` and `server/app.test.ts`; SPEC §8.5 "Our own response headers" updated.
- **2026-12-16 MK.2 ticked** (2 review rounds; `d7a6220`, `d52f723`). `shared/rules/market.ts`, 54 tests. Calls beyond the plan text, accepted in review: `isListable<P>` is generic so a real `Post` union narrows correctly (type test); `ListablePost` is structural until MK.3 adds `code`; `normalizeTags` skips blanks and strips `\p{Mn}` and `\p{Cf}` (bidi marks), the 5-tag limit is the caller's (MK.3 schema counts after dedupe); `marketSearchText` drops `<@ID>` tokens; `previewOf` cuts at 300 code points; `ratingDisplay` returns `{kind:'new'|'average', count, average?}`; `MARKET.fuzzy = true` (MK.1).
- **2026-12-16 MK.3 (Code type, listing types, schemas, wire): calls and hand-offs.** Commits `81e9205` and the review follow-up. Stubs MK.3 left so `tsc -b` stays green before the schema exists, each with its owner:
  - **MK.4 removes these stubs:** restore `satisfies Record<NotificationType, unknown>` on `PREF_COLUMN` (`api/_data/repos/events.ts`) with the two new columns; delete the `wantsAlert` early return for `listing_saved` and `listing_reviewed`; read both columns in `toAlertPrefs` (`api/_data/repos/prefs.ts`, now fixed to `true`); map both keys in `prefs.update()`. Test: `PATCH prefs/alerts { listing_saved: false }` then `GET` shows `false`, and no `listing_saved` alert is created for that person.
  - **Until MK.4 and MK.5, `posts.create` refuses `type:'code'` and any `listing` with `invalid`** (the table check still lacks `'code'`; the listing is written by MK.5). `postRow` never stores `listing` in `posts.body`. MK.5 removes both refusals and writes the listing in the same transaction.
  - **MK.5 (needs the `code` check from MK.4):** add `code: ['caption','code','language','sourceUrl','images']` to `allowed` in `posts.update` and write the body fields: `code` stored as sent (no trim, CRLF kept), `language: ''` and `sourceUrl: ''` remove the key; a code post never sets `has_repo`. Db tests: caption edit of a code post; a code patch keeps CRLF and tabs; `language: ''` removes it; `sourceUrl` of gitlab refused. Also a `chat.db.test.ts` case: sharing a code post gives `kind: 'code'` and `firstLine` from the code (`api/_data/repos/chat.ts` already reads `body.code`). A missing `allowed[row.type]` is already a clean `invalid`.
  - **MK.10:** use the existing `post.kind.code` ("Shared code"); do not add `post.verb.code`.
  - **MK.11:** `ComposerType` excludes `code` and `edit-post.ts` excludes the code patch fields until then. MK.11 adds: `EDITABLE.code` gains `code`, `language`, `sourceUrl` (and `PatchField` stops excluding them, with `TIDY` entries: code untrimmed, the others trimmed); `editsImages` includes `code`; `issueError` maps the `code`, `language` and `sourceUrl` paths to their fields (today `primary.code = 'caption'` in `validate.ts`); the composer maps the schema messages `code_required` and `invalid_code` to i18n copy.
  - **MK.12 and MK.14:** the Hebrew word for "listing" ("רשומה" in `alerts.listingSaved` and `alerts.listingReviewed`) is a placeholder. Choose one term and use it in every market string; MK.14 replaces the two placeholder alert sentences (grouping, stars, first review line).
  - Calls beyond the plan text: `listingInputSchema` and `ratingInputSchema` live in `shared/domain/schemas.ts` (market-api re-exports them) to avoid an import cycle; notes and reviews refuse `<@ID>` tokens (`no_mentions`); code with U+0000 is refused (`invalid_code`, jsonb cannot store it); `marketQuerySchema` reads empty `category`, `tag` and `q` as absent.
- **2026-12-16 MK.4 ticked** (`c347ffa`, reviewed APPROVE). Migration `drizzle/0007_code_market.sql` (hand-added `CREATE EXTENSION IF NOT EXISTS pg_trgm;` first; 5 tables, `bayes_score` generated, trigram GIN, `alert_prefs.listing_saved/listing_reviewed`, `posts_type_valid` += `code`, `notifications_type_valid` += the 2 market types). MK.3 stubs removed. `market_actions` has no `is_seed` (a log; rows go with their user; MK.18: note the exception to "is_seed on all new tables"). Extra `*_user_id` indexes and two `market_actions` indexes. **Release order (binding): the owner runs `npm run db:migrate -- --remote` BEFORE the push that carries 0007** — the new code inserts and selects the new `alert_prefs` columns (first sign-in profile creation, GET/PATCH prefs) and would fail on an unmigrated database; the migration is backward-compatible with the old code. Then the MK.1 Neon check. **Hand-offs:** MK.16 — `unseedRows` must delete `is_seed` market rows explicitly and recount `save_count`, `used_count`, `rating_count`, `rating_sum` on real listings touched by seed people (like `recountLikes`), with a test (seed person rates a real listing → unseed → counters equal row counts); MK.7 — the single-column sort indexes have no tie-breaker (widen if keyset cursors need it), and `makeListing` builds `search_text` from title, tags and notes only (pass `searchText` or extend the factory for code/prompt search tests); optional: derive the CHECK value lists from shared `as const` lists.
- **2026-12-16 MK.7 ticked** (2 review rounds; `7bffd8a`, `8acf5fe`). Market db tests: 41 pass, 1 skipped (`it.runIf(!MARKET.fuzzy)`). EXPLAIN ANALYZE on 300 listings: q 9.33 ms, q+saved sort 5.54, newest 3.43, rated 4.92, saved tab 4.65 (all < 50 ms). Relevance tiers: literal title 0, tag contains 1, fuzzy-only title 2 (`word_similarity >= 0.4`, keys of 3+ code points only), rest 3; then `listed_at desc, post_id desc`; an explicit sort overrides relevance. Tag search also tries the key with whitespace as `-`. `q` and the tags `prefix` refuse control characters (400). Offset cursor per ruling (16): duplicates are removed by the client (MK.8); a skip can happen when a listing above the page boundary is unlisted or moves up under `sort=saved|used|rated` — accepted at this scale. Popular fills with 0-save listings, newest first (ruling 9). Banned authors' listings stay, like their posts (§6.12).
- **2026-12-16 MK.5 ticked** (2 review rounds; `c095d42`, `22442ac`). New `api/_data/repos/listings.ts` (`put`, `unlist` → boolean "a listed row was removed now"), `api/_lib/repo-cache.ts` (`is_template` answers cached 60 s per repo, in-flight dedupe, successes only). Listing routes `PUT`/`DELETE /posts/:id/listing` live in `routes/posts.ts`. Listing-write limit 10/10 min from `market_actions` (ruling 5), a read-only pre-check before any GitHub call plus the exact take in the transaction; reason `listing_rate`; unlist is not limited. PUT repo recheck in the transaction → 409 reason `post_changed`. Template flag: kept on GitHub 429/502 only for the same repo; a new or changed repo without a fresh answer is false. A text/image/video post sent with `listing` gets the schema `invalid_input`; a link without a repo gets `not_listable`. **Hand-offs:** MK.6 publishes `listing.changed` only when `unlist` returns true (DELETE is unlimited); MK.11 picks copy by reason (`listing_rate` vs the post limit); MK.12 maps `post_changed` to an i18n message in en and he.
- **2026-12-16 MK.6 and MK.8 ticked** (MK.6: `68a973c`, `df59744`, `5bf202c`; MK.8: `b7887bb`, `05d8bbd`; merged together because both define `listing.changed`; 2 review rounds each). Combined tree: `tsc -b` clean; listings db tests 89/89; src/data 543; shared + `api/_realtime` 715. **Privacy decision (orchestrator, recommended option; changes ruling 15):** `listing.changed` is `{ t, postId }` with no `actorId`, routed `{ kind: 'everyone', except: actorId }` through the new `Outbox.addExcept` (the only way to send it; `Outbox.add` excludes it), so no client learns who saved or used a listing. The actor's own other tabs get no event; the acting tab updates from `SaveResult`/`RatingResult`, and `recordUse` invalidates the listing when it settles. MK.6 calls: rating limit 30/10 min gives `rate_limited` with no reason; every successful rating PUT is logged; error order not_found → `forbidden`/`own_listing` (even unlisted) → unlisted `not_found`; admin review delete works while unlisted; `listing_reviewed`: first rating alerts without text, a text change (also removal) replaces the actor's unread alert, a stars-only change makes none (the unread one shows the new stars); `stars`/`quote` are read at list time (MK.14: a read alert may show newer text, and no stars when the rating was removed); `POST use` without a listing → `not_found`, author/unlisted → 204 no row; use limiter 60/min in memory per process; reviews use an offset cursor. MK.8 calls: optimistic save/rate in the repo with last-confirmed rollback and per-send session guard; hooks are plain functions; `search(Partial<MarketQuery>, cursor?)`; `listing.changed` refetches the listing, ratings, `keys.post` and Popular and marks lists/feeds stale; `recordUse` has no client dedupe (server is idempotent).
- **2026-12-16 MK.16 ticked** (2 review rounds; `42cf8ba`, `a23b9c1`). Seed version 5: posts p-43–p-46 (3 Code posts, a link to the template repo `actions/typescript-action` with a recorded fixture), 11 listings, saves/ratings/reviews/uses by other seed people only; Dana gets 2 read market alerts (unread stays 5). Child rows are inserted only for listings the run inserted, so a reseed never brings back a deleted review or drifts counters. Unseed locks the seed posts, then the seed people, in id order before any market delete, deletes `is_seed` market rows explicitly and recounts the four counters on real listings seed people touched. **Production:** after `db:migrate -- --remote` (0007), `db:seed -- --remote` adds the market seed; no unseed needed (no new people). **Recommended: run that seed only after MK.10 and MK.12 are deployed**, since before MK.10 a Code post shows only its "Shared code" header and caption.
- **2026-12-16 MK.9 ticked** (2 review rounds; `6a8edca`, `85e2dd3`). Seven nav items fit at 390 px with the spec's fallback: a new `text-tab` type role (11 / 1.35 / 500, active 600) used only by the phone tab bar (SPEC §7.2 amended); top-bar items below 768 px are at least 60 px wide (`px-1`; seven at 64 px overflowed 640 px). Measured at 390 px: columns 55.7 px; "Messages" 52.2 px at 11 px. **For the owner:** at 360 px "Messages" is about 1 px wider than its column (it touches the next item, nothing is cut). SPEC §6.1, §7.2, §7.4 and NETWORK.md updated; the Market page is a shell until MK.13.
