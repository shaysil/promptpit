# PromptPit Phase 1 Implementation Plan

> **For agentic workers:** this plan is executed with superpowers:subagent-driven-development as configured in `PROMPT.md`. Implementers run one task each; the orchestrator ticks a task's box after review and checks pass. Task IDs (`M3.2`) appear in commit messages.

**Goal:** Build PromptPit Phase 1, a bilingual (English/Hebrew), installable demo of the cohort social network that runs on per-device mock data.

**Architecture:**
- Vite + React SPA.
- All storage sits behind async repository interfaces in `src/data/`, backed by Dexie in Phase 1 and by a real backend in Phase 2.
- Small Web-standard `Request → Response` Vercel functions in `api/` serve GitHub previews, link previews and embed checks. Their zod schemas are shared via `shared/`.
- The Pit Board design tokens are applied over restyled shadcn/ui components.

**Tech stack:** Vite 8, React 19, TypeScript 7, Tailwind 4, shadcn CLI 4, React Router 8, TanStack Query 5, Dexie 4, zod 4, i18next + react-i18next, lucide-react 1 + simple-icons 16, react-markdown 10, Shiki 4, vite-plugin-pwa 2, open-graph-scraper 6, Vitest 5, Testing Library, Playwright, MSW 3.

**Spec:** `docs/SPEC.md` (cite §). Visual reference: `docs/design/visual-directions.html`, column A. Orchestration: `PROMPT.md`.

## Global constraints
- Node ≥ 22.22 (this machine: 24.14). Package majors as in §8.1. Never install `react-router-dom`; import from `react-router` / `react-router/dom`. No `baseUrl` in tsconfig.
- Only `src/data/` may import `dexie`, `dexie-react-hooks` or touch `indexedDB`. The UI uses `useData()` and the hooks in `src/data/hooks.ts`.
- Every UI string goes through i18next, with matching keys in `src/i18n/en.json` and `src/i18n/he.json`. Hebrew plurals add `_two` alongside `_one`/`_other`.
- `<html lang dir>` follows the active language.
  - User text (captions, comments, bios, outputs) gets `dir="auto"`.
  - Prompts, code, file paths, repo names and URLs get `dir="ltr"`.
  - Use only logical CSS (`ms`/`me`, `ps`/`pe`, `start`/`end`, `text-start`).
  - Direction-bearing icons (chevrons, back arrows, drawer slide direction) flip in RTL (`rtl:-scale-x-100`).
  - Logos, media controls, code and the prompt board never mirror.
- Colors come only from tokens (§7.1), with no hex literals in `.tsx` outside `src/design/` and `src/app/dev/`.
  - Radii: 4 px (buttons, inputs, prompt board), 6 px (posts, repo cards, dialogs), 8 px (avatar plates), pill (tabs, chips).
  - No drop shadows, except one subtle shadow on dialogs. No gradients.
- Fonts: Archivo (wdth 62–125, wght 100–900) + Heebo for Hebrew + Red Hat Mono, self-hosted, Latin + Hebrew subsets.
- Copy: sentence case, no ALL-CAPS labels, no "→" in buttons, no middle-dot meta. Action and result echo each other ("Post" → "Posted", "Copy prompt" → "Copied").
- Limits:
  - Text: caption 5,000; prompt 20,000; output 20,000; model 60; comment 2,000; bio 160.
  - Images: 1–4 per post (output screenshots ≤ 4), JPEG/PNG/WebP/GIF ≤ 10 MB each, downscaled to 2048 px on the long edge (GIFs untouched). Avatars 512 px square.
  - Video: MP4/WebM/MOV ≤ 50 MB.
- Server routes:
  - GET only, zod-validated queries.
  - JSON `{ data }` or `{ error: { code, message } }`, with codes `rate_limited | not_found | upstream_error | blocked_url | invalid_input`.
  - `GITHUB_TOKEN` is server-only, never `VITE_`-prefixed.
- Accessibility: WCAG 2.2 AA, touch targets ≥ 44×44 px, `prefers-reduced-motion` respected.
- Machine limits: Vitest `maxWorkers: 2`, Playwright `workers: 2`, Chromium only.

## Review focus
These are input classes the spec implies but no feature test would naturally hit. Each one has a pinning test in the owning task.
1. **Mixed-direction text:** a Hebrew caption containing English words, URLs or emoji above an English prompt. Each block follows its own direction, and the prompt stays LTR. Tests in **M3.2**; Hebrew e2e in **M3.5**.
2. **Long unbroken content:** a 300-character URL, a 6,000-character prompt, long repo names. These wrap or scroll inside their block with no horizontal page scroll at 390 px. Seed in **M2.7**; test in **M3.5**.
3. **Device storage failure:** `QuotaExceededError` while saving media. The user sees a clear message pointing to Demo tools, and nothing half-saves. Tests in **M2.4** and **M3.6**.
4. **GitHub degraded:** rate-limited, missing, renamed or empty repos (no README, empty tree). The card and viewers degrade to a clear state with "Open on GitHub". Tests in **M6.3**, **M6.5** and **M6.6**.
5. **Rapid repeated actions:** a double-tapped Like, double-submitted Post or comment, or a request accepted twice from two places. Results are idempotent and counts stay correct. Tests in **M2.5**, **M2.6** and **M3.6**.

## How every task runs
1. Read the cited § sections and the task's Interfaces block.
2. Write the listed tests, run them and watch them fail.
3. Implement.
4. Run the tests until they pass, then run `npm run check` (typecheck + lint + unit, never modifies files) and the e2e specs for the area.
5. Commit as `feat(<ID>): <summary> (§x)`.

The **Interfaces blocks are binding**. Names and types must match across tasks exactly. If a task truly needs to change one, the implementer says so in its report, and the orchestrator updates this plan before the next task.

Parallelism: one implementer at a time (shared working tree). The spec-reviewer for task N may run while task N+1 is implemented.

