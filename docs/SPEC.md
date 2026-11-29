# PromptPit: product and technical spec

| | |
|---|---|
| Status | Approved by the owner, 2026-11-28 |
| Scope | Phase 1 (build now) is a **demo**: a complete front end on mock data. Real cohort use starts with Phase 2 (§12), which is outlined but not built yet. |
| Owner | Course student (project owner, also the platform admin) |
| Visual reference | `docs/design/visual-directions.html`, direction **A. Pit Board** (the chosen one) |

Section numbers (§) are stable. Plans, tasks and code comments should cite them, e.g. "implements §6.5.3".

---

## 1. Intent

PromptPit is a small, private, Facebook-style social network for the students of the 10x AI-assisted development course. It is the owner's course project, and **the cohort will really use it once Phase 2 adds accounts and a shared database**.

**Phase 1 is a demo:** a complete, installable front end running on mock data that each device keeps for itself. It is for showing the product, testing it and gathering feedback. It still has to be dependable, cheap to run and pleasant on a phone, because it is how classmates first meet the product.

What makes it different from a generic social network: students show **what they built with AI and the prompts that built it**. The signature content is the *prompt post* (prompt + model + output + the GitHub project it produced), and any GitHub link turns into a live preview of the code and the running app.

### 1.1 Success looks like
**Phase 1 (the demo):**
- The owner can demo every feature confidently in English and Hebrew, on Android, on iPhone (installed) and on desktop.
- A classmate can go from a post to reading the repo's code and trying the live app in two taps, without leaving PromptPit.
- Classmates who try the demo understand it, and nothing feels half-built.
- Phase 2 (real accounts, database, push) can be added **without rewriting the screens** (see §8.3).

**After Phase 2 (real use):**
- Students open it daily on their phones as an installed app, post their prompts and projects, and react to each other's work.

## 2. Users and context

| Who | Notes |
|---|---|
| Cohort students | Dozens of people, not thousands. Adults, developers-in-training. Mostly on phones, some on laptops. Write in English and Hebrew, often mixed. |
| Admin | The owner. Can delete any post or comment (§6.12). Later (Phase 2) manages the invite code. |

Joining is gated by **one cohort invite code** shared by the admin (rotatable). In Phase 1 the gate is UI only (§6.2).

## 3. Goals, non-goals, anti-goals

### 3.1 Goals (Phase 1)
1. A complete, clickable front end of every feature in §6 running on **mock data** that persists on the device.
2. Real GitHub previews (repo card, code viewer, live-app viewer) and real link previews through small server routes.
3. Installable PWA on Android and iPhone, works offline for the app shell and local data.
4. Bilingual UI (English and Hebrew, full RTL), light and dark themes.
5. A data layer whose interfaces are the contract Phase 2 implements against a real backend.

### 3.2 Non-goals (Phase 1)
Real sign-in, database, cross-device sync, OS push notifications, cloud media storage, private repos, chat or messaging, groups, stories, reactions other than like, comment replies, likes on comments, hashtags, @mentions, post search, sharing links to posts, reporting or flagging, analytics, app-store builds.

### 3.3 Anti-goals (would make this a failure even if it works)
- **Looks like a generic AI-generated app**: purple/blue gradients, glassmorphism, default shadcn zinc theme, Inter everywhere, rows of identical soft-shadow cards, ALL-CAPS eyebrow labels, "→" in button text.
- **The UI talks to storage directly** (imports Dexie or IndexedDB outside `src/data/`). That would block Phase 2.
- Half-working features. Fewer features fully done beats many features 80% done.
- Leaking secrets (the GitHub token) to the browser, or proxying arbitrary URLs unsafely (SSRF).
- Third-party trackers or ads.

## 4. Constraints

- **Hosting:** Vercel (free tier is fine for a course project). Static SPA plus Node functions in `api/`.
- **Cost:** near zero. No paid services in Phase 1. One free GitHub token (§8.6).
- **Dev machine:** Windows 11, about 8 GB RAM, often low on free memory. Scripts must be cross-platform (Node scripts, not bash). Keep concurrent heavy processes low (one dev server, one browser for verification at a time).
- **Runtime:** Node 22.22 or newer locally and on Vercel (several current packages dropped Node 20).
- **Not a git repo yet.** Initialize one in the first milestone.

## 5. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Next.js (App Router) on Vercel | One framework for screens and server routes; heavier; SSR not needed for a private logged-in app | Not chosen |
| **B** | **Vite + React SPA, with Vercel functions in `api/` in the same repo** | Lightest, fastest dev loop, most mature PWA tooling (vite-plugin-pwa). Server routes live in the same repo and deploy together. Needs a small dev bridge to run `api/` locally (§8.7) | **Chosen by the owner** |
| C | Hosted backend (e.g. Supabase) from day one | Conflicts with the owner's "no database in Phase 1" rule | Dropped |

Visual directions considered: A. Pit Board (**chosen**), B. Lab Notebook, C. Riso Zine. All three are in the visual reference file.

---

## 6. Product spec

Copy in this spec is illustrative English. Every UI string must come from the i18n files (§9) in both English and Hebrew.

### 6.1 Navigation, layout and routes

**Layouts by width**