## File map
```
api/                         Vercel functions, GET (Request) → Response
  _lib/ http.ts cache.ts safe-fetch.ts frame-policy.ts github.ts live-url.ts readme-html.ts og.ts
  github/ repo.ts tree.ts file.ts readme.ts
  embed-check.ts  link-preview.ts
  test/ setup.ts fixtures/       msw/node server + recorded GitHub JSON
shared/api.ts                zod schemas + types shared by api/ and src/
vite/api-dev-plugin.ts       serves api/*.ts during `npm run dev`
src/
  app/        router, providers, layouts/ (AppLayout, BottomNav, IconRail, SideNav, RightRail, AuthLayout),
              overlay.ts, overlay-registry.ts, OverlayHost.tsx, NotFoundPage.tsx, dev/UiGallery.tsx
  design/     tokens.css, fonts.ts, theme.tsx
  i18n/       index.ts, en.json, he.json
  data/       types.ts schemas.ts limits.ts ids.ts errors.ts ui-prefs.ts repos.ts provider.tsx hooks.ts index.ts
              rules/ (notifications, friends, permissions, feed)
              dexie/ (db, users, session, prefs, media, drafts, posts, likes, comments, events, friends, notifications, demo)
              seed/  (users, posts, social, repos, index)
  components/ ui/ (shadcn, restyled), AvatarPlate.tsx, ConfirmDialog.tsx
  features/   feed/ post-card/ composer/ engagement/ post-detail/ people/ profile/ github/ link-preview/
              alerts/ settings/ auth-ui/ pwa/
  lib/        urls.ts format.ts image.ts api-client.ts
  config/     models.ts
  mocks/      handlers.ts browser.ts fixtures/
  test/       setup.ts
public/seed/  generated avatars and images (committed)
tests/e2e/    Playwright specs + fixtures.ts     tests/e2e-pwa/  specs against the production preview
scripts/      lint-changed.mjs check-bundle.mjs check-secrets.mjs
```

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
    - `server`: node; `api/**/*.test.ts`, `shared/**/*.test.ts`, `vite/**/*.test.ts`. Setup `api/test/setup.ts` with an msw/node `setupServer`.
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

## M2: Data layer, seed, demo tools
**Done when:** the repositories exist with unit tests for every domain rule; data is seeded on first run; Act as, Simulate activity and Reset demo data work.

- [ ] **M2.1 Domain types, schemas, limits, ids, errors** (§8.4, §6.4.1)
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
- [ ] **M2.2 Repository interfaces, Dexie schema, provider, architecture test** (§8.3)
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
- [ ] **M2.3 Domain rules (pure functions)** (§6.4.4, §6.8, §6.10, §6.12)
  - **Files:** `src/data/rules/{notifications,friends,permissions,feed}.ts`, each with a `.test.ts`.
  - **Produces:**
    ```ts
    export function groupKeyFor(type: NotificationType, postId?: string): string | undefined   // 'like:<postId>' | 'comment:<postId>' | undefined
    export function addActor(n: Notification, actorId: string, now: string): Notification       // dedupe, actor first, updatedAt = now
    export function removeActor(n: Notification, actorId: string): Notification | null          // null when no actors remain
    export function pairOf(a: string, b: string): { userA: string; userB: string }              // sorted
    export function deriveFriendState(viewerId: string, otherId: string, ctx: { friendship?: Friendship; requests: FriendRequest[] }): FriendState
    export function canEditPost(actor: User, post: Post): boolean      // author only
    export function canDeletePost(actor: User, post: Post): boolean    // author or admin
    export function canEditComment(actor: User, c: Comment): boolean   // author only
    export function canDeleteComment(actor: User, c: Comment): boolean // author or admin
    export function hasRepo(post: Post): boolean
    export function matchesFilter(post: Post, filter: FeedFilter): boolean
    ```
  - **Tests:**
    - `addActor`: on actors `['a','b']`, adding `'b'` gives `['b','a']` with `updatedAt` changed; adding `'c'` gives `['c','a','b']`.
    - `removeActor` on the last actor → `null`; on a non-member → actors unchanged.
    - `deriveFriendState`: same id → `self`; a friendship → `friends`; a pending request from the viewer → `outgoing`; a pending request from the other → `incoming` with `requestId`; only declined/cancelled requests → `none`.
    - An admin can delete but not edit another member's post. A member can't delete another member's comment.
    - A prompt post with a repo matches `prompts` and `projects`. A link post with a repo matches `projects` only. A text post matches `all` only.
- [ ] **M2.4 Users, session, prefs, media, drafts** (§8.3, §6.11, §6.13 quota)
  - **Files:** `src/data/dexie/{users,session,prefs,media,drafts}.ts`, each with tests.
  - **Behavior:**
    - Handles are stored lowercase; `getByHandle` is case-insensitive.
    - `media.put` stores `{id, blob, ...meta}` and returns `src: 'idb:<id>'`.
    - `media.url` returns `ref.src` as-is for `/seed/` paths, and a cached object URL for `idb:` refs.
    - A `QuotaExceededError` from Dexie becomes `DataError('quota')`.
    - `prefs.getAlerts` defaults every type to `true`.
  - **Tests:**
    - `users.update` with a 161-character bio → `DataError` code `invalid`.
    - `getByHandle('Maya')` finds `maya`.
    - `session.subscribe` fires on `setCurrentUserId`.
    - `setAlerts` merges a partial patch.
    - `media.put` → `url()` starts with `blob:`.
    - **`media.put` with the table rejecting `QuotaExceededError` → `DataError` code `quota`** (Review focus 3).
    - Drafts round-trip `save` → `get` → `clear`.
- [ ] **M2.5 Posts, likes, comments, events** (§6.3, §6.4.4, §6.7, §6.10)
  - **Files:** `src/data/dexie/{posts,likes,comments,events}.ts`, each with tests.
  - **Behavior:**
    - **Feed:** `everyone` returns all posts, newest first. `friends` returns posts whose author is in `friendIds(viewer)` or is the viewer. Both apply `matchesFilter` and return the first `limit` items plus `hasMore`.
    - **Create:** validates with `newPostInputSchema`, counts start at 0, and a `friend_post` alert goes to each friend whose `alertPrefs.friend_post` is true.
    - **Update:** requires `canEditPost`. Changes only type-specific text and removes media, sets `editedAt`, validates limits.
    - **Remove:** requires `canDeletePost`. Cascades to comments, likes, notifications with that `postId`, and the media blobs it uploaded.
    - `refreshRepoRef` has no permission check and never sets `editedAt`.
    - `usedModels`: distinct non-empty models, most recent first.
    - **Like toggle:** one Dexie transaction. A like adds the actor to the unread `like:<postId>` group (or creates the group) when the actor isn't the author and `prefs.like` is on. An unlike removes the actor from the unread group, and an empty group is deleted.
    - **Comments:** `add` validates, increments `commentCount` and groups the alert the same way as likes. `edit` is author-only and sets `editedAt`. `remove` is allowed for the author or an admin and decrements `commentCount`. `list` returns oldest to newest; `latest: n` returns the last n.
    - `events.ts`:
      ```ts
      export async function notify(db: PromptPitDB, e: { recipientId: string; type: NotificationType; actorId: string; postId?: string; requestId?: string }, now: string): Promise<void>
      export async function retractLike(db: PromptPitDB, recipientId: string, postId: string, actorId: string): Promise<void>
      ```
  - **Tests:**
    - `feed`: newest first; `hasMore` is true when there are more posts than `limit`.
    - The `friends` tab includes own posts and excludes non-friends. The `projects` filter returns only posts with a repo.
    - A post created by A, with friends B and C (C has `friend_post` off) → B gets exactly one `friend_post` alert; C gets none.
    - Like by B → `likeCount` 1 and A has the group `[B]`. Like by C → one group `[C,B]`. Unlike by C → `[B]`. A liking their own post → no alert.
    - **`Promise.all([toggle(B,p), toggle(B,p)])` → `likeCount` equals the number of like rows** (Review focus 5).
    - Comment `add` increments the count and groups alerts. An admin can `remove` and the count drops. A non-author's `edit` → `forbidden`.
    - `remove` post → its comments, likes and notifications are gone. `update` by a non-author → `forbidden`. `update` sets `editedAt`. A 5,001-character caption → `invalid`.
- [ ] **M2.6 Friends and notifications** (§6.8, §6.10)
  - **Files:** `src/data/dexie/{friends,notifications}.ts`, each with tests.
  - **Behavior:**
    - **`send`:**
      - If the other person already has a pending request to the sender → accept that request instead.
      - If they're already friends or the sender's request is pending → return the existing request.
      - Otherwise create a pending request plus a `friend_request` alert.
    - **`cancel`:** status `cancelled`, and its `friend_request` alert is deleted.
    - **`accept`:**
      - Only the recipient can accept.
      - Creates the friendship and sets status `accepted`.
      - Sends a `friend_accept` alert to the requester.
      - A repeat accept is a no-op.
    - **`decline`:** status `declined`, and its alert is deleted.
    - **`unfriend`:** deletes the friendship.
    - **`suggestions`:** excludes self, friends and pending requests in either direction; sorted by mutual friends (descending), then `displayName`.
    - **Notifications:** `list` is sorted by `updatedAt` descending. `unreadCount` counts each group once.
  - **Tests:**
    - After `send`, the recipient's `incoming()` lists the request and they have a `friend_request` alert.
    - **`accept` called twice → one friendship row and one `friend_accept` alert** (Review focus 5).
    - Crossed requests (A→B pending, then B→A) → friends.
    - `cancel` removes the alert. `decline` → state `none`.
    - `suggestions` excludes friends and pending requests.
    - `markAllRead` → `unreadCount` is 0.
- [ ] **M2.7 Seed data, demo tools, live hooks** (§8.4 seed, §6.11 demo tools, §6.3 live updates)
  - **Files:**
    - `src/data/seed/{users,posts,social,repos,index}.ts`, `public/seed/avatars/*.svg`, `public/seed/images/*.svg` (generated locally).
    - `src/data/dexie/demo.ts`, `src/data/hooks.ts`.
    - `src/features/settings/DemoTools.tsx`: a minimal panel on the `/settings` placeholder with Act as, Simulate activity and Reset (with confirm).
    - Tests: `demo.test.ts`, `hooks.test.tsx`, `seed.test.ts`.
  - **Seed:**
    - `SEED_VERSION = 1`.
    - **People:** 16 users with stable ids (`u-maya`, …), lowercase unique handles and mixed English/Hebrew names. Default user `u-dana` (Dana Levi, member); admin `u-admin` ("PromptPit Admin", role `admin`).
    - **Posts:** about 40, covering every type in both languages. They include a Hebrew-caption-over-English-prompt post, a post with a 300-character unbroken URL and a 6,000-character prompt (Review focus 2), and prompt and link posts that carry `RepoRef.snapshot`.
    - **Social graph:**
      - Dana has 5 friends, 2 incoming pending requests and 1 outgoing request.
      - About 60 likes and about 50 comments.
      - 4 unread alerts for Dana.
    - `ensureSeeded` sets the session to `u-dana` when none exists, so the app works before M9.1.
  - **Seed repos:**
    ```ts
    export const SEED_REPOS: Array<{ owner: string; name: string; expect: 'pages' | 'homepage' | 'none' | 'frame-blocked'; note: string }>
    ```
    - Pick real, stable public repos and verify each with an unauthenticated `GET https://api.github.com/repos/{o}/{r}` (at most 10 calls total). Check framing headers for the frame-blocked one.
    - Required: at least 2 `pages`, 1 `homepage`, 1 `none` and 1 `frame-blocked`.
  - **Produces:**
    ```ts
    export function seedDatabase(db: PromptPitDB, now: Date): Promise<void>
    // hooks (useLiveQuery inside src/data only):
    export function useCurrentUser(): User | undefined
    export function useFeed(tab: FeedTab, filter: FeedFilter): { posts: Post[]; hasMore: boolean; loadMore(): void; loading: boolean }  // page size 10, growing limit
    export function usePost(id: string): Post | undefined
    export function useUser(id: string | undefined): User | undefined
    export function useUserByHandle(handle: string): User | undefined | null   // null = not found
    export function useUsers(): User[] | undefined
    export function useComments(postId: string, latest?: number): Comment[] | undefined
    export function useHasLiked(postId: string): boolean | undefined
    export function useLikers(postId: string): User[] | undefined
    export function useFriendState(otherId: string): FriendState | undefined
    export function useFriends(userId: string): User[] | undefined
    export function useIncomingRequests(): Array<{ request: FriendRequest; from: User }> | undefined
    export function useSuggestions(limit: number): User[] | undefined
    export function useNotifications(limit: number): Notification[] | undefined
    export function useUnreadCount(): number
    export function useAlertPrefs(): AlertPrefs | undefined
    export function useUsedModels(): string[]
    export function useMediaUrl(ref?: MediaRef): string | undefined   // revokes object URLs on unmount
    ```
  - **Tests:**
    - `ensureSeeded()` twice → `true`, then `false`, with the same row counts.
    - Every seed post passes `newPostInputSchema`.
    - `reset()` after deleting posts restores the seeded count.
    - `simulateActivity('u-dana')` with a fixed `rng` → returns ≥ 3 and adds ≥ 1 alert for Dana.
    - `useFeed` re-renders when a post is created (`renderHook` + `act`).
    - The e2e fixture presets `pp.session` for the default user.