| Width | Layout |
|---|---|
| < 640 px (phone) | Top app bar (wordmark, current-user avatar) + bottom nav: Feed, People, Post, Alerts, Profile. The Alerts tab shows the yellow unread badge. |
| 640–1023 px (tablet) | Left icon rail with the same five items + centered content column. |
| ≥ 1024 px (desktop) | Three columns: left nav (wordmark, nav items with labels, current user), center column (max 640 px), right rail with **Friend requests** (accept/decline inline) and **People in your cohort** (members you're not friends with yet, with Add friend). |

**Routes**

| Route | Screen |
|---|---|
| `/welcome` | Sign-in (UI only, §6.2) |
| `/welcome/check-email` | "Check your email" (magic-link sent, UI only) |
| `/invite` | Invite code entry (UI only) |
| `/onboarding` | First-run profile setup |
| `/` | Feed (§6.3). Query: `?tab=everyone\|friends&filter=all\|prompts\|projects` |
| `/p/:postId` | Post detail with all comments |
| `/compose` | Composer, full screen on phones. On tablet and desktop the composer opens as a dialog over the current page. `?type=text\|image\|video\|link\|prompt` preselects a type. |
| `/people` | Cohort directory + friend requests (§6.8) |
| `/u/:handle` | Profile, `?tab=posts\|friends` (§6.9) |
| `/alerts` | Notifications (§6.10) |
| `/settings` | Settings (§6.11), including profile editing and demo tools |
| `*` | Not-found page that offers a way back to the feed |

Dialogs and full-screen viewers (composer dialog, likers list, code viewer, live-app viewer, image lightbox) **push a history entry**, so the Android back button and browser Back close them instead of leaving the page.

### 6.2 Sign-in, invite and onboarding (UI only in Phase 1)

- `/welcome`: wordmark, one-line description, **Continue with Google**, an email field with **Email me a sign-in link** (magic link, no passwords), language toggle.
- New accounts then see `/invite` (one field, "Enter the cohort code your course shared"), then `/onboarding` (name, avatar, short bio, GitHub username, language).
- **Phase 1 behavior:** nothing is verified. Continue with Google signs you in as the seeded demo user. The email path shows `/welcome/check-email`, then a "Open the demo" button. Any invite code is accepted. Onboarding saves to the mock profile. A first-run visitor goes through `/welcome` once; after that the app opens on the feed. Settings → Demo tools can replay the flow.

### 6.3 Feed

- Tabs: **Everyone** (all cohort posts) and **Friends** (posts by your friends **plus your own**, so a fresh post never disappears from the tab you're on).
- Filter chips: **All**, **Prompts** (prompt posts), **Projects** (any post with a GitHub repo attached).
- Newest first. Loads 10 posts at a time and keeps loading on scroll. Skeleton placeholders while loading.
- On phones, a compact composer row at the top ("Share a prompt, a project or a thought") opens `/compose`. On desktop it opens the composer dialog.
- Live updates: when the local data changes (e.g. via the "Act as" demo tool, §6.11), the feed updates without reload. New posts by others appear behind a "New posts" pill rather than shifting the list under the reader's thumb.
- Empty states: Friends tab with no friends says so and links to People. Filters with no results offer to clear the filter.

### 6.4 Posts and the composer

#### 6.4.1 Post types and fields

Every post has an optional **caption** (plain text, max 5,000 characters, URLs auto-linked, direction auto-detected) plus exactly one type:

| Type | Required | Optional | Limits |
|---|---|---|---|
| Text | caption | none | caption required here |
| Image | 1–4 images | alt text per image | JPEG, PNG, WebP, GIF; up to 10 MB each before processing; downscaled on device to max 2048 px on the long edge before storing |
| Video | one video: **an upload** or **a YouTube/Vimeo link** | none | upload: MP4, WebM or MOV, up to 50 MB |
| Link | one URL | none | http/https only. A GitHub repo URL shows the repo card (§6.5) instead of a link card (§6.6). YouTube/Vimeo URLs become embedded players. |
| Prompt | prompt text | model, output, up to 4 output screenshots, a GitHub repo link | prompt up to 20,000 characters, output up to 20,000 (Markdown), model up to 60 |

**Model field:** a combobox with suggestions that stores free text. Suggestions come from one editable list in code (seeded with Claude Opus 5.5, Claude Sonnet 5.5, Claude Haiku 5.5 and Claude Fable 5.2), plus models already used in posts on this device. Anything can be typed.

#### 6.4.2 Composer behavior

- A type switcher (Text, Image, Video, Link, Prompt) changes the fields shown. Switching type keeps the caption.
- **GitHub detection:** when a repo URL is entered in a Link or Prompt post (debounced about 400 ms), the composer shows the repo card preview with the live site it found (§6.5.2). If none was found, it shows an optional field: "No live site found. Add a link to it?" The author-entered URL is used only when nothing was detected.
- **Validation:** **Post** stays disabled until the post is valid. Errors appear next to the field and say how to fix them (e.g. "Images must be 10 MB or smaller").
- **Draft autosave:** unsent drafts are saved on the device and restored when the composer reopens. **Discard** asks for confirmation in an in-app dialog.
- On success: toast **Posted**, composer closes, feed scrolls to the top, and the new post is visible.

#### 6.4.3 Post card

- Header: square avatar plate, name (links to profile), post kind and relative time ("Shared a prompt, 2 h ago"; bilingual, via `Intl.RelativeTimeFormat`), an "edited" marker if edited, and a **⋯** menu (Edit and Delete for the author; Delete for the admin).
- **Prompt post** (the signature design element, §7.1):
  - The model as a small label on the board.
  - The prompt on a **pit-blue board** in Red Hat Mono, clamped to 8 lines with **Show full prompt**, always LTR.
  - **Copy prompt** as the signal-yellow tab, which changes to **Copied** for 2 s.
  - Output rendered as sanitized Markdown, clamped to 6 lines with **Show more**.
  - Output screenshots as a grid.
  - The repo card, if a repo is attached.
- Image posts: 1 image full width; 2–4 in a grid; tap opens a swipeable lightbox.
- Video posts: uploads use a native `<video controls playsinline preload="metadata">`. YouTube embeds use `youtube-nocookie.com/embed/ID`; Vimeo embeds use `player.vimeo.com/video/ID?dnt=1`. Embeds use `referrerpolicy="strict-origin-when-cross-origin"`.
- Footer: likers line ("Omar Haddad, Tal Mizrahi and 22 others like this", tappable, §6.7). Then the **Like** and **Comment** buttons with counts. Then the 2 most recent comments, **View all N comments** (to `/p/:postId`) and an inline comment field.

#### 6.4.4 Editing and deleting

- Authors can edit the caption and the type-specific text fields (prompt, model, output, URL), but cannot change the post type. Media can be removed but not replaced. Edited posts show "edited".
- Delete asks for confirmation in an in-app dialog (never `window.confirm`). Deleting a post deletes its comments, likes and the notifications that point to it.

### 6.5 GitHub repo card, code viewer and live-app viewer

#### 6.5.1 Detection
A URL matching `https://github.com/{owner}/{repo}` (optionally followed by `/tree/...`, `/blob/...`, `.git`, a query or a hash) is a repo link. Owner and repo are normalized. Links to gists, issues, PRs or user profiles are treated as normal links (§6.6).

#### 6.5.2 Finding the live site (in this order, decided by the owner)
1. **GitHub Pages.** Use the `has_pages` field of the repo metadata. If it's true, compute the default URL: `https://{owner}.github.io/` for a repo named `{owner}.github.io`, otherwise `https://{owner}.github.io/{repo}/`. Confirm it with a server-side GET that follows redirects (custom domains redirect), and use the final URL. If the server holds a token that can read `GET /repos/{o}/{r}/pages`, its `html_url` may be used instead.
2. **The repo's `homepage` field** (this catches Vercel and Netlify deployments).
3. **The URL the author typed** in the composer (only offered when 1 and 2 found nothing).
4. None. The card shows only **View code**.

The resolved URL and its source (`pages`, `homepage`, `author`) are stored on the post (`RepoRef`, §8.4), so cards render instantly. They are refreshed in the background when the card is viewed after the cache expires.

#### 6.5.3 Repo card (in the feed)
- Shows the repo full name (LTR), description, primary language, stars, last updated time, and a GitHub logo (from simple-icons, since lucide has no brand icons).
- Buttons: **View code** (secondary) and **Open live app** (primary, only when a live URL exists).
- While loading it shows a skeleton. On error ("Preview unavailable") it shows the repo name and an **Open on GitHub** link. A rate-limit error says previews are temporarily unavailable.

#### 6.5.4 Code viewer
- Opens as a dialog on desktop and full screen on phones, and pushes a history entry.
- Header: repo name, default branch, stars, **Open on GitHub**, close.
- Body: a file tree (collapsible folders; a drawer on phones) and a content pane. The README renders by default.
- **README:** GitHub's rendered HTML, sanitized, with relative links and images rewritten to absolute GitHub URLs.
- **Files:**
  - Source files get syntax highlighting with Shiki (fine-grained bundle, JS regex engine, loaded only when the viewer opens) and line numbers.
  - Markdown files render, with a "View source" toggle.
  - Images in the repo display inline.
  - Binary or over-1 MB files show "Too large to preview here" and **Open on GitHub**.
- **Big repos:** if the tree comes back `truncated`, show the top-level folders and load subfolders on demand.

#### 6.5.5 Live-app viewer
- A dialog with the app in an `<iframe>`. Toolbar: page title or URL, **Reload**, **Open in new tab**, **Full screen**, **Close**.
- **Full screen** expands the viewer to cover the viewport, and also uses the Fullscreen API where it is supported. iPhone Safari doesn't support that API for iframes, so the viewport mode is the baseline.
- Iframe: `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"`, `referrerpolicy="strict-origin-when-cross-origin"`, `loading="lazy"`.
- **Embeddability check** first (§8.5, `/api/embed-check`). If the site forbids framing (`X-Frame-Options` DENY/SAMEORIGIN, or a CSP `frame-ancestors` that excludes us), show "This site doesn't allow previews inside PromptPit" with **Open in new tab**. **Open in new tab** is always available, because some sites break in frames in ways headers can't reveal. Vercel *preview* deployments behind Deployment Protection always refuse framing; production URLs usually work.

### 6.6 Link preview card
- For non-GitHub, non-video links: a card with image, title, description, site name and favicon, fetched by `/api/link-preview` (§8.5).
- Fallback: a plain link row showing the domain.
- The preview is fetched when composing and stored on the post. Viewers don't refetch on every render.

### 6.7 Likes and the likers list
- **Like** toggles instantly (optimistic) and shows the count. `aria-pressed` reflects the state. A short "pop" animation plays on like.
- Tapping the likers line or the count opens the **likers list**: avatar, name and friend button per person (§6.8), newest first.

### 6.8 People and friends
- `/people` shows the cohort directory. Search by name or GitHub username (client-side). Each person has a card with avatar, name, bio line and a **friend button**.
- **Friend button states:**

  | State | Button |
  |---|---|
  | None | **Add friend** |
  | You sent a request | **Requested**, with a **Cancel request** option |
  | They sent a request | **Accept** and **Decline** |
  | Friends | **Friends**, with **Unfriend** in a menu and a confirmation dialog |

- Incoming requests appear at the top of `/people`, in Alerts and in the desktop right rail.
- **Friendship effects:** it powers the Friends feed tab and "friend posted" alerts (§6.10). Posts are visible to the whole cohort regardless of friendship (decided by the owner).

### 6.9 Profile
- Shows a square avatar plate, name, handle, bio (max 160 characters), GitHub username (links to github.com), website and friend count. Your own profile has **Edit profile**; other people's profiles show the friend button.
- Tabs: **Posts** (same cards as the feed) and **Friends** (grid of friends).
- Profile editing lives in Settings → Profile. Avatars are center-cropped to a square and downscaled to 512 px on the device. No cover photo.

### 6.10 Alerts (in-app notifications)

**Types and when they are created** (by the data layer, §8.3):

| Type | Created when |
|---|---|
| `like` | Someone likes your post |
| `comment` | Someone comments on your post |
| `friend_request` | Someone sends you a request |
| `friend_accept` | Someone accepts your request |
| `friend_post` | A friend publishes a post |

**Rules:**
- No notifications for your own actions.
- **Grouping:** unread `like` and `comment` notifications for the same post merge ("Omar and 3 others liked your post") and move to the top. Unliking removes that person from an unread group; an empty group is deleted.
- An accepted request turns the `friend_request` alert into "You and Omar are now friends".
- **Preferences** (§6.11) are per type. When a type is off, its notifications are not created.

**The Alerts page:**
- Newest first. Unread items are highlighted. **Mark all as read**.
- Tapping an item marks it read and goes to the post or profile.
- The badge count is the number of unread items (groups count once), shown on the Alerts nav item in signal yellow.

**Phase 1:** no OS push notifications. Settings explains that push arrives in a later update and shows how to install the app now, which iPhone users need for push later (§6.13).

### 6.11 Settings

| Section | Contents |
|---|---|
| Profile | Edit name, avatar, bio, GitHub username, website |
| Language | English / עברית. Defaults to the browser language, falling back to English. |
| Theme | System / Light / Dark |
| Alerts | A toggle per alert type (§6.10) |
| Install the app | Platform-specific instructions and an install button where supported (§6.13) |
| Demo tools | Visible in Phase 1, including on the deployed demo (see below) |

**Demo tools:**
- **Act as:** switch the current user to any seeded person, to test friend requests, likes and alerts end to end.
- **Simulate activity:** seeded people like, comment on and send requests to the current user, so Alerts come alive.
- **Replay sign-in flow.**
- **Reset demo data:** wipe and reseed, with confirmation.
- **Storage used:** via `navigator.storage.estimate()`.

### 6.12 Admin
- The seeded admin account (role `admin`) sees **Delete** on every post and comment, with confirmation. A small "Admin" label appears on its profile.
- Nothing else admin-related ships in Phase 1. Invite-code management is Phase 2.

### 6.13 PWA and installation
- **Manifest:**

  | Field | Value |
  |---|---|
  | `name` | PromptPit |
  | `short_name` | PromptPit |
  | `display` | `standalone` |
  | `start_url` | `/` |
  | `theme_color` | pit blue #2340D8 |
  | `background_color` | #F2F4F6 |
  | Icons | 64/192/512, maskable 512 and Apple touch icon 180, generated from one SVG with `@vite-pwa/assets-generator` |

  The icon is a pit-blue square plate with a heavy white "P" and a small signal-yellow corner tab (the builder may refine it within §7).
- **Service worker** (vite-plugin-pwa, prompt mode):
  - Precaches the app shell, fonts and seed assets.
  - Runtime caching: GitHub API responses stale-while-revalidate, short TTL.
  - When a new version is waiting: toast "A new version is ready", with **Reload**.
- **Offline:** the app opens and all local data works. GitHub and link previews show an offline state with the stored snapshot if one exists.
- **Android/desktop Chrome:** capture `beforeinstallprompt`. Show an **Install app** button in Settings and a one-time dismissible banner after the second visit.
- **iPhone/iPad:** when Safari is not running as an installed app, show a one-time dismissible sheet: "Install PromptPit: tap Share, then Add to Home Screen" with a small illustration. The same instructions appear in Settings. (iOS has no install-prompt API, and push only works once installed, which matters for Phase 2.)
- Ask for persistent storage (`navigator.storage.persist()`) after the first post or on install, and handle `QuotaExceededError` with a clear message and a link to Demo tools.

---

## 7. Design system: Pit Board

**Concept.** A pit board is how a race crew signals a driver at speed: big, blunt, impossible to misread. **The boldness is spent in one place: prompts are pit-blue boards with a signal-yellow copy tab.** Everything else stays quiet, disciplined and readable. The reference mockup is `docs/design/visual-directions.html` (column A).

### 7.1 Color tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--brand` (pit blue) | #2340D8 | #2340D8 | Prompt boards, primary buttons, active nav (light) |
| `--signal` (signal yellow) | #FFD21F | #FFD21F | **Only** the Copy-prompt tab and unread badges. Text on it is graphite. |
| `--ink` (graphite) | #1F232A | #E9ECF1 | Text, active tab pill |
| `--muted` (tarmac) | #687080 | #9BA4B4 | Secondary text |
| `--bg` (track) | #F2F4F6 | #161A23 | App background |
| `--panel` | #FFFFFF | #1F2431 | Posts, bars, sheets |
| `--line` | #DDE1E7 | #2F3646 | Borders, dividers |
| `--like` | #2340D8 | #8FA1FF | Liked state |
| `--nav-on` | #2340D8 | #A4B3FF | Active nav item |
| `--danger` | #C8372D | #FF7A6E | Destructive actions, errors (builder verifies contrast) |
| `--focus` | #2340D8 | #A4B3FF | 2 px focus ring with 2 px offset |

- **Contrast:** white on pit blue is about 7.5:1. Graphite on yellow is about 11:1. Tarmac on white is about 5:1 (AA). Every text/background pair must meet WCAG 2.2 AA, so check new pairs.
- Never use pure black or gradients as decoration. No drop shadows: separation comes from the `--bg`/`--panel` contrast and 1–1.5 px lines. Dialogs may use one subtle shadow for elevation.
- Map these tokens onto shadcn's CSS variables (`--primary`, `--background`, etc.). **Replace the default shadcn theme entirely.**

### 7.2 Typography
- **Archivo** (variable: width 62–125, weight 100–900) for all Latin UI text. Use width as a design tool:
  - wdth 125, weight 850: wordmark and page titles
  - wdth 108–115: names, repo names, button labels
  - wdth 100: reading text
- **Heebo** (variable weight 100–900) for Hebrew, as part of the same font stack. Hebrew headings use weight (800) instead of width.
- **Red Hat Mono** (weight 300–700) for prompts, code, repo paths and file names.
- **Self-host all fonts** (e.g. Fontsource variable packages) so the PWA works offline and makes no third-party requests. Use subsets: Latin plus Hebrew only.
- **Scale (px):** 12.5 meta, 13.5 small, 15 body on phones / 16 on desktop, 17 card titles, 20, 24 and 30 page titles. Body line-height 1.45, headings 1.2.
- **Copy:** sentence case everywhere. No ALL-CAPS labels. Keep line length under about 75 characters.

### 7.3 Shape, space, icons, motion
- **Radii:**
  - 4 px: buttons, inputs, prompt boards
  - 6 px: posts, repo cards, dialogs
  - 8 px: square avatar plates (they look like car-number plates; initials in Archivo wdth 115, weight 800)
  - Pill: only for tabs and filter chips
- Spacing on a 4 px grid. Posts are separated by 10 px gaps of `--bg` on phones and 12 px on desktop.
- **Icons:** lucide-react (2 px stroke). Brand logos (GitHub, YouTube, Vimeo) come from simple-icons.
- **Motion:** only in response to the user. The like pop, Copy → Copied, and dialogs and viewers sliding or fading open (150–220 ms). No ambient animation, no staggered entrances. Respect `prefers-reduced-motion` with fades only.

### 7.4 Components
Use shadcn/ui components (current CLI default primitives), restyled with §7.1 tokens:
Button, Input, Textarea, Dialog, Sheet/Drawer, DropdownMenu, Tabs, ToggleGroup (type switcher, filter chips), Command/Combobox (model field), Avatar (square variant), Badge, Skeleton, Switch, Select, Tooltip, ScrollArea and Sonner toasts. Each component is checked in light and dark and in LTR and RTL.

### 7.5 Voice and copy
- Plain verbs and active voice. A button names its action, and the result echoes it: **Post** → "Posted", **Copy prompt** → "Copied".
- Errors say what happened and how to fix it, without apologizing. Empty states invite the next action.
- No "→" in button text. Don't join meta with middle dots. Lay meta out with spacing instead.

---

## 8. Technical architecture

### 8.1 Stack
Versions were checked on 2026-11-28. **Verify the current major versions at install time**, and prefer each tool's official setup docs over memory.

| Area | Choice | Notes |
|---|---|---|
| Build | Vite 8, `@vitejs/plugin-react` 6 | Scaffold: `npm create vite@latest -- --template react-ts` |
| UI | React 19 | |
| Language | TypeScript 7 | Strict by default. No `baseUrl`. Tools that need the TS compiler API may need the `@typescript/typescript6` alias, so check typed-lint setups. |
| Styling | Tailwind CSS 4 via `@tailwindcss/vite` | No config file. Tokens in CSS (`@theme`). Use logical utilities (`ms-*`, `pe-*`, `start-*`) for RTL. |
| Components | shadcn CLI 4 (`npx shadcn@latest init -t vite`, consider the RTL option) | Uses the `cn` package. Remove `baseUrl` from the tsconfig snippets in its docs. |
| Routing | React Router 8, data mode | Import from `react-router` / `react-router/dom`. **Do not install `react-router-dom`.** |
| Async/server state | TanStack Query 5 | For `/api/*` calls |
| Mock storage | Dexie 4 + `dexie-react-hooks` (`useLiveQuery`) | Only inside `src/data/` |
| Validation | zod 4 | Forms, API inputs and outputs, seed data |
| i18n | i18next + react-i18next (verify versions) | ICU plurals (Hebrew has one/two/other forms) |
| Markdown | react-markdown 10 + remark-gfm + rehype-sanitize | Sanitize after any raw-HTML plugin |
| Code highlighting | Shiki 4, fine-grained (`shiki/core`, JS regex engine), lazy-loaded | Code viewer only |
| Icons | lucide-react 1, simple-icons 16 | |
| PWA | vite-plugin-pwa 2 (Workbox 7) + `@vite-pwa/assets-generator` | |
| Server routes | Vercel Node functions in `api/`, Web-standard `Request → Response` handlers | `export function GET(request: Request)` |
| Link previews | open-graph-scraper 6 (has SSRF guards) + our own limits (§8.5) | |
| Tests | Vitest 5 + Testing Library + jsdom; Playwright 1.6x; MSW 3 for `/api/*` mocks | |
| Lint/format | oxlint (ships with the Vite template) + Prettier, or the template's defaults | |

### 8.2 Folder structure (proposal; the builder may adjust)
```
api/                      Vercel functions (Request → Response)
  github/repo.ts          metadata + live-site resolution (§6.5.2)
  github/tree.ts
  github/file.ts
  github/readme.ts        sanitized HTML, rewritten URLs
  link-preview.ts
  embed-check.ts
  _lib/                   github client, cache, safe-fetch (SSRF), live-url resolver, frame-policy parser
src/
  app/                    router, providers, layouts (phone / tablet / desktop)
  features/               feed, post-card, composer, comments, likes, people, profile,
                          alerts, settings, auth-ui, github (card, code viewer, live viewer), link-preview
  data/                   repository interfaces, Dexie implementation, seed, domain events
  design/                 tokens.css, fonts, theme switching
  i18n/                   en.json, he.json, setup
  components/ui/          shadcn components (restyled)
  lib/                    url parsers (GitHub, YouTube, Vimeo), formatting, image processing
public/seed/              seed avatars and images (generated locally or CC0, committed)
tests/e2e/                Playwright specs
scripts/                  cross-platform Node scripts (hooks, checks)
```

### 8.3 The data layer (the Phase 2 contract)
- `src/data/` exports **async repository interfaces**, and the UI uses only these:
  - `SessionRepo`: current user, "act as"
  - `UsersRepo`
  - `PostsRepo`: feed pagination with cursor, by author, CRUD
  - `CommentsRepo`
  - `LikesRepo`
  - `FriendsRepo`: requests, friendships
  - `NotificationsRepo`
  - `MediaRepo`: put/get Blobs → object URLs
  - `DraftsRepo`
  - `PrefsRepo`
- All methods return Promises, plus subscription hooks for live updates. Phase 1 builds them on `useLiveQuery`; Phase 2 swaps in polling or realtime.
- The Phase 1 implementation is Dexie (database name `promptpit-mock`). A single provider chooses the implementation, so Phase 2 changes **only** `src/data/` and the provider.
- **Domain rules live in the data layer, not in components:**
  - notification creation and grouping (§6.10)
  - friend-request state machine (§6.8)
  - like/comment counters
  - cascade deletes (§6.4.4)
  - permission checks (author or admin)

  In Phase 2 these rules move server-side behind the same interfaces.
- The UI never imports `dexie`, and an ESLint/oxlint rule or a simple test enforces this.

### 8.4 Data model (TypeScript sketch; zod schemas mirror it)
```ts
type ID = string                       // ULID
type Lang = 'en' | 'he'

interface User {
  id: ID; handle: string; displayName: string; role: 'member' | 'admin'
  avatar?: MediaRef; bio?: string; githubUsername?: string; website?: string
  locale: Lang; createdAt: string
}
interface MediaRef {
  id: ID; kind: 'image' | 'video'; mime: string
  width?: number; height?: number; durationSec?: number; alt?: string
  src: string                          // '/seed/…' for seed assets, 'idb:<id>' for device uploads
}
interface RepoRef {
  owner: string; name: string; url: string
  liveUrl?: string; liveUrlSource?: 'pages' | 'homepage' | 'author'
  snapshot?: { description?: string; language?: string; stars: number; pushedAt: string; defaultBranch: string; fetchedAt: string }
}
interface LinkPreview { url: string; title?: string; description?: string; image?: string; siteName?: string; favicon?: string; fetchedAt: string }

type PostBody =
  | { type: 'text' }
  | { type: 'image'; images: MediaRef[] }                                        // 1–4
  | { type: 'video'; video: { source: 'upload'; media: MediaRef } | { source: 'youtube' | 'vimeo'; id: string; url: string } }
  | { type: 'link'; url: string; preview?: LinkPreview; repo?: RepoRef }
  | { type: 'prompt'; prompt: string; model?: string; output?: string; outputImages?: MediaRef[]; repo?: RepoRef }

type Post = PostBody & {
  id: ID; authorId: ID; caption?: string
  createdAt: string; editedAt?: string
  likeCount: number; commentCount: number    // maintained by the data layer
}
interface Comment { id: ID; postId: ID; authorId: ID; body: string; createdAt: string; editedAt?: string }   // body ≤ 2,000
interface Like { postId: ID; userId: ID; createdAt: string }                                               // unique per (postId, userId)
interface FriendRequest { id: ID; fromId: ID; toId: ID; status: 'pending' | 'accepted' | 'declined' | 'cancelled'; createdAt: string; respondedAt?: string }
interface Friendship { userA: ID; userB: ID; since: string }                                               // userA < userB
interface Notification {
  id: ID; recipientId: ID
  type: 'like' | 'comment' | 'friend_request' | 'friend_accept' | 'friend_post'
  actorIds: ID[]; postId?: ID; requestId?: ID
  createdAt: string; updatedAt: string; readAt?: string
}
interface AlertPrefs { userId: ID; like: boolean; comment: boolean; friend_request: boolean; friend_accept: boolean; friend_post: boolean }
```

**Seed data** (deterministic, from `src/data/seed.ts`):
- About 16 people with a mix of English and Hebrew names. They include the default demo user (a regular student) and one admin.
- About 40 posts covering every type, in both languages, some mixed (a Hebrew caption over an English prompt).
- Likes, comments, friendships, two pending incoming requests, one outgoing request, and a few unread alerts.

**Seed repos:**
- Use real, stable public GitHub repos chosen to exercise every path:
  - live site via Pages (at least 2)
  - live site via `homepage` (1)
  - no live site (1)
  - a site that refuses framing (1)
- Record each repo's expected behavior in the seed comments. Mirror their API responses as MSW fixtures, so tests and offline dev don't need the network.

**Seed media:**
- Generate locally (simple SVG/PNG "screenshots" and abstract avatars), or use CC0 assets committed to `public/seed/`. No hotlinking.
- Video posts may use YouTube/Vimeo embeds. If no small (≤ 2 MB) CC0 clip is available, skip uploaded-video seeds.

### 8.5 Server routes (`api/`)
- All routes are GET with zod-validated query params. Responses are JSON: `{ data }` or `{ error: { code, message } }`. Error codes include `rate_limited`, `not_found`, `upstream_error`, `blocked_url` and `invalid_input`.

| Route | Returns | Cache |
|---|---|---|
| `/api/github/repo?owner&repo` | metadata + resolved live site (§6.5.2) | CDN `s-maxage=600, stale-while-revalidate=86400` |
| `/api/github/tree?owner&repo&ref` | recursive tree (flag `truncated`) | 1 h (keyed by commit SHA when known) |
| `/api/github/file?owner&repo&ref&path` | raw text or a "too large/binary" marker (> 1 MB) | 1 h |
| `/api/github/readme?owner&repo` | sanitized HTML with absolute URLs | 10 min |
| `/api/embed-check?url` | `{ embeddable: boolean, reason? }` from `X-Frame-Options` and CSP `frame-ancestors` (enforced headers only; follow and re-check redirects) | 1 h |
| `/api/link-preview?url` | `LinkPreview` | 1 day |

**GitHub client:**
- Uses `GITHUB_TOKEN` when present (5,000 requests/hour). Without it, it falls back to unauthenticated calls (60/hour per IP), which is fine for local dev and **not** for the deployed app.
- An in-memory LRU per function instance, plus CDN caching via headers. Send ETags/`If-None-Match` when authenticated.
- Map 403/429 rate-limit responses to `rate_limited`.

**Safe fetch** (link preview, embed check, Pages confirmation):
- http/https only.
- Resolve DNS and reject private, loopback, link-local, multicast and metadata IPs (IPv4 and IPv6, including IPv4-mapped).
- At most 3 redirects, each re-validated. 5 s timeout. Read at most about 1 MB (stop after `</head>` for previews). Require `text/html` for previews.
- Never forward cookies.

**Our own response headers:** a CSP for the app shell that allows `frame-src https:`, `img-src https: data: blob:`, `media-src https: blob:`, YouTube/Vimeo, and `connect-src 'self'`. Never set `Referrer-Policy: no-referrer` globally, because YouTube embeds break.

### 8.6 Configuration and secrets
- `GITHUB_TOKEN`: server-only (never `VITE_`-prefixed). A fine-grained personal access token with **public repositories read-only** access is enough. It is optional locally and **required for the deployed app**. The owner creates it on GitHub and adds it to `.env.local` and to the Vercel project's environment variables.
- `.env*` files are git-ignored. Provide a `.env.example`.

### 8.7 Local development
- `npm run dev` runs everything: Vite plus `api/` routes through a small dev-only Vite plugin that loads `api/*.ts` handlers (`server.ssrLoadModule`) and adapts them to Node. `vercel dev --local` is an acceptable alternative, but `npm run dev` must not need the Vercel CLI.
- Because handlers are Web-standard `Request → Response`, unit tests call them directly.
- MSW can mock `/api/*` (a `?mock` flag or an env var) for offline work and for e2e determinism.

### 8.8 Deployment
- A Vercel project with SPA fallback: rewrite `/((?!api/).*)` to `/index.html` (in `vercel.json`, or `vercel.ts` via `@vercel/config`; pick one).
- Node 22.x runtime. `GITHUB_TOKEN` set for Production.
- **Share the production URL with the cohort.** Protected preview URLs require a Vercel login, so classmates can't open them.
- **Remind testers that Phase 1 data lives on each device.** Everyone sees their own copy of the demo world; nobody sees each other's posts until Phase 2.

---

## 9. Languages and right-to-left
- **UI languages:** English (`en`) and Hebrew (`he`). Set `<html lang dir>` from the active language, which defaults to the browser language (Hebrew if it starts with `he`, otherwise English) and is switchable in Settings.
- **No hard-coded UI strings.** Every string lives in `src/i18n/en.json` and `he.json`, with matching keys (a test fails on missing keys).
- **Layout:**
  - Use logical properties and utilities everywhere (`ms`/`me`, `ps`/`pe`, `start`/`end`, `text-start`).
  - Mirror direction-bearing icons (chevrons, back arrows, the slide direction of drawers).
  - Do not mirror logos, media controls, code or the prompt board.
- **User text** (captions, comments, bios, outputs) gets `dir="auto"`, so each block follows its own first strong character. Prompts, code, file paths, repo names and URLs are always `dir="ltr"`.
- **Dates and numbers** use `Intl.DateTimeFormat`, `Intl.RelativeTimeFormat` and `Intl.NumberFormat` for the active language. Plurals use ICU rules (Hebrew has one/two/other forms).
- **Testing:** the e2e suite runs the core flows in both languages. Visual checks cover RTL on phone and desktop widths.

## 10. Quality bar

### 10.1 Accessibility (WCAG 2.2 AA)
- Contrast as in §7.1.
- Visible focus rings. Full keyboard navigation on desktop.
- Dialogs trap focus and return it on close, and they have labels.
- Live regions announce the result of actions such as "Copied" and "Posted".
- The composer offers alt text for images.
- Touch targets are at least 44×44 px.
- Reduced motion is respected.

### 10.2 Performance
- About 200 KB gzip or less of JS for the initial feed route.
- The code viewer, Shiki, the lightbox and the composer media tools are lazy-loaded.
- Images use `loading="lazy"` and explicit dimensions.
- LCP under 2.5 s on a mid-range phone over 4G for the production build.
- Lighthouse (mobile): Performance ≥ 90, Accessibility ≥ 95, Best Practices ≥ 95. The PWA is installable.

### 10.3 Testing

| Layer | What it covers |
|---|---|
| Unit (Vitest) | Data-layer rules: notifications and grouping, friend state machine, counters, cascades, permissions. URL parsers: GitHub, YouTube, Vimeo. Live-site resolver. Frame-policy parser. Safe-fetch IP filtering. i18n key parity. |
| Component (Testing Library) | Every post-card variant. Composer validation per type. Friend button states. Likers list. |
| End to end (Playwright) | Phone (about 390×844) and desktop (1280×800) viewports, English and Hebrew. Covers: compose each post type; like, unlike and the likers list; comment, edit and delete; friend request via Act as → accept → Friends tab and alert; open the code viewer and the live viewer (MSW fixtures); install banner logic; offline shell. |
| Gates before any milestone is done | Typecheck, lint, unit, e2e and production build all pass. Plus a visual check of the touched screens in light and dark, LTR and RTL. |

### 10.4 Security
- Sanitize all rendered HTML/Markdown.
- Sandbox iframes. SSRF-safe fetch.
- No secrets in the client bundle (check the build output for `GITHUB_TOKEN`).
- Dependencies come from official packages only.

## 11. Phase 1 milestones (order of delivery)
Each milestone leaves the app runnable and demoable. Detailed tasks belong in the implementation plan.

| # | Milestone | Done when |
|---|---|---|
| M0 | Repo, tooling, scaffolding | git initialized. Vite + React + TS + Tailwind + shadcn run. Lint, typecheck, Vitest and Playwright wired up. Cross-platform scripts. `.env.example` exists. |
| M1 | Design system, app shell, i18n/RTL, themes | Tokens and fonts in place. Phone, tablet and desktop layouts with navigation. Language and theme switching. Empty pages per route. A component gallery route (`/dev/ui`, dev only) shows every restyled component in light/dark and LTR/RTL. |
| M2 | Data layer + seed + demo tools | Repositories with unit tests for every domain rule. Seeded on first run. Act as, Simulate activity and Reset demo data work. |
| M3 | Feed + post cards + composer | All five post types can be composed (with validation and drafts) and rendered. Tabs, filters and infinite scroll work. Edit and delete work. |
| M4 | Likes, comments, likers list, post detail | §6.4.3 footer, §6.7 and `/p/:postId` complete. |
| M5 | People, friends, profiles | §6.8 and §6.9 complete. Friends tab and right rail wired. |
| M6 | GitHub: API routes, repo card, code viewer, live viewer | §6.5 and the §8.5 GitHub routes complete with real repos (token) and MSW fixtures. Embed check and fallbacks work. |
| M7 | Link previews and video embeds | §6.6 and the video parts of §6.4 complete. SSRF tests pass. |
| M8 | Alerts and settings | §6.10 and §6.11 complete, including preferences and grouping. |
| M9 | PWA, install UX, offline, polish | §6.13 complete. Accessibility and performance targets (§10) met. Sign-in/invite/onboarding UI (§6.2) done. |
| M10 | Deploy | Vercel production deploy with `GITHUB_TOKEN`. Smoke-tested on a real Android phone and iPhone (installed). Short README for classmates. |

- **Showing progress early:** there is no deadline today. If the owner wants a link to share sooner, the M10 deploy steps can run any time after M3. Use the production URL, because protected preview URLs need a Vercel login.
- **If scope ever has to shrink**, cut in this order:
  1. Simulate activity
  2. Link-preview cards (plain links remain)
  3. Draft autosave
  4. Uploaded videos (YouTube/Vimeo links remain)
  5. Alert grouping
  6. The desktop right rail

  Never cut prompt posts, GitHub previews, the feed, likes and comments, friends, profiles, Hebrew/RTL or installability.

## 12. Phase 2 outline (not built now)
- **Database:** Postgres from the Vercel Marketplace (e.g. Neon) or Supabase, chosen at Phase 2 start. Implement the §8.3 interfaces over HTTP or RPC. Move the domain rules server-side.
- **Auth:** Google + email magic link (an auth library or provider chosen at Phase 2 start). Invite-code check at first sign-in, with admin rotation of the code.
- **Media:** cloud storage (e.g. Vercel Blob) with direct client uploads (function bodies are limited to 4.5 MB). Server-side image processing optional.
- **Push:**
  - Web Push with VAPID keys, a subscriptions table, and per-type preferences from §6.11.
  - On iOS 16.4+ push works only for installed apps.
  - Declarative Web Push payloads (iOS 18.4+) improve reliability.
  - The permission is requested from a user tap, never on load.
- **Realtime:** polling first, WebSockets if needed. Rate limiting. Admin moderation tools.
- **Data migration:** none needed. Phase 1 data is demo-only and per device.

## 13. Decisions log

### 13.1 Decided by the owner
- **Name:** PromptPit. **Access:** one rotatable cohort invite code.
- **Prompt posts:** prompt, model, output, Copy button, optional GitHub project.
- **GitHub:** a code pop-up, plus a live app via GitHub Pages first, then the `homepage` field, then an author-entered URL.
- **Friendship:** a Friends feed tab plus friend-post alerts. Posts are visible to the whole cohort.
- **Phase 1:** mock data only, no database, no auth. Real GitHub previews.
- **Stack:** Vite + React SPA with `api/` functions on Vercel (approach B).
- **Visual direction:** A. Pit Board.
- **Languages:** English and Hebrew.
- **Scope:** all proposals in §6 accepted ("add the things that you offered").
- **Phase 1 is a demo** (per-device mock data). Real cohort use starts in Phase 2.
- **Dates:** no fixed dates or course requirements for now.

### 13.2 Decided by the spec author (owner may override)
- Email sign-in will be a **magic link** (no passwords).
- The Friends tab includes your own posts.
- Fonts are self-hosted, with Heebo as the Hebrew companion to Archivo.
- The model field is free text with suggestions.
- Limits: caption 5,000, prompt/output 20,000, comment 2,000, bio 160, images 4 × 10 MB, video 50 MB.
- Images are downscaled on the device (2048 px; avatars 512 px).
- Two latest comments show in the feed.
- Demo tools (Act as, Simulate activity, Reset) are visible in the deployed Phase 1 demo.
- `GITHUB_TOKEN` is required for the deployed app.
- Seed composition (§8.4).
- No OS notifications in Phase 1 (push is Phase 2, as agreed).
- The cut order and the "show progress early" option in §11. Neither is needed today.

### 13.3 Left to the builder
- Exact folder layout.
- State-management details inside features.
- shadcn primitive library (current CLI default) and component internals.
- The dev bridge implementation for `api/`.
- Icon artwork within §7.
- Lint/format tooling details.
- Exact cache TTLs within the ranges above.
- Which real repos to seed (within the criteria in §8.4).