## M3: Feed, post cards, composer
**Done when:** all five post types can be composed (with validation and drafts) and render correctly; tabs, filters and infinite scroll work; edit and delete work.

- [ ] **M3.1 URL, format and image utilities** (§6.4.1, §6.5.1, §6.4.3, §9)
  - **Files:** `src/lib/{urls,format,image}.ts`, each with tests.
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
    export function downscaleImage(file: Blob, maxEdge?: number): Promise<{ blob: Blob; width: number; height: number }>  // default 2048; GIF unchanged
    export function squareCrop(file: Blob, size?: number): Promise<Blob>                                                 // default 512, center crop
    export function readVideoMeta(file: Blob): Promise<{ durationSec: number; width: number; height: number }>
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
    - `downscaleImage` on a 4000×3000 input → 2048×1536 (canvas mocked); a GIF is returned unchanged.
- [ ] **M3.2 Post card shell and text posts** (§6.4.3, §9; Review focus 1)
  - **Files:** `src/features/post-card/{PostCard,PostHeader,PostMenu,Caption}.tsx`, `src/features/post-card/bodies/index.ts`. Test: `PostCard.test.tsx`.
  - **Produces:**
    ```ts
    export function PostCard(p: { post: Post; variant?: 'feed' | 'detail' }): JSX.Element
    export const postBodies: Record<PostType, React.ComponentType<{ post: Post }>>   // text now; others added in M3.3–M3.4
    ```
    - Kind labels (i18n): `post.kind.text` "Shared a post", `prompt` "Shared a prompt", `image_one`/`image_other` "Shared a photo"/"Shared photos", `video` "Shared a video", `link` "Shared a link".
    - Meta is laid out with spacing; no middle dots.
  - **Tests:**
    - The author name links to `/u/<handle>`.
    - The time label is the `formatRelative` output.
    - The caption has `dir="auto"`, and caption URLs render as `<a target="_blank" rel="noopener noreferrer">`.
    - "edited" appears when `editedAt` is set.
    - The menu shows Edit + Delete for the author, only Delete for an admin, and nothing for anyone else.
    - **A Hebrew caption containing an English URL keeps `dir="auto"`, and the link carries `dir="ltr"`** (Review focus 1).
- [ ] **M3.3 Prompt posts and the static repo card** (§6.4.3, §6.5.3, §7.1)
  - **Files:** `src/features/post-card/{PromptBoard,OutputMarkdown}.tsx`, `bodies/PromptBody.tsx`, `src/features/github/RepoCard.tsx`, with tests. Deps: react-markdown, remark-gfm, rehype-sanitize.
  - **Produces:**
    ```ts
    export function PromptBoard(p: { prompt: string; model?: string; clampLines?: number }): JSX.Element   // default 8; dir="ltr"; yellow "Copy prompt" tab → "Copied" for 2000 ms; aria-live polite
    export function OutputMarkdown(p: { markdown: string; clampLines?: number }): JSX.Element               // default 6; sanitized; links open in a new tab; no Shiki
    export function RepoCard(p: { repo: RepoRef; postId?: string; mode?: 'static' | 'live' }): JSX.Element
    ```
    - In M3, the static card's **View code** opens `repo.url` and **Open live app** opens `repo.liveUrl` in a new tab. M6.5–M6.7 switch them to the in-app viewers.
    - GitHub logo from simple-icons.
  - **Tests:**
    - "Show full prompt" removes the clamp.
    - Copy calls `navigator.clipboard.writeText` with the exact prompt, shows "Copied" and reverts after 2,000 ms (fake timers).
    - The board has `dir="ltr"` while `<html dir="rtl">`.
    - OutputMarkdown drops `<script>` and `javascript:` hrefs.
    - RepoCard shows the full name, stars and language. "Open live app" renders only when `liveUrl` is set.
- [ ] **M3.4 Image, video and link bodies + lightbox** (§6.4.3, §6.4.1, §6.6)
  - **Files:**
    - `bodies/{ImageBody,VideoBody,LinkBody}.tsx`.
    - `src/features/post-card/{Lightbox,VideoEmbed}.tsx` (registers the overlay `lightbox`).
    - `src/features/link-preview/LinkCard.tsx`.
    - Tests for each.
  - **Produces:**
    ```ts
    export function VideoEmbed(p: { source: 'youtube' | 'vimeo'; id: string; hash?: string; title: string }): JSX.Element
    // iframe with referrerPolicy="strict-origin-when-cross-origin", allow="autoplay; fullscreen; picture-in-picture"
    export function LinkCard(p: { preview: LinkPreview }): JSX.Element
    ```
    - **Images:** 1 image is full width; 2–4 form a grid. Tapping one opens `{view:'lightbox', postId, index}`.
    - **Lightbox:** swipe and arrow keys, with arrows mirrored in RTL.
    - **Uploaded videos:** `<video controls playsInline preload="metadata">`.
    - **LinkBody** order: repo → RepoCard; video URL → VideoEmbed; stored preview → LinkCard; otherwise a plain link row showing the domain.
  - **Tests:**
    - 3 images render a grid of 3 with their alt texts.
    - Clicking image 2 opens the overlay with `index=1`.
    - The YouTube iframe `src` is the nocookie URL.
    - A GitHub link post renders RepoCard, not LinkCard.
    - A link without a preview shows its domain.
- [ ] **M3.5 Feed page** (§6.3; Review focus 1, 2)
  - **Files:** `src/features/feed/{FeedPage,FeedTabs,FilterChips,NewPostsPill,ComposerRow,PostSkeleton}.tsx`, with tests. e2e: `tests/e2e/feed.spec.ts`.
  - **Behavior:**
    - URL state `?tab=everyone|friends&filter=all|prompts|projects` (defaults `everyone` / `all`).
    - An IntersectionObserver sentinel calls `loadMore`. Skeletons show while loading.
    - **NewPostsPill:** posts by others created after the page's anchor time stay hidden behind "New posts (n)". Clicking the pill reveals them and scrolls to the top. The viewer's own new posts appear immediately.
    - Empty states: the Friends tab with no friends links to `/people`; a filter with no results offers "Clear filter".
  - **Tests:**
    - Switching tabs updates the URL.
    - The `prompts` filter renders only prompt posts (fake DataLayer).
    - An empty Friends tab shows the People link.
    - e2e (phone + desktop × en + he):
      - 10 posts, then more after scrolling.
      - The Friends tab shows only friends' and own posts.
      - The Projects filter works.
      - **On the phone, `document.documentElement.scrollWidth <= window.innerWidth` with the long-URL and long-prompt seeds loaded** (Review focus 2).
      - In Hebrew, the mixed-direction seed's prompt board computes `direction: ltr`.
- [ ] **M3.6 Composer: shell, text, image, video, link** (§6.4.1, §6.4.2, §10.1 alt text; Review focus 3, 5)
  - **Files:**
    - `src/features/composer/{Composer,ComposerPage,ComposerDialog,TypeSwitcher}.tsx` (ComposerDialog registers the overlay `compose`).
    - `fields/{CaptionField,ImagePicker,VideoPicker,LinkField}.tsx`, `useComposer.ts`.
    - Tests. e2e: `tests/e2e/compose.spec.ts`.
  - **Produces:**
    ```ts
    export function useComposer(initialType?: PostType): {
      state: { type: PostType; caption: string; fields: Record<string, string>; media: MediaRef[] };
      setType(t: PostType): void; setField(name: string, value: string): void;
      addMedia(files: File[], slot: 'images' | 'video' | 'outputImages'): Promise<void>; removeMedia(id: string): void; setAlt(id: string, alt: string): void;
      errors: Record<string, string>; canSubmit: boolean; submitting: boolean; submit(): Promise<Post | null> }
    ```
    - Media is processed with `downscaleImage` and stored with `media.put` as soon as it's picked. Each image gets an optional alt-text field.
    - **Post** is disabled while invalid or submitting.
    - On success: the toast "Posted", the composer closes, and the feed scrolls to the top via the window event `pp:posted`.
  - **Tests:**
    - Switching type keeps the caption.
    - An 11 MB image → "Images must be 10 MB or smaller". A 5th image is rejected. A 60 MB video is rejected.
    - **Post** stays disabled until the post is valid.
    - **Double-clicking Post creates exactly one post** (Review focus 5).
    - **`media.put` rejecting with `DataError('quota')` → "Your device storage is full. Free up space or reset the demo data in Settings."** (Review focus 3).
    - e2e (phone + desktop × en + he): create a text, an image (fixture PNG), a YouTube video and a link post. Each appears first in the feed with the toast "Posted".
- [ ] **M3.7 Composer: prompt posts, repo field, drafts** (§6.4.1, §6.4.2)
  - **Files:** `fields/{PromptFields,ModelCombobox,RepoField}.tsx`, `src/config/models.ts`, draft wiring in `useComposer.ts`, tests. Extend `compose.spec.ts`.
  - **Produces:**
    ```ts
    export const MODEL_SUGGESTIONS = ['Claude Opus 5.5', 'Claude Sonnet 5.5', 'Claude Haiku 5.5', 'Claude Fable 5.2'] as const
    ```
    - **ModelCombobox:** suggestions merged with `useUsedModels()`; stores free text up to 60 characters.
    - **RepoField:** debounced 400 ms. `parseGitHubRepoUrl` produces `RepoRef { owner, name, url: 'https://github.com/<owner>/<name>' }`. Until M6.5 it always shows the optional "No live site found. Add a link to it?" field.
    - **Drafts:** saved to `drafts.save` 500 ms after the last change and restored when the composer reopens. **Discard** goes through ConfirmDialog, then clears the draft and removes the draft's media.
  - **Tests:**
    - A prompt post requires the prompt text.
    - After posting with model "Custom X", the combobox suggests it.
    - `https://github.com/a/b/tree/main` → `{owner:'a', name:'b', url:'https://github.com/a/b'}`.
    - The draft is restored after unmount and remount. Discard removes the draft.
    - e2e: a prompt post with model, output and repo URL renders the board, the model and the repo card.
- [ ] **M3.8 Edit and delete posts** (§6.4.4)
  - **Files:** `src/features/post-card/EditPostDialog.tsx`, wiring in `PostMenu.tsx`, tests.
  - **Behavior:**
    - Editable: the caption, the type-specific text fields, and media removal. The post type can't change.
    - Delete goes through ConfirmDialog (danger tone).
  - **Tests:**
    - The author edits the caption → new text plus "edited".
    - An admin sees Delete but no Edit.
    - Confirming delete removes the post from the feed; cancel keeps it.
- **Owner checkpoint (after M3):** the core loop is ready to try. Give the owner run steps, then end the turn and wait.

## M4: Likes, comments, likers list, post detail
**Done when:** the §6.4.3 footer, §6.7 and `/p/:postId` are complete.

- [ ] **M4.1 Like button, likers line, likers list, friend button** (§6.7, §6.8)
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
  - **Tests:**
    - Clicking Like flips `aria-pressed` before the repo promise resolves, and the count changes by 1.
    - LikersLine for 1, 2 and 24 likers in `en` and `he`; Hebrew with 4 likers uses the `_two` form.
    - FriendButton renders each of the 5 states with the right actions (fake layer).
    - e2e (en + he): like and unlike update the count; the likers dialog opens from the line and closes with Back.
- [ ] **M4.2 Comments and post detail** (§6.4.3, §6.12)
  - **Files:** `src/features/engagement/{CommentList,CommentItem,CommentComposer}.tsx`, `src/features/post-detail/PostDetailPage.tsx`, tests. Extend `engagement.spec.ts`.
  - **Behavior:**
    - In the feed: the 2 latest comments, plus "View all N comments" linking to `/p/:postId` (hidden when N ≤ 2).
    - **Inline composer:** disabled while sending. Enter sends on desktop; the phone uses a Send button. A counter appears from 1,800 characters.
    - **Detail page:** the post plus all comments, oldest first, plus the composer.
    - CommentItem: inline Edit for the author; Delete for the author or an admin, via ConfirmDialog. The body has `dir="auto"`.
  - **Tests:**
    - The feed variant shows only the 2 latest comments.
    - "View all 5 comments" links to `/p/<id>`.
    - An author's edit shows "edited". An admin deletes another member's comment.
    - 2,001 characters is blocked.
    - e2e: add, edit and delete a comment; the detail page lists all of them.

## M5: People, friends, profiles
**Done when:** §6.8 and §6.9 are complete, and the Friends tab and right rail are wired.

- [ ] **M5.1 People directory and requests** (§6.8)
  - **Files:** `src/features/people/{PeoplePage,PersonCard,RequestsList}.tsx`, tests. e2e: `tests/e2e/friends.spec.ts`.
  - **Behavior:**
    - Search is case-insensitive (`toLocaleLowerCase`) over `displayName` and `githubUsername`.
    - Incoming requests appear at the top with Accept and Decline.
    - PersonCard: avatar, name, a 1-line bio, and FriendButton.
  - **Tests:**
    - A name query and a GitHub-username query both match.
    - Pending incoming requests are listed. Accept changes that person to `friends`.
    - e2e (en + he): Dana sends Omar a request → Act as Omar (Demo tools) → accept on People → Act as Dana → the Friends tab shows Omar's posts.
- [ ] **M5.2 Profile page and profile editing** (§6.9, §6.12)
  - **Files:** `src/features/profile/{ProfilePage,ProfileHeader,ProfileEditForm}.tsx`, tests.
  - **Behavior:**
    - **Header:** a large AvatarPlate, the name, `@handle` (LTR), the bio (`dir="auto"`), GitHub (`https://github.com/<username>`) and website links, and the friend count.
    - Admins get an "Admin" label.
    - Your own profile shows **Edit profile** (to `/settings#profile`); other profiles show FriendButton.
    - **Tabs:** Posts (`byAuthor`, with a load-more button) and Friends (a grid of PersonCard).
    - **ProfileEditForm** (reused by Settings): name, avatar (`squareCrop` 512), bio with a counter, GitHub username and website.
  - **Tests:**
    - An unknown handle shows "This profile doesn't exist" with a link to People.
    - Your own profile shows Edit profile, and an admin profile shows the label.
    - The form rejects a 161-character bio and `ftp://x` as a website.
    - Saving updates the header.
- [ ] **M5.3 Desktop right rail** (§6.1, §6.8)
  - **Files:** `src/app/layouts/RightRail.tsx`, test.
  - **Behavior:**
    - Friend requests: at most 3, with inline Accept/Decline, plus "See all" linking to `/people`.
    - "People in your cohort": `useSuggestions(5)` with FriendButton.
  - **Tests:** shows requests and suggestions; accepting removes the person from the list.

## M6: GitHub routes, repo card, code viewer, live viewer
**Owner checkpoint (before M6):** ask the owner to save `GITHUB_TOKEN=` in `.env.local` themselves (§8.6). Build against MSW fixtures until they confirm.
**Done when:** §6.5 and the §8.5 GitHub routes are complete, with real repos (token) and MSW fixtures; the embed check and fallbacks work.

- [ ] **M6.1 API plumbing and the dev bridge** (§8.5, §8.7)
  - **Files:** `shared/api.ts`, `api/_lib/{http,cache}.ts`, `vite/api-dev-plugin.ts` (registered in `vite.config.ts`), `src/lib/api-client.ts`, tests (`api/_lib/*.test.ts`, `vite/api-dev-plugin.test.ts`).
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
    export type ApiErrorCode = 'rate_limited' | 'not_found' | 'upstream_error' | 'blocked_url' | 'invalid_input'
    // api/_lib/http.ts
    export function json<T>(data: T, opts?: { status?: number; sMaxAge?: number; swr?: number }): Response  // Cache-Control: public, s-maxage=N, stale-while-revalidate=M
    export function apiError(code: ApiErrorCode, message: string, status: number): Response
    export function parseQuery<T>(request: Request, schema: z.ZodType<T>): T   // throws InvalidInputError → 400 invalid_input
    export function handle(fn: (request: Request) => Promise<Response>): (request: Request) => Promise<Response>  // maps known errors to apiError
    // api/_lib/cache.ts
    export function createLru<V>(max: number, ttlMs: number): { get(k: string): V | undefined; set(k: string, v: V): void }
    // vite/api-dev-plugin.ts
    export function apiDevPlugin(): import('vite').Plugin   // /api/<path> → api/<path>.ts GET via server.ssrLoadModule
    // src/lib/api-client.ts
    export class ApiClientError extends Error { code: ApiErrorCode | 'network' }
    export function getJson<T>(path: string, schema: z.ZodType<T>): Promise<T>
    ```
  - **Tests:**
    - `json(x, {sMaxAge:600, swr:86400})` sets `Cache-Control: public, s-maxage=600, stale-while-revalidate=86400`.
    - The `apiError` body is `{error:{code,message}}`.
    - An invalid query returns 400 `invalid_input`.
    - The LRU evicts the oldest entry past `max` and expires entries after `ttlMs` (fake timers).
    - The dev plugin passes the status, headers and body of a test handler through.
- [ ] **M6.2 Safe fetch, frame policy, /api/embed-check** (§8.5, §6.5.5)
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
- [ ] **M6.3 GitHub client and /api/github/repo** (§6.5.2, §8.5, §8.6; Review focus 4)
  - **Files:** `api/_lib/{github,live-url}.ts`, `api/github/repo.ts`, `api/test/fixtures/github/*.json`, tests.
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
- [ ] **M6.4 Tree, file, README routes** (§6.5.4, §8.5)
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
- [ ] **M6.5 Client hooks, MSW fixtures, live repo card, composer detection** (§6.5.2, §6.5.3, §6.4.2; Review focus 4)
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
- [ ] **M6.6 Code viewer** (§6.5.4; Review focus 4)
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
- [ ] **M6.7 Live-app viewer** (§6.5.5)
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

- [ ] **M7.1 /api/link-preview** (§6.6, §8.5)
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
- [ ] **M7.2 Link previews in the composer and feed** (§6.6, §6.4.2)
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

- [ ] **M8.1 Alerts page and badge** (§6.10)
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
    - **AlertsBadge:** signal yellow; hidden at 0; "9+" above 9.
  - **Tests:**
    - A like with 3 actors → `count: 2` ("Omar and 2 others liked your post"), and Hebrew uses `_two`.
    - An accepted request shows the "now friends" text.
    - The seeded Dana sees badge 4, then 0 after Mark all as read.
    - e2e (en + he): Simulate activity → the badge rises → open Alerts → an item's text is there → tapping it opens the post → the badge drops.
- [ ] **M8.2 Settings page** (§6.11, §6.9)
  - **Files:** `src/features/settings/SettingsPage.tsx`, `sections/{ProfileSection,LanguageSection,ThemeSection,AlertsSection,InstallSection}.tsx`, the completed `DemoTools.tsx`, tests. e2e: `tests/e2e/settings.spec.ts`.
  - **Behavior:**
    - Anchors: `#profile #language #theme #alerts #install #demo`.
    - Language uses `setLanguage`; theme uses `useTheme`; the alert toggles use `prefs.setAlerts`.
    - **Demo tools:**
      - Act as (any seeded person).
      - Simulate activity.
      - Replay sign-in flow: `setWelcomeDone(false)`, then navigate to `/welcome`.
      - Reset demo data, through ConfirmDialog.
      - Storage used: MB from `storageEstimate()`, hidden when it's `null`.
    - InstallSection is a placeholder until M9.3.
  - **Tests:**
    - With `like` alerts off, a new like creates no alert.
    - Act as changes the header avatar.
    - Reset restores the seeded post count.
    - Storage used is hidden when the estimate is `null`.
    - e2e (en + he): Hebrew persists across a reload (`dir=rtl`); dark theme persists.

## M9: PWA, install, offline, sign-in screens, polish
**Done when:** §6.13 is complete, the §10 accessibility and performance targets are met, and the §6.2 UI is done.

- [ ] **M9.1 Sign-in, invite, onboarding** (§6.2)
  - **Files:** `src/features/auth-ui/{WelcomePage,CheckEmailPage,InvitePage,OnboardingPage,RequireSession}.tsx`, tests. e2e: `tests/e2e/auth-ui.spec.ts`. The e2e fixture presets `welcomeDone: true` for every other spec.
  - **Behavior:**
    - **RequireSession:** while `isWelcomeDone()` is false, redirect to `/welcome`, keeping the target.
    - **Continue with Google:** session `u-dana`, then `/invite`.
    - **Email:** "Email me a sign-in link" goes to `/welcome/check-email`; **Open the demo** then goes to `/invite`.
    - **Invite:** any trimmed, non-empty code is accepted; empty shows "Enter the cohort code your course shared".
    - **Onboarding:** name, avatar, bio, GitHub username and language, saved with `users.update`. Then `setWelcomeDone(true)` and go to `/`.
    - The welcome page has a language toggle.
  - **Tests:**
    - A first visit to `/` redirects to `/welcome`.
    - The Google path ends on the feed with `welcomeDone`.
    - An empty invite code shows the message.
    - Onboarding saves the name.
    - e2e (en + he): the full first run, then a second visit opens the feed directly.
- [ ] **M9.2 PWA manifest, icons, service worker, update toast, offline** (§6.13)
  - **Files:**
    - `vite.config.ts` (VitePWA), `public/pwa-icon.svg` (a pit-blue plate with a white heavy "P" and a yellow corner tab), `pwa-assets.config.ts`.
    - `src/features/pwa/{UpdateToast.tsx,online.ts}`, offline states in RepoCard, LinkCard and the viewers.
    - `playwright.pwa.config.ts`, `tests/e2e-pwa/pwa.spec.ts`, tests.
    - Deps: vite-plugin-pwa, workbox-window, @vite-pwa/assets-generator.
  - **Behavior:**
    - Manifest exactly per the §6.13 table. `registerType: 'prompt'`.
    - Precache: the shell, fonts and `/seed/**`, excluding `mockServiceWorker.js`.
    - `/api/github/*`: StaleWhileRevalidate, 10 minutes.
    - **UpdateToast:** "A new version is ready" with **Reload**.
    - `useOnline(): boolean`. While offline, previews show "You're offline", plus the stored snapshot when there is one.
    - **Scripts:**
      - `preview:e2e`: `vite build && vite preview --port 4174 --strictPort`, without MSW.
      - `e2e:pwa`: the PWA Playwright config.
      - `verify` now also runs `e2e:pwa`.
  - **Tests:**
    - e2e-pwa:
      - The manifest has `name` "PromptPit", `display` "standalone" and `theme_color` "#2340D8".
      - The service worker registers.
      - After the first load, going offline (`context.setOffline(true)`) and reloading still renders the feed from local data, and RepoCard shows the offline state.
    - Unit: Reload calls `updateServiceWorker(true)`.
- [ ] **M9.3 Install UX and storage persistence** (§6.13)
  - **Files:** `src/features/pwa/{platform.ts,useInstallPrompt.ts,InstallBanner.tsx,IosInstallSheet.tsx}`, the completed `InstallSection.tsx`, tests.
  - **Produces:**
    ```ts
    export function detectPlatform(ua: string, opts: { maxTouchPoints: number }): 'ios' | 'android' | 'desktop'   // iPadOS desktop UA + touch → 'ios'
    export function isStandalone(): boolean
    export function useInstallPrompt(): { canPrompt: boolean; prompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> }
    ```
    - **InstallBanner:** shown when `canPrompt`, visits ≥ 2 and not dismissed. `visits` increments once per app start.
    - **IosInstallSheet:** shown once, on iOS when not standalone and not dismissed.
    - **InstallSection:** per-platform steps, plus an Install button when `canPrompt`.
    - `demo.requestPersist()` runs once, after the first successful post or on `appinstalled`.
  - **Tests:**
    - `detectPlatform`: an iPhone Safari UA → `ios`; an iPad desktop-class UA with 5 touch points → `ios`; Android Chrome → `android`.
    - The banner is hidden on the first visit, shown on the second, and never shown after dismissal.
    - The iOS sheet is hidden when standalone.
- [ ] **M9.4 Accessibility, performance, bundle budget** (§10.1, §10.2)
  - **Files:** `tests/e2e/a11y.spec.ts` (dep @axe-core/playwright), `scripts/check-bundle.mjs` (`npm run size`, added to `verify`), lazy route and overlay imports, explicit image dimensions, and audit fixes.
  - **Behavior:**
    - Lazy-loaded: CodeViewer + Shiki, LiveViewer, Lightbox, and the composer media tools.
    - **Size budget:** the JS the feed route loads must be ≤ 200 KB gzip, or `size` fails.
    - **Lighthouse:** one mobile run against `preview:e2e`, recorded in the Notes. Targets: Performance ≥ 90, Accessibility ≥ 95, Best Practices ≥ 95, installable. Check free RAM first; if it's under 1.5 GB, skip the run and tell the owner.
  - **Tests:**
    - axe finds no serious or critical violations on: feed, post detail, People, profile, Alerts, Settings, the composer and the code viewer, each in `en` and `he`, light and dark.
    - On the phone, the nav items and post actions measure at least 44×44 px.
    - `npm run size` passes.
- [ ] **M9.5 Security headers and secret check** (§8.5, §10.4)
  - **Files:** `vercel.json`, `scripts/check-secrets.mjs` (added to `verify` after `build`), test.
  - **Produces:**
    - Rewrite: `{ "source": "/((?!api/).*)", "destination": "/index.html" }`.
    - Headers on `/(.*)`:
      - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; frame-src https:; connect-src 'self'; font-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`
      - `Referrer-Policy: strict-origin-when-cross-origin`
      - `X-Content-Type-Options: nosniff`
      - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
    - `check-secrets.mjs` fails if `dist/` contains `GITHUB_TOKEN`, the value of `process.env.GITHUB_TOKEN`, or `ghp_` / `github_pat_` patterns.
  - **Tests:** `check-secrets` fails on a temp dir containing `github_pat_abc` and passes on a clean one.

## M10: Deploy
**Owner checkpoint (before M10):** list the Vercel steps from PROMPT.md, then deploy only after the owner says go.
**Done when:** the Vercel production deploy runs with `GITHUB_TOKEN`; it has been smoke-tested installed on a real Android phone and iPhone; the README for classmates exists.

- [ ] **M10.1 Deployment config and README** (§8.8)
  - **Files:** `package.json` (`"engines": { "node": "22.x" }`), `vercel.json` (finalized), `README.md`.
  - **README contents:**
    - what PromptPit is
    - that Phase 1 is a demo whose data lives on each device
    - installing on Android and iPhone
    - the demo tools
    - what Phase 2 adds
    - local development (`GITHUB_TOKEN` optional)
  - **Check:** `npm run verify` green.
- [ ] **M10.2 Deploy and smoke test** (§8.8)
  1. The owner installs the Vercel CLI and logs in, then links the project and sets `GITHUB_TOKEN` for Production.
  2. `vercel deploy --prod` after the owner says go.
  3. ui-verifier on the production URL: feed, compose, code viewer, live viewer, Hebrew, and the CSP headers present.
  4. The owner installs on Android and iPhone and reports back.
  5. Record the results in the Notes and send the final report (PROMPT.md "Phase 1 is done when").

---

## Notes and deviations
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
