# PromptPit: product and technical spec

| | |
|---|---|
| Status | Approved by the owner, 2026-11-28. Amended 2026-12-04: shared database and basic sign-in (§13.1, design in `docs/archive/2026-12-04-shared-database-design.md`). Amended 2026-12-10: GitHub and Google sign-in, and blocking members (§13.1, design in `docs/superpowers/specs/2026-12-10-social-sign-in-design.md`). Amended 2026-12-14: images, avatars and @mentions as built (§13.1, design in `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md`, cited as "IM-spec"). Amended 2026-12-17: the code market as built (§6.15, §13.1, design in `docs/superpowers/specs/2026-12-11-code-market-design.md`, cited as "MK-spec") |
| Scope | Phase 1 (build now) is a **shared app for the cohort**: real accounts (email + password, GitHub or Google, invite code) and one shared Postgres database, seeded with demo people and posts. Phase 2 (§12) adds email links and self-service password reset, uploaded videos, push and a clean production database. |
| Owner | Course student (project owner, also the platform admin) |
| Visual reference | `docs/design/NETWORK.md` (layout) with mockups `docs/design/network.html`, on top of `docs/design/CLEAN-PASS.md` and `docs/design/COMMUNITY-LOOK.md` (colour, block, type and shape rules); `docs/design/SIGN-IN.md` and `MASCOT.md` for the sign-in pages and Pit. Earlier directions (Pit Board, Show and Tell) are history in `docs/archive/`. |

Section numbers (§) are stable. Plans, tasks and code comments should cite them, e.g. "implements §6.5.3".

---

## 1. Intent

PromptPit is a small, private, Facebook-style social network for the students of the 10x AI-assisted development course. It is the owner's course project, and **the cohort uses it from Phase 1**.

**Phase 1 is a shared app:** classmates sign up with the cohort invite code and use one shared database, so everyone sees each other's posts, likes, comments and friend requests on any device. Seeded demo people and posts make it feel alive on day one. Sign-in is deliberately basic (email + password, or GitHub or Google). It has to be dependable, cheap to run and pleasant on a phone, because it is how classmates first meet the product.

What makes it different from a generic social network: students show **what they built with AI and the prompts that built it**. The signature content is the *prompt post* (prompt + model + output + the GitHub project it produced), and any GitHub link turns into a live preview of the code and the running app.

### 1.1 Success looks like
**Phase 1:**
- A classmate opens the deployed URL, signs up with the cohort invite code, and sees a lively feed of seeded classmates and posts. Their own posts, likes, comments and friend requests are visible to everyone else, on any device.
- The owner can show every feature confidently in English and Hebrew, on Android, on iPhone (installed) and on desktop.
- A classmate can go from a post to reading the repo's code and trying the live app in two taps, without leaving PromptPit.
- Nothing feels half-built.
- Phase 2 (email links, uploaded videos, push) can be added **without rewriting the screens** (see §8.3).

**Over time:**
- Students open it daily on their phones as an installed app, post their prompts and projects, and react to each other's work.

## 2. Users and context

| Who | Notes |
|---|---|
| Cohort students | Dozens of people, not thousands. Adults, developers-in-training. Mostly on phones, some on laptops. Write in English and Hebrew, often mixed. |
| Admin | The owner. Can delete any post or comment, reset a member's password and block a member (§6.12). Rotates the invite code by changing an environment variable (an admin screen for it is Phase 2). |

Joining is gated by **one cohort invite code** shared by the admin (rotatable). The server checks it at sign-up (§6.2).

## 3. Goals, non-goals, anti-goals

### 3.1 Goals (Phase 1)
1. Every feature in §6 except uploaded videos, **shared across users and devices** through one Postgres database (Neon), seeded with a lively demo world.
2. Real accounts: email + password, GitHub or Google sign-in, gated by the cohort invite code (§6.2).
3. Real GitHub previews (repo card, code viewer, live-app viewer) and real link previews through small server routes.
4. Installable PWA on Android and iPhone. The app shell opens offline (§6.13).
5. Bilingual UI (English and Hebrew, full RTL), light and dark themes.
6. A data layer whose interfaces (§8.3) keep the screens independent of storage, so Phase 2 can change the backend without rewriting them.
7. Near-zero cost: free tiers only.

### 3.2 Non-goals (Phase 1)
magic-link sign-in, passkeys or username sign-in, sign-in providers other than GitHub and Google, disconnecting a provider, setting a password on a GitHub or Google account, importing a provider's photo, sign-in on preview deployments, email of any kind (verification, password reset), uploaded videos and files other than images, OS push notifications, a separate clean production database, deleting accounts, data export, private repos, groups (other than group chats), stories, reactions other than the six of §6.7 (and none on comments or chat messages), comment replies, likes on comments, hashtags (other than market tags), post search (other than market search), sharing links to posts, reporting or flagging, analytics, app-store builds.

*Amended 2026-12-11 and 2026-12-14 (§13.1): images, avatar uploads and @mentions are no longer non-goals; they are specified in §6.4, §6.9 to §6.11 and §8.3 to §8.5. Image editing (filters, drawing), cropping anything but avatars, a CDN or public bucket, mentions in prompt, output or bio text, mentions of people outside the cohort, grouped mention alerts and uploaded videos stay non-goals. Realtime updates and chat are no longer non-goals either: they are built, and §6.14, §8.3 to §8.5 and §13.1 (2026-12-14 entry) describe them as built (design: `docs/superpowers/specs/2026-12-11-realtime-and-chat-design.md`, the "RC-spec"). Still non-goals for chat: OS push, searching messages, reactions and threaded replies, voice and video, files other than images, forwarding (a post can be sent, §6.4.3), end-to-end encryption, chat with people outside the cohort, and more than one server instance (the hub is in memory). The code market is built too (§6.15, §13.1 2026-12-17 entry): market tags and market search are the only hashtags and post search. Still non-goals for it: money in any form, licenses, author badges and a market tab or reputation totals on profiles, downloads of files, versions of listings, replies to reviews, featured listings, an approval queue and searching posts that are not listed.*

### 3.3 Anti-goals (would make this a failure even if it works)
- **Looks like a generic AI-generated app**: purple/blue gradients, glassmorphism, default shadcn zinc theme, Inter everywhere, rows of identical soft-shadow cards, ALL-CAPS eyebrow labels, "→" in button text. A solid violet accent is the owner-chosen brand colour (2026-12-07), but never as a gradient; soft shadows only on cards, the tab bar and dialogs (§7.3), never stacked or coloured.
- **The UI talks to storage or the API directly** (outside `src/data/`). That would tie the screens to one backend.
- Half-working features. Fewer features fully done beats many features 80% done.
- Leaking secrets (the GitHub token, database credentials, the auth secret, the invite code, the GitHub and Google client secrets) to the browser, or proxying arbitrary URLs unsafely (SSRF).
- A person getting in without the invite code, or signing in with GitHub or Google into an account someone else registered.
- Authorization done only in the browser. Every write is checked on the server.
- Tests or local development writing to the shared database.
- Passwords stored or logged in plain text.
- Seeded data that can't be told apart from real data (it must stay removable).
- **Images:** a photo published with its GPS location or other EXIF data; an image reachable without a session (the bucket is never public, and a signed URL is handed out only after the session and access checks); an upload that bypasses the size, type and content checks and stays in the bucket; an "image" that can run script (stored XSS through SVG or HTML); an AWS bill that grows unnoticed; images downloaded again on every feed refresh because each request got a new signed URL.
- **Mentions:** a mention that silently points to the wrong person after a handle change.
- Third-party trackers or ads.

## 4. Constraints

- **Hosting:** Render (free web service; the course requires it, owner decision 2026-12-11). One Node process serves the built SPA and the `api/` handlers from one origin; it sleeps after about 15 minutes without traffic, so the first request after a pause can take up to a minute. **Database:** Neon Postgres (free tier, created at neon.tech): 1 GB storage, 100 CU-hours a month, scales to zero after 5 minutes idle, so the first request after a pause is slower.
- **Cost:** near zero. Free tiers only (Render free, Neon free, and the AWS Free plan for image storage). One free GitHub token (§8.6).
- **AWS: free tier only (owner rule, 2026-12-11; it wins over every other choice).** The account stays on the **Free plan and is never upgraded to Paid**; the plan ends after 6 months or when its credits run out, and then AWS closes the account rather than charging. Only S3 and one Lambda per environment with basic logs (retention 3 days); no CloudFront, NAT, VPC, KMS (SSE-S3 only) or other CloudWatch features. The owner's account allows regional services only in `eu-north-1` (Stockholm), so the buckets and the Lambda are there and the CSP bucket origin is `https://<bucket>.s3.eu-north-1.amazonaws.com` (the Render service stays in Frankfurt). The owner also sets a zero-spend AWS Budget and a month-5 reminder. So S3 is a **6-month store**: all image bytes go through the `BlobStore` interface (§8.5), and before the plan ends `npm run media:export` moves them to the Neon `media_blobs` store (`BLOB_STORE=db`, §8.6), which is free for good.
- **Image limits (binding; MB = 1,048,576 bytes everywhere, display included):** a post image is at most 1600 px on its longest side, never upscaled, re-encoded on the device to WebP of at most 1.5 MB; input up to 15 MB; an animated GIF up to 2 MB and 1600 px a side, kept as is; an avatar 256 × 256 WebP; 1 to 4 images per post; alt text up to 500 characters; **40 MB stored per person** (post, avatar and chat images; thumbnails and seed do not count); **4 GB stored in total** (350 MB under `BLOB_STORE=db`, because Neon free holds 0.5 GB); **400 uploads a month** for the whole cohort (UTC calendar month); 30 upload tickets per person per 10 minutes. A reached cap pauses uploads only; viewing never stops. Up to 10 mentions per text.
- **Dev machine:** Windows 11, about 8 GB RAM, often low on free memory. Scripts must be cross-platform (Node scripts, not bash). Keep concurrent heavy processes low (one dev server, one browser for verification at a time).
- **Local database:** Docker runs **only the database** for local development and tests: one Postgres container (`docker compose`), on Neon's Postgres major version, with capped memory and a named volume. Node, Vite and Playwright stay on the host. Docker Desktop's VM costs 1.5–2.5 GB, so stop Docker when not developing. Local development and tests never touch the shared database.
- **Runtime:** Node 24.x locally and on Render (`engines.node`; the production server runs TypeScript with Node's built-in type stripping).
- **Not a git repo yet.** Initialize one in the first milestone.

## 5. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Next.js (App Router) | One framework for screens and server routes; heavier; SSR not needed for a private logged-in app | Not chosen |
| **B** | **Vite + React SPA, with Web-standard handlers in `api/` in the same repo** | Lightest, fastest dev loop, most mature PWA tooling (vite-plugin-pwa). Server routes live in the same repo and deploy together; a small Node server (`server/`) serves them and the built app in production (§8.8). Needs a small dev bridge to run `api/` locally (§8.7) | **Chosen by the owner** |
| C | Hosted backend (e.g. Supabase) from day one | Conflicts with the owner's "no database in Phase 1" rule | Dropped |

Visual directions considered: A. Pit Board (chosen first, built in M1), B. Lab Notebook, C. Riso Zine, all in `docs/archive/visual-directions.html`. On 2026-12-07 the owner replaced Pit Board with **Show and Tell** (`docs/archive/show-and-tell.html`, §7).

---

## 6. Product spec

Copy in this spec is illustrative English. Every UI string must come from the i18n files (§9) in both English and Hebrew.

### 6.1 Navigation, layout and routes

**Layouts by width**

| Width | Layout |
|---|---|
| < 640 px (phone) | Top bar with the Ring P mark and wordmark only + bottom tab bar: Feed, People, **Messages**, **Market**, **Post**, Alerts, Profile (seven equal columns, 44 px targets, 11 px labels; the Profile tab shows the user's avatar at 28 px). Post opens the composer. The Alerts tab shows the unread badge on `--brand`, and the Messages tab its own: the number of conversations with unread messages, muted ones not counted (§6.14). |
| 640 to 1119 px | **Top bar:** mark and wordmark at the inline-start; at the inline-end the same seven items as the phone tab bar (Feed, People, Messages, Market, Post, Alerts, Profile), each a 22 px icon over a 12 px label, 76 × 60 px from 768 px (at least 60 px wide below that, where seven items would not fit at 640 otherwise); active item `--brand-text` with a 2 px `--brand-mark` bar. Alerts and Messages carry their unread badges; Profile shows the avatar (28). Post opens the composer dialog; there is no separate New post button. One centred column, max 560 px; the profile summary and side column are hidden. |
| ≥ 1120 px | The same top bar and **three columns** centred in max 1176 px (24 px padding and gaps): profile summary (232 px), feed (up to 560 px), side column (288 px). Off the chat pages the Messages item opens a popover with the list of chats, and a **chat dock** sits along the bottom (§6.14). |

Layout details: `docs/design/NETWORK.md` §2 (owner decision 2026-12-09).

Tapping Home (or the Feed tab) while on the home screen scrolls to the top.

The **Profile** item (phone tab bar and top bar) is a **menu**, not a link (owner decision 2026-12-10): **My profile**, **Settings** (§6.11) and **Sign out**, in that order. It keeps its look (avatar 28, label, the same active state on your own profile) and opens downward from the top bar and upward from the tab bar, aligned to the item. My profile and Settings are real links and close the menu; Sign out ends the session as in §6.2, with no confirmation. Like the other menus it adds no history entry and closes when the page changes (Back). Settings is also reached from a **Settings** button on your own profile.

**Routes**

| Route | Screen |
|---|---|
| `/welcome` | Sign in (§6.2) |
| `/welcome/create` | Create account (§6.2) |
| `/onboarding` | First-run profile setup |
| `/` | Feed (§6.3). Query: `?tab=everyone\|friends&filter=all\|prompts\|projects` |
| `/p/:postId` | Post detail with all comments. `#c-<commentId>` scrolls to that comment and marks it for 2 s (a mention alert opens it, §6.10). For a listed post it is also the listing page (§6.15): `#reviews` opens the Reviews tab and scrolls to it |
| `/compose` | Composer, full screen on phones. On tablet and desktop the composer opens as a dialog over the current page. `?type=text\|image\|video\|link\|prompt\|code` preselects a type. |
| `/market` | The code market (§6.15). Query: `?q=&category=&tag=&sort=newest\|saved\|used\|rated&tab=all\|saved\|mine`; the address is the state, so every combination is a shareable link |
| `/people` | Cohort directory + friend requests (§6.8) |
| `/u/:handle` | Profile, `?tab=posts\|friends` (§6.9) |
| `/alerts` | Notifications (§6.10) |
| `/messages` | The conversation list (§6.14). From 1120 px the list and the open thread sit side by side, with "Pick a conversation" when none is open |
| `/messages/new` | New group (§6.14) |
| `/messages/to/:handle` | An unsent 1-to-1 thread with a friend: no conversation exists until the first send, then the URL is replaced by `/messages/:conversationId` |
| `/messages/:conversationId` | A thread. `#m-<messageId>` scrolls to that message and marks it for 2.5 s (a chat mention alert opens it, §6.10). A conversation the person cannot see shows the not-found page |
| `/messages/:conversationId/info` | Members, rename, add, remove, leave and mute. A child route: the thread stays mounted under it. A dialog from 640 px, a page on phones; it pushes a history entry |
| `/settings` | Settings (§6.11), including profile editing and the account section |
| `*` | Not-found page that offers a way back to the feed |

Signed-out visitors to any route other than `/welcome` and `/welcome/create` go to `/welcome`, then back to where they were after signing in. A signed-in account that hasn't finished onboarding goes to `/onboarding`.

Dialogs and full-screen viewers (composer dialog, edit dialog, listing dialog, likers list, code viewer, live-app viewer, image viewer, avatar crop, share picker) **push a history entry**, so the Android back button and browser Back close them instead of leaving the page. They live in the URL's search params as `?view=compose|edit|likers|code|live|image|avatar|share|listing` plus their own params, so each one is reachable by Back and by a direct link: the **image viewer** is `?view=image&post=<postId>&i=<index>` (from 0; for the pictures of a chat message `?view=image&msg=<messageId>&i=<index>`, plus `&conv=<conversationId>` when the page is not the thread, as in a chat window of the dock), the **share picker** ("Send in a message", §6.4.3) is `?view=share&post=<postId>` and the **avatar crop** (Settings → Profile) is `?view=avatar` and the **listing dialog** (§6.15) is `?view=listing&post=<postId>`. A picked file cannot live in a URL, so a reload of `?view=avatar` closes the crop.

### 6.2 Sign-in, create account and onboarding

Sign-in is real and deliberately basic: **email + password** (no email verification), or **GitHub** or **Google** (added 2026-12-10, design `docs/superpowers/specs/2026-12-10-social-sign-in-design.md`, mockup `docs/design/social-sign-in.html`). Email links may come later (§12).

- **Page layout of the two sign-in pages** (owner decision 2026-12-10; detail `docs/design/SIGN-IN.md`, mockups `docs/design/sign-in.html`): a `--brand-soft` page with the language toggle in its top inline-end corner; from 1024 px a frosted card holding the form at the inline-start and Pit (§7) with confetti at the inline-end, from 640 px one centred column with Pit standing on the card's top edge, and on phones the same with a smaller Pit. The layout mirrors in Hebrew; Pit, the logos and the app icon never do. Behaviour is unchanged by it.
- `/welcome`, top to bottom in the card: the app icon, the title ("Welcome to PromptPit"), the one-line description, **Email**, **Password** (with the show/hide button below), a **Forgot password?** link, **Sign in**, a divider, **GitHub** and **Google** side by side, and "No account yet? **Create account**". Each provider button shows the logo and the brand name, and its accessible name is **Continue with GitHub** or **Continue with Google**. The language toggle sits on the page.
- **Show/hide password button** (both pages): a 44 px button inside the input at its end: the right, since the input is left to right in both languages. Its accessible name says what a press does next, "Show password" or "Hide password", and it has no `aria-pressed` (a toggle's name must not change with its state).
- `/welcome/create` (Create account), top to bottom in the card: the app icon, the title, the **invite code** ("Enter the cohort code your course shared"), name, email, password (at least 8 characters, with the show/hide button below), **Create account**, a divider, the **GitHub** and **Google** buttons side by side, and "Already have an account? **Sign in instead**". Only the position of the provider buttons moves: they still need only the invite code (below). The server checks the code (trimmed, not case-sensitive) against the `INVITE_CODE` setting; a found URL alone isn't enough to join. Errors say what to fix: wrong invite code, an email that already has an account (use the password or the GitHub or Google button), a password that's too short.
- **GitHub and Google:**
  - On Create account the provider buttons need only the code. An empty or wrong code shows an error and nothing leaves the app. **No account is created without a valid code**, by any route: the server checks it before the redirect, keeps the proof in server-side state, and refuses to create a user without it. The direct ID-token variants are refused.
  - **Sign in never creates an account:** a provider account with none returns to `/welcome` with "No account yet. Create one with the cohort code." and a link to Create account.
  - An account is created only with a **verified email** from the provider. If a password account already has that email, it is refused ("Sign in with your password, then connect it in Settings"); a GitHub or Google account with the same verified email links the second provider by itself. One provider account belongs to at most one PromptPit account. The name is trimmed and cut to 60 characters (with a fallback when empty); the provider's photo is not used.
  - The person lands where they were headed (the same safe `next` rule), or on onboarding if new. The welcome package, handle and admin role work as for email sign-up.
  - A failure returns to the screen it started from with a plain message: cancelled, no account yet, an account with this email exists, no verified email, wrong invite code, blocked (§6.12), or "Sign-in didn't finish. Try again." One exception: a callback that was already used or cannot be read no longer says where it started, so it goes to Sign in (`/welcome`); a callback that the server fails to process lands there too. Someone already signed in (connecting from Settings) who arrives that way goes to Settings, where the connected sign-ins card shows the message. Text from the provider is never shown.
  - The buttons are neutral (the form's submit stays the one violet button) and the logos never mirror. A provider with no credentials on the server shows no button. While the list of providers loads, its place is held; once loaded it stays on screen, offline too. If the first load fails, the form stays usable and a retry button sits below it.
  - No provider access, refresh or ID token is ever stored.
- Then `/onboarding`: handle (suggested from the name or email; 3–30 lowercase letters, digits or hyphens), short bio, GitHub username and language. Finishing it opens the feed. Until onboarding is finished, the app sends the account back to `/onboarding`.
- **Forgot password?** explains that there is no email reset yet: ask the course admin, who sets a new password and passes it on (§6.12). It also says that people who joined with GitHub or Google use that button.
- **Sessions:** a same-origin, `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Signing out (the Profile menu, §6.1, or Settings) ends the session on that device. A session that expires mid-action sends the person to `/welcome` and back afterwards; typed drafts stay on the device. **Limits (2026-12-17):** the server forgets a session that nobody used for 24 hours, and every session read (page load, focus, sign-in, the 30-minute keep-alive) after the first hour renews it (sliding), so a device that is gone loses its session within a day. The app also signs the person out after **1 hour without activity** (a press, key, touch, wheel or scroll; polling, the live socket and a tab becoming visible do not count), in every open tab, and also at start (an app reopened after more than an hour is signed out, not shown the feed). It lands on plain `/welcome` with the notice "You were signed out after 1 hour without activity." Only a session read (`get-session`: page load, focus, sign-in) renews a session; the data routes and their polling never do. The sign-out is owed until the server confirms it (`pp.idleOut` in `localStorage`): if the request fails, the next page load shows nobody and asks again, and only a real sign-in clears the debt; the notice and the plain `/welcome` last 10 minutes. While the person is active the session is read again every 30 minutes, so its cookie and expiry slide. Numbers: `shared/rules/session.ts`.
- **Rate limits:** sign-in and sign-up attempts are rate-limited on the server. Email and GitHub or Google sign-up **share one limit on wrong invite codes: 30 an hour per IP address**; signing in is not affected by it. Attempts refused by that limit still count toward the per-address request limits below, so GitHub or Google sign-in from that address can get "too many requests" for up to a minute. The other per-address limits are sized for a classroom on one address: email sign-up 200 an hour, email sign-in 20 a minute, GitHub or Google starts 60 a minute and session checks 600 in 10 seconds, where each count starts over that long after the last accepted request (refused ones do not extend it).
- **Welcome package:** at sign-up, a few seeded people (a mix of English and Hebrew names) become the new account's friends and one more sends a pending friend request, so the Friends tab and Alerts are alive from the first minute. These rows are marked as seed content. Seeded people never act on their own after that.
- **Admin:** an account whose email is listed in the `ADMIN_EMAILS` setting **and verified by GitHub or Google** gets the admin role, at sign-up (GitHub or Google) and at every sign-in (§13.1, 2026-12-11). An email + password sign-up proves nothing about the address, so it is a plain member even when the address is listed; the owner signs up, connects GitHub or Google with the same address from Settings, and signs in with it once, which marks the email verified. An account whose email stops being verified (an admin's password reset, §6.12) is a member again at its next sign-in. Seeded people have no passwords and never sign in.

### 6.3 Feed (home, "network layout")

Layout and sizes: `docs/design/NETWORK.md` §3 to §5; mockups `docs/design/network.html` (owner decision 2026-12-09). It replaces the Shelves home.

Top to bottom in the feed column:

1. **Composer card** (from 640 px): the user's avatar and a 48 px pill "Share a prompt or a project" that opens the composer, then five shortcuts: **Prompt** (`type=prompt`), **Repo** (`type=link`), **Video** (`type=video`), **Image** (`type=image`) and **Code** (`type=code`, lucide `CodeXml`).
2. **Phones only:** the tabs and filter row, then the **Live this week row** ("N apps went live this week", opens `filter=projects`; hidden when there are none). From 640 to 1119 px the same one-line row sits under the composer card.
3. **Tabs and filter:** **Everyone** (all cohort posts) and **Friends** (posts by your friends **plus your own**) as underlined tabs; at the inline-end one text button "All posts" with a chevron that opens a menu: All posts, Prompts, Projects (any post with a GitHub repo). These are the existing `tab` and `filter` params. Code posts show under All posts; there is no Code filter, because the market is where code is found (§6.15).
4. **"N new posts" pill:** shown only when the live link (or, while it is down, polling) finds new posts by others, and not for your own; it scrolls to the top and shows them. They never shift the list on their own.
5. **Posts:** one post card each (§6.4.3), newest first, loading 10 at a time on scroll with skeleton cards. `filter=prompts` and `filter=projects` show the same list filtered.

**Side columns (≥ 1120 px):** the **profile summary** (avatar, name, handle, bio, and Prompts, Projects and Friends counts that open that part of the profile); **Live this week** (up to 3 rows, posts from the last 7 days whose repo has a live URL, one per repo, each opening the live-app viewer, "All projects" opens `filter=projects`; hidden when empty); **Popular in the market** (under Live this week: up to 3 listings, §6.15; hidden when there are none); and **People in your cohort** (up to 3 members who are not friends and have no pending request, each with an **Add friend** button, "See everyone" opens People; hidden when empty).

- Live updates (§8.5 "Live link"): while the live link is open, a new post by someone else raises the pill at once and like and comment counts on cards change as they happen; while it is down the feed head polls every 30 s while the tab is visible. Your own changes show immediately, and the echo of your own event is ignored.
- Empty states: Friends tab with no friends says so and links to People. Filters with no results offer to clear the filter. They show Pit (§7.4, `docs/design/MASCOT.md` §3).
- **New-member card** (owner decision 2026-12-10; `docs/design/MASCOT.md` §4): while the signed-in person has no posts, a card welcomes them with Pit, "Share your first prompt", one line of explanation and a primary **Share a prompt** button that opens the composer with the prompt type chosen. From 1120 px it is the first card in the side column, above Live this week; below that it sits at the top of the feed column, under the composer card (on phones under the tabs). It disappears with the first post; there is no dismiss button and nothing is stored. On home it is the view's one primary action.
- Incoming friend requests are not on the home screen (they are on People, §6.8, and in Alerts).

### 6.4 Posts and the composer

#### 6.4.1 Post types and fields

Every post has an optional **caption** (plain text, max 5,000 characters, URLs auto-linked, direction auto-detected) plus exactly one type:

| Type | Required | Optional | Limits |
|---|---|---|---|
| Text | caption | none | caption required here |
| Image | 1 to 4 images | caption | alt text up to 500 characters each |
| Video | one **YouTube or Vimeo link** | none | links only; nothing is uploaded |
| Link | one URL | 1 to 4 images ("Screenshots") | http/https only. A GitHub repo URL shows the repo card (§6.5) instead of a link card (§6.6). YouTube/Vimeo URLs become embedded players. |
| Prompt | prompt text | model, output, a GitHub repo link, 1 to 4 images ("Screenshots") | prompt up to 20,000 characters, output up to 20,000 (Markdown), model up to 60 |
| Code | code | caption, language, a source URL, 1 to 4 images ("Screenshots") | code up to 20,000 characters (stored as typed: tabs, trailing spaces and CRLF kept), language up to 30 (a combobox with a list in code, free text allowed), source URL `https://github.com/...` or `https://gist.github.com/...` |

**Images (amended 2026-12-11, built 2026-12-14; §6.4.5):** Image posts, 1 to 4 screenshots on Prompt and Link posts and avatar upload are in. Uploaded videos are still out: a Video post is a link only, and a Video post takes no images. **Code** (added 2026-12-17, §6.15) is the sixth type; a Code post never sets the post's repo flag, so it is not a Project.

**Model field:** a combobox with suggestions that stores free text. Suggestions come from one editable list in code (seeded with Claude Opus 5.5, Claude Sonnet 5.5, Claude Haiku 5.5 and Claude Fable 5.2), plus models already used in posts. Anything can be typed.

#### 6.4.2 Composer behavior

- A type switcher (Text, Image, Video, Link, Prompt, Code) changes the fields shown. Switching type keeps the caption. Images added to a Text post make it an Image post (the Text pill then says "Remove the images to make a Text post"); Prompt, Link and Code posts keep their type and show the images as Screenshots; a Video post takes no images (any picked ones are deleted when it is posted).
- **GitHub detection:** when a repo URL is entered in a Link or Prompt post (debounced about 400 ms), the composer shows the repo card preview with the live site it found (§6.5.2). If none was found, it shows an optional field: "No live site found. Add a link to it?" The author-entered URL is used only when nothing was detected.
- **Code fields:** the code box is DM Mono, `dir="ltr"`, never wrapping, with a character count. **Tab inserts 2 spaces** (through the editing history, so Undo works; a selection of several lines indents each line); Shift+Tab, or Escape and then Tab, leaves the box (the first Escape does not close the dialog). The language combobox suggests about 20 names and accepts any text; the source URL field refuses anything that is not a GitHub or Gist address.
- **List in the market:** Prompt, Code and Link posts with a GitHub repo show a **List in the market** switch at the foot of the form; turning it on shows the listing fields (§6.15), and **Post** stays disabled until they are valid. The post and the listing are created in one request. The listing fields are part of the device draft.
- **Validation:** **Post** stays disabled until the post is valid. Errors appear next to the field and say how to fix them (e.g. "Paste a YouTube or Vimeo link"). The server validates again.
- **Draft autosave:** unsent drafts are saved on the device and restored when the composer reopens. **Discard** asks for confirmation in an in-app dialog.
- On success: toast **Posted**, composer closes, feed scrolls to the top, and the new post is visible.

#### 6.4.3 Post forms and the post page

A post is **one card** in every place it appears: feed, profile and post page (details in `docs/design/NETWORK.md` §4). A count of 0 is hidden everywhere.

- **Card:** header (avatar, name linking to the profile, "Shared a prompt / a project / a link / a video / a thought / a photo / N photos / code" with the relative time, "edited", and a **more** menu), the caption, the type-specific body, a **counts row** and an **action bar**. On phones the card is full-bleed. The more menu shows for every signed-in viewer: **Edit** (the author), **List in the market** or **Edit listing** and **Remove from the market** (the author of a Prompt, Code or repo Link post, §6.15), **Send in a message** (everyone) and **Delete** (the author, and the admin), in that order. **Send in a message** opens the share picker (`?view=share&post=<postId>`): your conversations you can send in (left, blocked and no-longer-friend chats are left out), then the friends you have no conversation with yet; choosing one sends the post as a chat message with a compact card (§6.14), and offline it sends nothing.
- **Prompt body:** the prompt block with its header ("Prompt" and the model) and no button; in the feed it is clamped to 6 lines (4 on phones) with a "Show full prompt" button shown only when something is hidden. An output, if any, is clamped to 4 lines with "Show more". An attached repo shows as a one-line **attachment**: GitHub logo, `owner/name`, description (opens the code viewer) and at the inline-end a primary **Open app** with a live URL, otherwise a secondary **View code**.
- **Code body:** a code block (DM Mono, `dir="ltr"`, never mirrored, no wrapping; long lines scroll sideways inside it), highlighted by Shiki when the language is known and plain otherwise. In the feed it is clamped to 12 lines (8 on phones) with **Show all code**; the post page clamps nothing. A source URL shows as a one-line attachment: GitHub logo, the path and **Open on GitHub**, which opens the source URL in a new tab (no code viewer, and no use recorded). Screenshots follow the block.
- **Market chip:** a listed post shows a small **In the market** chip (lucide `Store`, opens the post page) and the listing's title above the body; the author of an unlisted post sees "Not in the market" instead (§6.15).
- **Project body** (a link post with a GitHub repo): the **project card** (§6.5.3). Screenshots, when there are any, sit above it (above the link card on other Link posts).
- **Image body:** the image grid (§6.4.5) after the caption. On a Prompt post the grid follows the output block, labelled "Screenshots".
- **Counts row** (hidden with no reactions and no comments): at the inline-start up to three overlapping 20 px circles, one for each of the post's **top reactions** (most people first, ties in the fixed order of §6.7; the `like` circle is `--brand` with a filled white heart, the others `--bg` with their emoji; decoration only, hidden from screen readers), then the likers line (§6.7) with the **total** of all reactions; "N comments" at the inline-end, opening the post page. A post with only plain likes shows one heart circle, as before.
- **Action bar:** equal-width buttons **Like** (a tap likes; holding it, or ArrowUp, chooses another reaction, §6.7), **Comment** (opens the post page with the comment field focused) and, on prompt posts, **Copy prompt**, or on Code posts **Copy code** (shows **Copied** for 2 s; the exact text, no whitespace added). Copying from a listed post counts as a use (§6.15).
- No comments inside feed cards.
- **Live:** while the live link is open, counts on a card or the post page update as they happen (the likers line refreshes when its list is next opened), and a new, edited or deleted comment appears on the open post page without moving the comment field or what is typed in it.
- **Post page** (`/p/:postId`): Back, then one card, max 720 px: header (avatar, name linking to the profile, post kind and relative time, "edited", and the same **more** menu), caption, the type-specific body, the actions row, every comment and the comment field.
  - **Prompt block:** `--brand-soft` with a `--brand-line` border; a header with "Prompt" and the model; the whole prompt in DM Mono, always LTR. Copy lives in the action bar, not in the block. On the post page nothing is clamped.
  - **Output block:** `--surface`, label "Output", sanitized Markdown including tables (scrolling sideways inside the block).
  - The repo attachment or project card (§6.5.3) if a repo is attached.
  - **Listed post:** a **market panel** above the body, usage notes under it, and the tabs **Comments** and **Reviews** below (§6.15).
- Video posts: before play, the stored preview image when there is one, the title (else "<Provider> video"), the provider logo and a play button; never a bare black box. YouTube embeds use `youtube-nocookie.com/embed/ID`; Vimeo embeds use `player.vimeo.com/video/ID?dnt=1`; `referrerpolicy="strict-origin-when-cross-origin"`.
- **Likers line** (in the counts row): "Sofia Alvarez", "Maya Rosen and 1 other", real plural forms in both languages, never cuts a name; tappable, §6.7. The accessible name reads "… like this", or "… reacted to this" when the post has a reaction other than like. No stacked liker avatars: the circles beside it are reactions, not people.

#### 6.4.4 Editing and deleting

- Authors can edit the caption, the type-specific text fields (prompt, model, output, URL; for Code the code, language and source URL) and the images (add, remove, reorder, re-describe; an Image post keeps at least one; removed images are deleted on save), but cannot change the post type. Edited posts show "edited".
- Delete asks for confirmation in an in-app dialog (never `window.confirm`). Deleting a post deletes its comments, likes, mentions, images, its listing with the saves, ratings, reviews and uses (§6.15) and the notifications that point to it. The `media` rows go in the same transaction; the stored files go after the commit (§8.5).
- The server enforces who may edit or delete (§8.3) and a simple per-person limit on how fast posts and comments can be created.

#### 6.4.5 Images

**Composer.** An **Add images** button (lucide `ImagePlus`) on Image, Prompt, Link and Code posts opens the device picker (JPEG, PNG, WebP or GIF, several at once; phones also offer the camera). Paste and drag-and-drop of image files work in the composer. Each picked image shows as a thumbnail with a progress ring while it is processed and uploaded, and has **Remove**, **Move earlier / later** (buttons, so keyboard and screen-reader users can order them) and **Add description** (alt text, up to 500 characters, optional). **Post** is enabled only when every image has uploaded; a failed upload shows **Retry** on its thumbnail. Remove, Discard and closing the edit dialog without saving delete the upload on the server at once. Leaving the composer stops uploads in flight (each discards its own row) and keeps finished ones for the draft; unposted ones are swept after 24 h.

**Processing on the device**, before upload (`createImageBitmap`, a canvas or `OffscreenCanvas`, `toBlob('image/webp')`; no image library):
- Formats: JPEG, PNG, WebP and GIF. HEIC and every other format is refused ("This format isn't supported. Use JPEG, PNG, WebP or GIF."); so is a file the browser cannot decode.
- Input up to 15 MB.
- A still image (including a one-frame GIF) is decoded upright (`imageOrientation: 'from-image'`), scaled to at most 1600 px on its longest side (never upscaled) and encoded as WebP at quality about 0.82, with one retry at lower quality; above 1.5 MB after that it is refused. Re-encoding drops all EXIF and location data.
- An animated GIF is kept as it is, up to 2 MB and 1600 px on each side (owner decision 2026-12-13, checked in the browser and again on the server), and refused above that.
- A draft keeps the uploaded media **ids**, not the bytes (§6.13 still keeps device storage to prefs and drafts). Ids the server has swept are dropped when the draft reopens, with "Some images in your draft expired".

**Showing images.** The grid fills the card width with a 12 px radius and 2 px gaps: one image keeps its ratio, clamped between 4:5 and 16:9 (the rest letterboxed on `--surface`); two sit side by side; with three, one large image at the inline-start and two stacked at the inline-end; four make a 2 × 2 grid. The order follows the UI direction; the pictures themselves never mirror. The feed grid loads the 480 px thumbnail (`?v=thumb`), the viewer loads the original. Every `<img>` has `width` and `height` from the stored size, `decoding="async"`, `loading="lazy"` (except on the first card) and an `alt` from the description, else "Image 2 of 3, by Omar Haddad" (i18n). With `prefers-reduced-motion: reduce` an animated GIF shows a still first frame with a play button, and nothing plays until pressed (WCAG 2.2.2).

**Image viewer.** Tapping an image opens a full-screen overlay at `?view=image&post=<postId>&i=<index>` (§6.1): Back or Escape closes it, focus is trapped and returns to the tapped image. Swipe or the arrow keys move between images (Left and Right follow the reading direction), pinch or double-tap zooms, a counter ("2 / 4") and the description show under the image, and a close button sits in the corner.

**Limits** are in §4. A person over 40 MB, a full 4 GB total or the 400-a-month cap gets a message and no new upload ("You've used your 40 MB of images. Delete some older image posts to add new ones." or "Image uploads are paused: the shared storage is full. Tell the course admin."); text features keep working.

#### 6.4.6 @mentions

- **Where:** post captions and comments (chat uses the same token and picker, in the chat spec). Not in prompt, output, code, bio, listing notes or review text, and only of cohort members.
- **Typing:** in a caption or comment field, `@` at the start or after a space or punctuation opens a **people picker**; after a letter or digit it does not (so `name@mail.com` and `שלום@x` don't). The text after `@` filters members by display name and handle, in Hebrew and English, case- and niqqud-insensitive. It lists up to 6, friends first and then alphabetical, with avatar, name and `@handle`, as an ARIA **combobox** (Up and Down move, Enter or Tab picks, Escape closes; the field has `role="combobox"`). Picking inserts the mention, shown highlighted. Backspace or Delete at or inside a mention removes all of it; editing inside it turns it into plain text. At most **10** mentions per text. Each field stays a native `<textarea>` (`dir="auto"`) with a highlight layer behind it; IME composition is respected.
- **Stored form:** the text holds `<@USER_ID>` tokens. The server keeps the first 10 tokens that name a cohort member and rewrites every other one (past the 10th, or an unknown id) to plain `@handle` or `@unknown` text. A token typed by hand outside the picker is a real mention. Character limits count a mention as its displayed `@handle`.
- **Rendering:** a token shows as a link to `/u/<current handle>`, so a changed handle never breaks it, wrapped in `<bdi dir="ltr">`. An unknown id shows "@unknown". A blocked member still renders. The text-direction rule (§9) ignores tokens, as it ignores web addresses. Alert quotes and chat previews turn tokens into `@handle`.
- **Alerts:** §6.10. Mentioning yourself is allowed and creates no alert.

### 6.5 GitHub repo card, code viewer and live-app viewer

#### 6.5.1 Detection
A URL matching `https://github.com/{owner}/{repo}` (optionally followed by `/tree/...`, `/blob/...`, `.git`, a query or a hash) is a repo link. Owner and repo are normalized. Links to gists, issues, PRs or user profiles are treated as normal links (§6.6).

#### 6.5.2 Finding the live site (in this order, decided by the owner)
1. **GitHub Pages.** Use the `has_pages` field of the repo metadata. If it's true, compute the default URL: `https://{owner}.github.io/` for a repo named `{owner}.github.io`, otherwise `https://{owner}.github.io/{repo}/`. Confirm it with a server-side GET that follows redirects (custom domains redirect), and use the final URL. If the server holds a token that can read `GET /repos/{o}/{r}/pages`, its `html_url` may be used instead.
2. **The repo's `homepage` field** (this catches Vercel and Netlify deployments).
3. **The URL the author typed** in the composer (only offered when 1 and 2 found nothing).
4. None. The card shows only **View code**.

The resolved URL and its source (`pages`, `homepage`, `author`) are stored on the post (`RepoRef`, §8.4), so cards render instantly. They are refreshed in the background when the card is viewed after the cache expires.

#### 6.5.3 Project card and repo attachment (in the feed)
- The **project card** (a link post with a repo) has a preview band in the repo's tint (`tintFor`) with the GitHub logo (from simple-icons, since lucide has no brand icons), the short name and `owner/name` (LTR), never initials; then the description, a meta row (language with a colour dot, stars, last updated; items wrap whole, the star never splits from its number). The **repo attachment** on a prompt post is the one-line version (§6.4.3). Language dot colours are GitHub's, kept in `src/design/`.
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
- The preview is fetched when composing and stored on the post as text and URLs. Viewers don't refetch on every render. The preview image and favicon load from their own URLs; nothing is copied or uploaded.

### 6.7 Likes, reactions and the likers list

*(Reactions added 2026-12-17, owner request 2026-12-16; design `docs/superpowers/specs/2026-12-16-chat-bubble-and-reactions-design.md`, the "UX-spec"; decisions D9 to D22 in §13.1.)*
- **Like** is a button in the card's action bar (§6.4.3); it toggles instantly (optimistic), fills the heart in `--brand-text` and sets `aria-pressed`. A **tap** is the `like` reaction, as before; a tap when you already have any reaction takes it back. A short "pop" animation plays after your own reaction (a fade with reduced motion).
- **Six reactions:** `like` (the lucide heart), `laugh`, `wow`, `fire`, `celebrate` and `insight` (system emoji for the five). The glyphs are `\u{...}` escapes in one file, `shared/rules/reactions.ts`; the database stores ids, never emoji. Names are i18n keys ("Like", "Haha", "Wow", "Fire", "Celebrate", "Insightful"). Reactions are on **posts only**.
- **One reaction per person per post.** Choosing another replaces it (the row keeps its time, and it makes no new alert and does not move an alert group); choosing the one you already have does nothing.
- **The picker** (a non-modal Base UI popover above the Like button, a `role="menu"` of six `menuitemradio` buttons, each at least 44 px, with the name in a tooltip and for screen readers): **press and hold 500 ms** (touch, pen or the left mouse button) or **hover 500 ms** on a device that hovers opens it; from the keyboard **ArrowUp** on Like, the Menu key and Shift+F10 open it, as do a right click and an early Android long press, whose context menu is suppressed. Sliding from the held button to a reaction and letting go chooses it; a tap on one chooses it; a move of more than 10 px, or a scroll, cancels a hold (a native `touchmove` guard stops the page scrolling during it). Arrows move the focus by what the eye sees (in Hebrew, Left moves to the next reaction, toward the inline-end), Escape closes it and returns the focus to Like, Tab closes it and the focus continues. A hold never also likes the post, selects text or opens the browser's menu.
- **The counts row** shows the top three reactions as circles (§6.4.3). The **likers line** shows "Maya Rosen and 2 others" and is read as "… reacted to this" when any reaction is not `like`, and as "… like this" when all are likes.
- Tapping the likers line opens the **likers list** (titled "Reactions"): avatar, name, a badge with that person's reaction and the friend button per person (§6.8), newest first (up to 500), and a **Message** button for each friend (§6.14). **Tabs** (All, then one tab per reaction that exists, each with its glyph and count, e.g. "Fire 4") show only when **two or more kinds** of reaction have people; the counts are over every row, not only the 500 listed.
- Hebrew calls the feature **"תגובות אימוג'י"** ("תגובה" alone is a comment).
- **Live:** `post.counts` carries the post's top reactions; an own reaction made in another tab or device of yours updates here too (§8.5).

### 6.8 People and friends
- `/people` shows the cohort directory. Search by name or GitHub username (client-side). Each person has a card with avatar, name, bio line and a **friend button**.
- **Friend button states:**

  | State | Button |
  |---|---|
  | None | **Add friend** |
  | You sent a request | **Requested**, with a **Cancel request** option |
  | They sent a request | **Accept** and **Decline** |
  | Friends | **Friends**, with **Unfriend** in a menu and a confirmation dialog |

- **Message** (neutral, never the primary action) sits beside the friend button of a **friend** on People cards, in the profile header and in the likers list (§6.14). Not for non-friends, yourself or a blocked account (§6.12). A friend with "Show when I'm online" on shows a green dot while connected (§6.14).

- Incoming requests appear at the top of `/people` and in Alerts.
- When nobody else is in the directory, `/people` shows its empty state with Pit (§7.4).
- **Friendship effects:** it powers the Friends feed tab, "friend posted" alerts (§6.10), who can start a 1-to-1 chat or add you to a group, and who sees your online status (§6.14). Unfriending makes a shared 1-to-1 chat read-only. Posts are visible to the whole cohort regardless of friendship (decided by the owner).

### 6.9 Profile
- Shows a round avatar, name, handle, bio (max 160 characters), GitHub username (links to github.com), website and friend count. Your own profile has **Edit profile**; other people's profiles show the friend button.
- Layout: `docs/design/NETWORK.md` §6. One centred column (max 760 px): a header card with a brand-soft band, a 112 px avatar, name, handle, bio, inline counts (prompts, projects, friends) and the friend action (§6.8) or **Edit profile** on your own profile.
- Tabs: **Posts** and **Friends** (grid of friends). The Posts tab starts with a **Projects** card (project cards in a grid, 2 columns from 640 px, this person's posts that have a GitHub repo, hidden when none; it replaces "Live apps"), then the person's posts as post cards (§6.4.3).
- A Posts or Friends tab with nothing in it, and a profile that is not found, show Pit (§7.4, `docs/design/MASCOT.md` §3).
- Profile editing lives in Settings → Profile. No cover photo.
- **Avatars:** round. The order is the **uploaded photo**, then the GitHub avatar (`https://github.com/<username>.png`) when a GitHub username is set, then initials on the person's tint (§7.1); each falls back to the next when it is missing or doesn't load. **Change photo** in Settings → Profile opens the picker and then a square **crop** overlay (`?view=avatar`, §6.1): the picture fills a circle preview, drag moves it and the arrow keys move it by 8 px, a slider or `+` / `-` zoom it from 1 to 4 times, and the output is **256 × 256 WebP**, processed on the device like a post image. **Remove photo** (after a confirmation) falls back to the next source. A changed photo replaces the old media row (the old files are deleted after the commit), and the avatar URL carries the media id, so a cache never shows a stale face. Three seeded people have photos; the rest use initials.

### 6.10 Alerts (in-app notifications)

**Types and when they are created** (on the server, §8.3):

| Type | Created when |
|---|---|
| `like` | Someone likes or reacts to your post (§6.7): one type, one preference |
| `comment` | Someone comments on your post |
| `friend_request` | Someone sends you a request |
| `friend_accept` | Someone accepts your request |
| `friend_post` | A friend publishes a post |
| `mention` | Someone mentions you in a post caption, a comment or a chat message (§6.4.6, §6.14). "Omar mentioned you in a post" / "… in a comment" / "… in a message" (1-to-1) / "… in Project X" (group) |
| `listing_saved` | Someone saves your listing (§6.15). "Omar saved your listing" / "Omar and Maya …" / "Omar and 2 others …"; opens the post page |
| `listing_reviewed` | Someone rates your listing for the first time, or changes the text of their review (§6.15). "Maya rated your listing", with the stars (read aloud as "4 stars out of 5") and the first line of the review; opens `/p/:postId#reviews` |

**Rules:**
- No notifications for your own actions.
- **Grouping:** unread `like`, `comment` and `listing_saved` notifications for the same post merge ("Omar and 3 others liked your post") and move to the top. `listing_reviewed` is never grouped; a stars-only change makes no alert, and a changed review text replaces that person's unread one. `mention` alerts are **never grouped**, and a mention alert and a `comment` alert for the same comment both appear (different reasons); mentioning the post's own author in a comment creates only the `mention` alert. Unliking (or unsaving) removes that person from an unread group; an empty group is deleted; removing a rating takes its alert back.
- **Reaction text:** a `like` alert says "Omar liked your post" when every person in its group used `like`, "Omar reacted <emoji> to your post" when every one used the same other reaction (the glyph is hidden from screen readers and the name is read instead), and "Omar reacted to your post" when they differ. Changing a reaction later does not change the group or its place.
- An accepted request turns the `friend_request` alert into "You and Omar are now friends".
- **Mentions and edits:** only mentions *added* by an edit create alerts; removing a mention deletes its unread alert; deleting the post or comment deletes its mention alerts. Tapping a mention alert opens the post, and for a comment goes to `/p/:postId#c-<commentId>` (§6.1). Mentioning yourself creates no alert.
- **Chat mentions:** a message mention alerts only a member whose membership period covers the message, **even when the conversation is muted**, and respects the Mentions preference. It opens `/messages/:conversationId#m-<messageId>`. Deleting the message, or editing the mention out, removes the unread alert; a deleted conversation removes its alerts. New messages themselves are never alerts: they count on the Messages item (§6.14).
- **Preferences** (§6.11) are per type. When a type is off, its notifications are not created.

**The Alerts page:**
- Newest first. Unread items are highlighted. **Mark all as read**. With no alerts, the page shows Pit asleep ("all caught up", §7.4).
- Tapping an item marks it read and goes to the post or profile.
- The badge count is the number of unread items (groups count once), shown on the Alerts nav item on `--brand`. While the live link is open a new or changed alert updates the list and the badge at once (the server sends the count and the client also refetches); while it is down they poll every 30 s.

**Phase 1:** no OS push notifications. Settings explains that push arrives in a later update and shows how to install the app now, which iPhone users need for push later (§6.13).

### 6.11 Settings

| Section | Contents |
|---|---|
| Profile | Edit name, handle, bio, GitHub username (also used for the avatar, §6.9), website; **Change photo** and **Remove photo** (§6.9); "Images: 12.4 MB of 40 MB" (this person's stored media) |
| Language | English / עברית. Defaults to the browser language, falling back to English. |
| Theme | System / Light / Dark |
| Alerts | A toggle per alert type (§6.10), the first labelled **Likes and reactions on your posts** (it covers all six reactions), including **Mentions** ("Mentions in posts and comments", on by default; off creates no mention alerts), **Saves of your listings** and **Ratings and reviews of your listings** (both on by default; §6.15) |
| Privacy | **Show when I'm online** (on by default): "Friends see a green dot when you are online. When this is off, you do not see theirs either." It hides your status from your friends and theirs from you (reciprocal). The section also says "Chats are private between their members." (the admin has no access to chats they are not in, §6.14) |
| Install the app | Platform-specific instructions and an install button where supported (§6.13), plus storage used on this device (`navigator.storage.estimate()`) |
| Account | **Connected sign-ins**: GitHub and Google, each **Connected** or a **Connect** button (hidden when the server has no provider set up; the provider's email may differ from the account's). **Change password** (current + new; signs out other devices; hidden for an account with no password) and **Sign out** |
| Accounts (admin only) | The shared image totals ("All images: N of 4 GB", "N of 400 uploads this month") and the list of real accounts (name and email) with **Reset password** (only for accounts that have a password: the admin sets a new one and passes it on by hand) and **Block** / **Unblock** (§6.12). Your own row has neither |
| Demo tools | **Local development only** (see below). Never shown on the deployed app. |

**Demo tools** (local development against a local database only; they would let anyone tamper with real people's data, so the server refuses them anywhere else):
- **Act as:** switch the session to any person, to test friend requests, likes and alerts end to end.
- **Simulate activity:** seeded people like, comment on and send requests to the current user, so Alerts come alive.
- **Reset demo data:** remove and re-insert the seed content, with confirmation. Local accounts and their own posts stay.

### 6.12 Admin
- The admin (an account listed in `ADMIN_EMAILS` whose email GitHub or Google has verified, §6.2) sees **Delete** on every post and comment, with confirmation. A small "Admin" label appears on its profile.
- The admin can **reset a member's password** from Settings → Accounts, since there is no email reset yet. A reset also ends the person's sessions, **disconnects GitHub and Google** and marks the account's email as unverified, so a wrong or hostile connection is undone and doesn't come back by itself; the person connects again from Settings.
- The admin can **block** a member (after a confirmation) and **unblock** them. Blocking ends their sessions and refuses every sign-in, by password or provider; their posts and comments stay. Admins can block other admins, as they can reset them, but not themselves.
- **Blocked accounts in friends and chats (2026-12-14):** a blocked account leaves friend lists, People suggestions, incoming requests and the share, group and mention pickers (no row is deleted, so unblocking restores all of it); a request to it, or accepting one from it, is 403 `blocked`; decline, cancel and unfriend still work. People and profiles show no Add friend and no Message button for it, only "This account is blocked". Its open live connections close at once (code 4003) and it cannot connect again. In chat the other person's 1-to-1 becomes read-only ("This account is blocked"); in groups it stays listed as **Blocked**, receives nothing, cannot be mentioned or added and does not count toward the 20. Its posts, comments and old messages stay. **The admin has no extra access to chats** (§6.14); blocking is the only moderation tool there.
- **Known limitation:** an account with no password has nothing to reset, so a wrong second connection on it can't be removed in the app. Block the account, or remove the connection by hand in the database.
- If someone misbehaves, the admin blocks them, deletes their posts and comments and rotates the invite code. Deleting accounts is Phase 2, as is an invite-code admin screen.

### 6.13 PWA and installation
- **Manifest:**

  | Field | Value |
  |---|---|
  | `name` | PromptPit |
  | `short_name` | PromptPit |
  | `display` | `standalone` |
  | `start_url` | `/` |
  | `theme_color` | #FFFFFF, plus a dark-scheme `<meta name="theme-color">` of #121216 |
  | `background_color` | #FFFFFF |
  | Icons | 64/192/512, maskable 512 and Apple touch icon 180, generated from one SVG with `@vite-pwa/assets-generator` |

  The icon is **Ring P** (owner-supplied, 2026-12-07; files and rules in `docs/design/icons/README.md`): a rounded stem and a ring that read as a P, with a dot in the ring; white on a violet (#7C3AED) rounded square for the app icon (full-bleed square for maskable and Apple), a simplified dot-less version for the favicon. The header shows the mark before the "PromptPit" wordmark; the logo never mirrors in Hebrew.
- **Service worker** (vite-plugin-pwa, prompt mode):
  - Precaches the app shell and fonts.
  - Runtime caching: GitHub API responses stale-while-revalidate, short TTL. Data and auth routes (`/api/data/*`, `/api/auth/*`) are never cached, and a navigation to `/api/*` (the GitHub and Google callbacks) is never answered with the app shell.
  - When a new version is waiting: toast "A new version is ready", with **Reload**.
- **Offline:** the app shell opens. Data screens show a clear "You're offline" state with Pit (§7.4) instead of stale data, and actions that would change data are refused with the same message. There are no offline writes, with one exception: a chat message sent while offline or disconnected is queued and retried (§6.14); edits, deletes, group changes and every other action are still refused. Opening the app with no connection and no stored session shows the same Pit, with "no connection", and clears itself when the network is back. Composer drafts stay on the device. GitHub and link previews show an offline state with the stored snapshot if one exists.
- **Android/desktop Chrome:** capture `beforeinstallprompt`. Show an **Install app** button in Settings and a one-time dismissible banner after the second visit.
- **iPhone/iPad:** when Safari is not running as an installed app, show a one-time dismissible sheet: "Install PromptPit: tap Share, then Add to Home Screen" with a small illustration. The same instructions appear in Settings. (iOS has no install-prompt API, and push only works once installed, which matters for Phase 2.)
- Device storage holds only UI preferences (including the chat dock's open windows, kept per account in `pp.ui`), composer drafts (post drafts and, per thread, chat drafts: `pp.chatDraft.<userId>.<threadKey>`) and one session hint (`pp.signedIn`: the signed-in member's opaque id only, no name, email or token; cleared on sign-out, on a 401 and when onboarding is not finished), which lets the app shell and the member's draft open offline after a reload (added 2026-12-11, M9.2). A `QuotaExceededError` while saving a draft shows a clear message and the post itself can still be sent.

### 6.14 Messages: chat, presence and the dock (owner decision 2026-12-11, as built 2026-12-14)

Design and reasons: the RC-spec. Limits: `CHAT_LIMITS` in `shared/rules/chat.ts` and `REALTIME` in `shared/rules/realtime.ts`.

**Who can chat.** A 1-to-1 chat needs a friendship, and there is at most one per pair (`direct_key`). A **group** has 2 or more friends of its creator at creation, at most **20** members (blocked ones do not count), and a name of at most **60** characters. A member adds **their own friends**; the owner renames and removes; anyone leaves; if the owner leaves, ownership passes to the member who joined earliest; a group whose last member leaves is deleted with its messages, mentions and images. **The admin has no access to chats they are not in** (owner decision 2026-12-11): no admin read path and no admin delete of anyone's message. Messages are not end-to-end encrypted, so the database can be read by whoever holds it.

**Starting a chat.** A **Message** button (§6.8) opens the existing conversation, or an unsent thread at `/messages/to/:handle` (its draft is kept under the other person's id). The conversation is created inside the first send, in one transaction with the message; the URL is then replaced (no new history entry) and the draft and the cursor move to the new thread. From 1120 px, off the chat pages, the button opens a dock window instead of navigating; below that it goes to the thread page.

**The conversation list** (`/messages`). Each row: avatar (for a group, two members' avatars), name, a preview line (mentions as `@handle`, "Photo", "Code", "Shared a post", "Message deleted", or the system line), the relative time, and for 1-to-1 rows a green presence dot. Unread rows are bold with a 10 px `--brand-mark` dot (not a count); muted rows are bold with a muted icon and no dot. Ordered by last activity, 20 at a time with **Load more**. A row menu has **Mute** and **Unmute**. A neutral **New group** link heads the list. With no chats: Pit (`wave`), "No messages yet" and **Find friends**. A row for a chat the person can only read shows no composer in its thread (below).

**The thread.** Messages are grouped by sender and by day ("Today", "Yesterday", a date). Your own are bubbles at the inline-end on `--brand-soft`; others at the inline-start on `--surface`, with the name shown for groups. Each bubble sets `dir` by the §9 letter-counting rule; code is always LTR and never mirrors. The page loads 30 messages and loads older ones when scrolled up, keeping the scroll position; at the bottom the view stays pinned, otherwise a **New messages** pill (lucide `ArrowDown`) appears and the list never jumps.
- **A message** may combine: text up to **4,000** characters (links auto-linked, mentions as §6.4.6, picker limited to the active, unblocked members); **1 to 4 images** (the §6.4.5 pipeline, `kind: 'message'`, the same quotas; added by button, paste or drag and drop, and disabled offline); **one code block** up to **20,000** characters with an optional label of at most 30, plain monospace, `dir="ltr"`, a **Copy** button, collapsed after **12** lines with **Show more** (chat code is not syntax-highlighted); and **a shared post** (a compact card with author, kind, first line and first image, linking to `/p/:postId`, or "This post is no longer available").
- **Edit** your own text or code within **15 minutes** ("edited"; images cannot be edited; clearing everything is refused). **Delete** your own message while you are a member: it stays in the thread as "Message deleted" and its images and mention alerts are removed. A person who left or was removed can read their periods but can no longer send, edit or delete (`forbidden`, reason `not_member`).
- **Composer:** the mention input, **Add images**, **Code block** and **Send**. From 640 px Enter sends and Shift+Enter adds a line (Enter never sends during IME composition); below 640 px Enter adds a line and the button sends. One draft per thread on the device.
- **Seen:** a 1-to-1 shows "Seen" under your newest message the other person has read; a group shows "Seen by N", which opens the list of readers. A message counts as read only while it is visible in an open thread whose document is visible and focused (in a dock window: while the focus is inside that window). Opening a thread through a `#m-` link does not mark it read. The read cursor never moves back.
- **Typing:** "Omar is typing…", "Omar and Maya are typing…", "Several people are typing…" above the composer. Sent at most every 3 s, shown for 6 s, dropped by the server when sooner than 2 s apart.
- **Presence:** a green dot (`--success`) on the avatar of a **friend who is online** (a live connection exists) when both people have "Show when I'm online" on (§6.11). It shows on People cards, the profile header, list rows, the thread header and dock heads and windows. There is no heartbeat: a person is online while at least one of their sockets is open.
- **Read-only chats** show a footer instead of the composer: "You're no longer friends" with **Add friend** (1-to-1 after unfriending), "This account is blocked", or "You're no longer in this group". History stays readable; sending is refused (`forbidden`, reasons `not_friends`, `blocked`, `not_member`).
- **Connection and queued sends:** a slim line at the top of the thread or window says "Connecting…" (hidden for the first 2 s) or "Reconnecting…", and nothing when connected. A message sent while offline or disconnected shows **Sending…** inside its bubble and is retried with the same client id (so it arrives once); after **2 minutes** it shows **Not sent · Retry** with Delete. A server refusal other than offline or a transient error fails at once. The queue is in memory, so a closed tab loses unsent messages: a `beforeunload` warning shows on any page while a send is pending. Edits, deletes and group changes are refused offline ("You're offline").

**Groups UI.** `/messages/new`: a name and at least 2 friends (searchable). The info screen lists members (labels **Owner** and **Blocked**), with **Rename** (owner), **Add people** (your own friends), **Remove** (owner), **Leave** (a confirmation; it says when the leaver is the last member or the owner) and **Mute**. Thread lines for `created`, `added`, `removed`, `left` and `renamed` come from i18n keys, never from stored HTML. **History:** a new member sees messages from when they joined; a departed one keeps read-only access to their periods; each membership is its own period, so a person who rejoins sees every period but never the gap.

**Mute and counts.** The **Messages badge** (nav item and popover) is the number of conversations with unread messages that are not muted (99+ cap), never in Alerts. Mute is per person per conversation. No sounds and no tab-title counter.

**The chat dock (from 1120 px, `useThreeColumns()`).** Off the chat pages, the **Messages** item of the top bar opens a popover ("Recent chats", **See all in Messages**); choosing a row opens a **chat window** (about 328 × 440, white card, shadow) along the bottom at the inline-end. Up to **3 windows** fit side by side; opening another collapses the oldest into a **chat head** (avatar with an unread badge and presence dot); the dock keeps at most 8 chats. Each window has **Minimize**, **Open full page** (closes the window, goes to `/messages/:id`) and **Close** (the focus moves to the previous window, else to the head, else to the chat bubble; the Messages item only as a fallback). Windows are `role="dialog"`, `aria-modal="false"`, labelled by the chat name; the focus moves in on open (to the box), is not trapped, and **Escape minimizes** the window and focuses its head. The dock adds no history entries, is hidden on `/messages*` and below 1120 px, and its open windows are per-account device preferences (`pp.ui`, `dock`) that survive a reload and follow other tabs. An incoming message never opens a window: it changes the badge, the head and the list. An image opened in a window uses `?view=image&msg=…&conv=…` (§6.1).

**The chat bubble (from 1120 px, UX-spec §6, owner request 2026-12-16).** The lowest item of the dock's rail, at the inline-end bottom corner (the left in Hebrew), is a 56 px round button showing **Pit thinking** (§7.6, cropped to the head). It is part of the dock, so it shows only from 1120 px, when signed in, and not on `/messages*`; below 1120 px nothing changes. It sits in the rail under the heads, so it never covers a window or a head, and `--dock-clearance` (the page's bottom space, read by toasts, the install banner and the side columns) is the larger of 440 px (a window is open) and 88 px plus 56 px for each head. Look: `--brand-soft` fill, 1 px `--brand-line` border, the card shadow, never solid `--brand`; no motion at rest (hover and press change only the fill). The unread badge (the only violet part) shows the same number as the Messages item (unread unmuted conversations, "99+"); the accessible name is "Open chats" or "Open chats, 3 unread conversations". Pressing it opens a non-modal panel above it, 320 px wide, with the same "Recent chats" rows as the top-bar popover (one shared component) and **See all in Messages**; choosing a row closes the panel and opens that chat as a dock window; Escape or a click outside closes it and returns the focus to the bubble. Closing the last window focuses the bubble. The dock is one always-present landmark named "Chats".

### 6.15 The code market (owner decision 2026-12-11, as built 2026-12-17)

Design and reasons: the MK-spec. Limits: `MARKET` and `RATE_MARKET` in `shared/rules/market.ts`. Everything is free: no prices, licenses, badges, versions, review replies or approval queue. **A listing is its post** (a 1:1 `listings` row), so comments, likes and the feed are reused and nothing is kept twice.

**Which posts, and who.** A Prompt post, a Code post (§6.4.1) or a Link post with a GitHub repo can be listed. Only the author lists, edits or removes a listing; anyone else gets `forbidden` or `not_found`. A Text, Image or Video post, or a Link post without a repo, is refused (`not_listable`).

**The listing form** (a dialog, `?view=listing&post=<postId>`, §6.1; the same fields sit in the composer under the **List in the market** switch, §6.4.2):
- **Title** (required, up to 80, direction by §9); **Category** (required: Prompts, Prompt packs, Agent skills, CLAUDE.md and rules, Code snippets, UI components, Templates, Scripts and tools; **Templates** only when the post's repo is a GitHub template); **Tags** (0 to 5, each up to 24, lower case, Hebrew or Latin letters, digits and inner `-`; a space becomes `-`, niqqud is dropped, a repeated tag is kept once, and tags already in use are suggested as the person types); **Usage notes** (optional, sanitized Markdown up to 2,000, no mentions).
- Limits count characters as code points (an emoji is one).
- **Where it is done:** the composer switch, and the post's more menu: **List in the market** (or **Edit listing**) and **Remove from the market** (after a confirmation).
- **Template check:** for a repo, the server asks GitHub for `is_template` (answers are cached 60 s per repo) on every listing write and every edit of a listed post. If GitHub is down or limited it keeps the stored flag for the same repo, and treats a new or changed repo as not a template. A project listing then offers **Use this template**, else **Open on GitHub**. If a repo stops being a template, Use this template becomes Open on GitHub at once; the Templates category stays until the next listing edit, which then refuses it (`template_only`).
- **Removing** keeps the post. Saves, ratings, reviews and the used count are kept but hidden, and return when it is listed again (the first listing date is kept). Deleting the post deletes the listing and all of these. While unlisted the listing shows only in the author's **My listings**, marked "Not in the market"; it is gone from All, Saved, search, Popular and tag suggestions; a save or rating is `not_found`; a use is answered 204 and recorded nowhere.
- **Editing a listed post:** the type cannot change (§6.4.4). Turning a listed Link post's URL into something that is not a repo is refused (`conflict`, reason `listed`, "Remove it from the market first"). Editing the caption, prompt or code updates the search text.
- **Limits:** 10 listing writes per person per 10 minutes (`rate_limited`, reason `listing_rate`; unlisting is not counted) and 30 ratings per 10 minutes, counted from the append-only `market_actions` log, which is why a retry cannot slip under them; 60 use records a minute per person (in memory, one process; the client ignores a 429).

**Primary action** (one violet button per view, §7): **Copy prompt** for a Prompt listing (an attached repo stays a secondary attachment, with **Use this template** when it is a template), **Copy code** for a Code listing, **Use this template** (`https://github.com/<owner>/<repo>/generate`) or **Open on GitHub** for a project listing. In the feed it is the action bar's Copy; on the listing page the market panel's primary action replaces it, and **Open live app** turns secondary.

**Used count.** The number of **distinct members, not the author**, who copied, opened on GitHub (the code viewer or **View code** from a listing too) or used the template at least once. The server records the first action of each (listing, person) pair (`via` is `copy`, `github` or `template`) and ignores the rest, always answering 204; the client never waits for it or shows its errors. Copying from the feed card of a listed post counts.

**Saves, ratings, reviews.**
- **Save** (lucide `Bookmark`, `aria-pressed`, optimistic like likes): any member except the author. Saved listings are in **Market → Saved**.
- **Rating:** 1 to 5 stars, one per member, who can change or remove it; the author cannot rate (`own_listing`). An optional **review** (up to 1,000, plain text, no mentions, direction by §9) goes with it. The five stars are a radio group that stays left to right in Hebrew too (it is a scale, like numerals): Right and Up add a star, Left and Down take one away (owner decision 2026-12-17).
- **Display:** from **3 ratings** the average to one decimal ("4.6") beside the count ("12 ratings"); below 3, "New" and the count ("New", "2 ratings"), never a high average from one or two ratings. No "·" between them, except on the Popular card (below). **Top rated** sorts by a Bayesian score `(sum + 3.5 × 3) / (count + 3)` (the `listings.bayes_score` column), so one 5-star rating ranks below twenty ratings averaging 4.5.
- **Reviews** (the **Reviews** tab of the listing page, your own rating form on top when you are not the author): newest first, 20 at a time, avatar, name, stars, text and "edited". There are no replies. A member removes their own rating (and review); the admin can delete any review, which removes that whole rating (as with comments, §6.12).

**Alerts** (§6.10): `listing_saved`, grouped like likes ("Omar and 2 others saved your listing", opens the post page), and `listing_reviewed` ("Maya rated your listing" with the stars and the first line of the review, opens `#reviews`; never grouped). The first rating alerts without text; a changed or removed review text replaces the rater's unread alert; a stars-only change makes none; removing a rating or an unsave takes the alert back; there is none for your own actions. The stars and the quote are read when the list is loaded, so a read alert can show newer text.

**Live** (§8.5): `listing.changed { postId }` goes to every connected person except the actor and names nobody, so no client learns who saved or used a listing. The actor's own tab updates from the answer of its own request; other people's tabs refetch the listing, its reviews and Popular and mark the market lists stale, and the actor's other tabs catch up on their next read (the event leaves out the actor as a person, not the tab).

**The market page** (`/market`, Market is the fourth item of the navigation, §6.1):
- **Layout:** a search field (type `search`, in a `role="search"` form, `dir="auto"` while typing, debounced 300 ms, Enter searches at once), category chips (sideways scroll on phones), the **sort** menu (the text-button-with-chevron pattern of the feed filter: Relevance only while there is a search, Newest, Most saved, Most used, Top rated), and the tabs **All**, **Saved** and **My listings** (the author's, unlisted ones included). The URL holds all of it: search replaces the history entry, chips, tabs, sort and tags push one, an unchanged state pushes none.
- **Listing card:** title (direction by §9), category, tags (a tag opens `/market?tag=<tag>` everywhere), author avatar and name, the type icon, a 3-line preview of the prompt or code (DM Mono, LTR, at most 300 characters) or the repo line, then ★ and the rating display, saves and used, and **Save**. It opens `/p/:postId`. Screenshots do not show on cards. 10 cards load at a time on scroll; the client drops repeats by post id.
- **Search** is case-insensitive and ignores niqqud (both sides go through `searchKey`); it matches the title, tags, notes, caption and the prompt or code text with `ILIKE` (the characters `%`, `_` and `\` are literal), up to 100 characters (a blank search is no search). It ranks a title match first, then a tag, then a close title (`pg_trgm` `word_similarity` of at least 0.4, applied only when the search key is 3 or more characters; `MARKET.fuzzy`), then the rest, newest first within each. With no search the list is newest first. A sort the person picks overrides relevance; every sort ends on newest first. `pg_trgm` extracts trigrams from Hebrew letters on the local Postgres (checked 2026-12-16, `api/_db/trgm-locale.db.test.ts`); the same check on Neon is still an owner step, and if it fails `MARKET.fuzzy` goes to `false` and search stays correct, because `ILIKE` is always the matcher.
- **Empty states** with Pit: no listings yet (with a link that opens the composer), no results (**Clear filters**), nothing saved, nothing of mine.
- **Listing page** (`/p/:postId`): the post page (§6.4.3) with the market panel above the body (title, category, tags, rating, saves, used, **Save** and the primary action), usage notes under the body, then the tabs **Comments** (as today) and **Reviews**.

**Popular in the market** (side column from 1120 px, under Live this week, §6.3): up to 3 listings with the most saves **made** in the last 30 days (counted from the save's own time; ties go to the newest listing; filled up with listings with no recent saves, newest first, so it shows whenever there is a listing), each with the title, the author's first name and ★ with the average or, under 3 ratings, "New · 2 ratings" ("New" with no ratings; owner decision 2026-12-17). **See the market** opens `/market?sort=saved`. Hidden when there are no listings.

**Seed.** About 11 listed seed posts (3 Code posts, one template repository, prompts and projects in both languages) with saves, ratings, reviews and uses among seed people; one listing has 2 ratings ("New") and one has 5 or more. `db:unseed` removes them and recounts the counters of real listings that seed people touched (§8.4).

---

## 7. Design system: Community look on the network layout

**Concept.** A friendly community app: white cards with a soft shadow on a light grey page, round avatars on tints, underlined tabs, a composer card and a Live this week row, and **one violet accent for every action and active state**. **A prompt post reads as blocks, not bubbles:** the prompt is a `--brand-soft` block with a `--brand-line` border, the model's output a `--surface` block under it, a code post a monospace block, and a project is a card with a live-app button; the same colours serve chat bubbles (§6.14) and the market (§6.15). Layout: `docs/design/NETWORK.md` (owner decision 2026-12-09), which wins over this section where they differ. Exact values: `docs/design/COMMUNITY-LOOK.md` (owner decision 2026-12-07, after the Figma "Community App (Community)" file) and `docs/design/CLEAN-PASS.md`; the older Show and Tell and Pit Board looks are history (`docs/archive/`).

### 7.1 Color tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--page` | #F7F8FA | #121216 | Page background behind the cards |
| `--bg` | #FFFFFF | #1C1C22 | Cards, inputs, sheets |
| `--panel` | #FFFFFF | #1C1C22 | Bars, the tab bar |
| `--surface` | #F7F8FA | #24242C | Output block, repo card, inactive chips, chat bubbles of others, areas inside cards; in dark, dialogs and sheets sit on it |
| `--ink` | #212121 | #EDEDF0 | Text |
| `--muted` | #5B7083 | #A2A9B8 | Secondary text, inactive tabs, nav and icons |
| `--line` | #EBEEF0 | #2E2E38 | Card borders, dividers, the line under tab rows, tab-bar top border |
| `--line-strong` | #D9DEE3 | #3A3A46 | Input borders |
| `--brand` (violet) | #7C3AED | #7C3AED | Fills that carry white text: primary buttons, Post, Copy prompt and Copy code on a listing page, the "N new posts" pill, unread badge |
| `--brand-foreground` | #FFFFFF | #FFFFFF | Text and icons on `--brand` |
| `--brand-text` | #7C3AED | #A78BFA | Violet as text or an icon: active tab and nav, liked heart, text buttons, links |
| `--brand-soft` | #F5F3FF | #2A2340 | Prompt block fill, profile bands, your own chat bubbles, the chat bubble beside the dock, unread alert rows |
| `--brand-line` | #DDD6FE | #453A70 | Border of the prompt block |
| `--brand-mark` | #7C3AED | = `--brand-text` (#A78BFA) | Violet for **non-text marks** that need 3:1 against the card, page, surface and `--brand-soft`: the active tab underline, the ring of Live circles, the checked switch, the unread dot (M5/M8). `--brand` stays a fill that carries white text (5.70); white on #A78BFA would be 2.72 |
| `--like` | = `--brand-text` | = `--brand-text` | Liked state |
| `--nav-on` | = `--brand-text` | = `--brand-text` | Active nav item |
| `--unread` | = `--brand-soft` | = `--brand-soft` | Background of unread alert rows |
| `--card-shadow` | 0 2px 12px rgb(113 128 150 / 0.10) | 0 2px 12px rgb(0 0 0 / 0.35) | Cards, composer card, right-rail cards; the tab bar uses the same shadow upward |
| `--success` | #1E7B4A | #4CC38A | "Live site found" in the composer |
| `--focus` | #7C3AED | #A78BFA | 2 px focus ring with 2 px offset |
| `--danger` | #B3261E | #FF8A80 | Destructive actions and errors, as text or outline only: a destructive button is never filled, and it sits behind the existing confirm dialog |

- **Tints:** light `--tint-butter` #FBEDC4, `--tint-sky` #DCEBFB, `--tint-mint` #D9F2E3, `--tint-blush` #FADFD8 with `--on-tint` #212121; dark butter #4A3F1C, sky #1E3550, mint #1D3F30, blush #4D2B24 with `--on-tint` #EDEDF0 (8.9 to 10.7:1). Each person and repo gets one, deterministically (`shared/rules/avatar.ts`).
- **Violet has one job:** solid `--brand` fill only for the one primary action of a view, card, tile or list row, and for the unread badge; never two solid violet buttons in one card or row. Ink on `--brand-soft` is 14.68 light and 12.72 dark; `--brand-text` on it 5.20 and 5.46; `--muted` on it 4.68 and 6.30.
- **Contrast:** every text/background pair meets WCAG 2.2 AA. Computed 2026-12-07: white on `--brand` 5.70; `--brand-text` on white 5.70, on `--brand-soft` 5.20; ink on white 16.1, on `--brand-soft` 14.68; `--muted` on white 5.13, on `--surface` 4.83, on `--brand-soft` 4.68; dark `--brand-text` on `--page` 6.87, on `--bg` 6.23; dark `--muted` on `--page` 7.92, on `--bg` 7.19; dark ink on `--page` 15.99; ink (#212121) on every tint above 12.7; `--brand-mark` on `--bg`, `--page`, `--surface` and `--brand-soft` at least 3:1 in both themes (non-text, WCAG 1.4.11; dark `--brand` itself is 2.98 on `--bg` and 2.61 on the unread row, which is why marks use `--brand-mark`); `--danger` 6.54 on white, dark `--danger` above 7 on dark backgrounds. Check any new pair.
- Removed: from Pit Board `--signal`, `--signal-foreground`, `--plate`, `--plate-foreground`; from Show and Tell the floating-button shadow and geometry tokens (no floating button).
- Never pure black, gradients or glass effects (the one exception is the frosted card of the two sign-in pages, §7.6). Map these tokens onto shadcn's CSS variables (`--primary` = `--brand`, `--background`, etc.). **Replace the default shadcn theme entirely.**

### 7.2 Typography
- **Rubik** (variable weight 300–900) for all UI text in English and Hebrew: one family covers both scripts, so there is no separate Hebrew companion font and no width axis.
- **DM Mono** (400, 500) for prompts, code, repo names, handles, file paths and URLs. It has no Hebrew glyphs; the mono stack falls back to Rubik for Hebrew.
- **Self-host all fonts** (Fontsource packages) so the PWA works offline and makes no third-party requests. Subsets: Latin plus Hebrew only.
- **Scale** (no other sizes, except the display title of the two sign-in pages, §7.6, and the phone tab-bar labels, last row):

  | Role | Size / weight |
  |---|---|
  | Wordmark, page titles, profile name, tile title | 24 / 800, letter-spacing -0.025em |
  | Shelf headings, screen title in a bar | 18 / 600 |
  | Body, captions, comments, inputs (16 px so iOS does not zoom) | 16 / 400, line-height 1.5 |
  | Names in a post header | 16 / 600 |
  | Buttons, tabs, chips, names in rows and card footers | 14 / 600 (inactive 500) |
  | Meta: time, repo meta, likers line, row captions | 14 / 400 |
  | Small: block labels, type chips, top-bar labels, badges | 12 / 500 or 600 |
  | Phone tab-bar labels (seven tabs, MK-spec §6) | 11 / 500 (active 600) |
  | Prompt and code | DM Mono 13 / 400, line-height 1.6 |
- **Copy:** sentence case everywhere. No ALL-CAPS labels. Keep line length under about 75 characters.

### 7.3 Shape, space, icons, motion
- **Radii**, three only: pill (buttons, tabs, chips); 16 px (cards, tiles, dialogs, sheets); 12 px (everything inside a card, and inputs). Avatars are round. No tail corners.
- **Depth:** white cards carry `--card-shadow`; the phone tab bar carries the same shadow upward; the chat bubble and the dock windows (§6.14) carry the card shadow; dialogs, including sheets and drawers, carry the dialog shadow. Nothing else casts a shadow; no stacked or coloured shadows.
- Spacing on a 4 px grid. Every button and link has a hit area of at least 44 × 44 px (smaller pills sit inside it via the shared hit-area utility).
- **Icons:** lucide-react (2 px stroke) only; no text arrows such as "▾". **No emoji, with one owner exception (2026-12-16, §6.7):** the five reaction glyphs (system emoji, no font or image; they live only as `\u{...}` escapes in `shared/rules/reactions.ts`, and `src/architecture.test.ts` fails on any other emoji character in `src/`, `shared/` or the i18n files). Brand logos (GitHub, YouTube, Vimeo) come from simple-icons.
- **Motion:** only in response to the user. The like pop (a fade with reduced motion), the reaction picker opening, Copy → Copied, and dialogs and viewers sliding or fading open (150–220 ms). No ambient animation, no staggered entrances. Respect `prefers-reduced-motion` with fades only. **One exception** (owner decisions 2026-12-10 and 2026-12-11): Pit walks on the app-start loading screen (§7.4) and on the sign-in pages (`/welcome`, `/welcome/create`), and stands still with reduced motion.

### 7.4 Components
Use shadcn/ui components (current CLI default primitives), restyled with §7.1 tokens: Button, Input, Textarea, Dialog, Sheet/Drawer, DropdownMenu, Tabs, ToggleGroup (type switcher, filters), Command/Combobox (model field), Avatar (round), Badge, Skeleton, Switch, Select, Tooltip, ScrollArea and Sonner toasts. Each component is checked in light and dark and in LTR and RTL.

| Component | Rule |
|---|---|
| Avatar | Round. Initials (weight 600) on the person's tint, or the GitHub avatar; the current user uses their own tint like everyone. Below 28 px, no initials. |
| Buttons | **Primary:** `--brand` fill, white text, 44 px pill, one per card, row or view. **Secondary:** `--bg` fill, 1 px `--line-strong`, `--ink` text. **Text button:** `--brand-text`, weight 600. **Destructive:** `--danger` text or outline, never filled. |
| Tabs | Underlined tabs, 42 px tall: active `--brand-text`, weight 600, 3 px `--brand` bar under it; inactive `--muted`, weight 500; a 1 px `--line` under the row. |
| Feed filter | One text button "All posts" with a chevron at the inline-end of the tabs row, opening a menu: All posts, Prompts, Projects. |
| Post | §6.4.3: one card (header, caption, body by type, counts row, action bar) everywhere. |
| Prompt block | §6.4.3 "Prompt block": `--brand-soft`, 1 px `--brand-line`, 12 px radius, 14 px side padding, 44 px header row; no indent or tail. A clamp never shows part of a line. |
| Output block | §6.4.3 "Output block": the same shape on `--surface` without a border, label "Output". |
| Project card and repo attachment | §6.5.3: project card with a tinted preview band, View code (secondary), Open live app (primary); the one-line attachment with Open app or View code. |
| Action bar | §6.4.3: Like, Comment, and Copy prompt or Copy code; 44 px buttons under a 1 px `--line`. |
| Live rows | §6.3: 56 px rows with a tinted square and Play icon in the side column; a one-line row on phones. |
| Market | §6.15: listing cards (type icon, title, tags, 3-line LTR preview, rating, saves, used, Save), category chips, the market panel and the review rows. Stars are lucide `Star`, filled in `--brand-text`; the rating group never mirrors. The Save button and the chips are neutral; the one violet button is the primary action (§6.15). |
| Tab bar (phone) | `--panel`, 64 px, 1 px top `--line` plus the upward card shadow, seven items with labels (11 px): Feed, People, Messages, Market, Post, Alerts, Profile. Active item: `--brand-text`, weight 600, filled icon. Post opens the composer. Alerts carries the unread badge on `--brand`. |
| Desktop shell | §6.1: top bar from 640 px with the seven items; three columns from 1120 px, max 1176 px. |
| Alerts rows | Unread rows on `--unread` (`--brand-soft`) with a `--brand` dot at the inline-end. Grouped likes show two overlapping avatars. A friend request has Accept (primary) and Decline (secondary) in the row. A comment alert quotes the comment in a small `--bg` box with `dir` from the text-direction rule (§9). Section labels "New" and "Earlier". |
| Composer | Type switcher as pills. Caption beside the user's avatar. The prompt field is a block-shaped textarea in the prompt block's look (`--brand-soft` fill, 1 px `--brand-line`, label "Prompt", DM Mono, left to right) with a character count. The output field is the output block's look (`--surface`, no border, label "Output"). The home screen has a composer card (§6.3) that opens it; the Post item also opens it (full screen on phones, a dialog from 640 px). Model and repo are 48 px inputs with 12 px radius. A detected repo shows a small tile with "Live site found" in `--success`. "Draft saved on this device" at the foot. |
| Inputs | 48 px tall, 12 px radius, 1 px `--line-strong`, `--bg` fill, 16 px text. |
| Empty and problem states | Owner decision 2026-12-10; detail and the screen-by-screen table in `docs/design/MASCOT.md` §1 and §3. **The rule:** Pit appears only where a screen would otherwise be empty, where something went wrong, or while the app starts, plus the new-member card (§6.3). Never in the feed, post cards, comments, dialogs, sheets, toasts, menus or forms, and never more than once on a screen. **Owner exception (2026-12-16, §6.14):** Pit also shows, thinking, inside the chat bubble button; that one does not count toward "once on a screen". While pages, lists and cards load inside the app, skeletons show, not Pit; once a list has content, Pit is gone. **Layout:** a centred column: Pit (`wave` for empty lists, `rest` for no alerts, `offline`, `error`, `lost` for not found; 170 px wide on phones, 200 px from 640 px, 120 px inside a card or a profile tab panel), a title (18 / 600), one muted line of explanation (16, max 300 px) and at most one action: the next step is the primary button, Retry (lucide `RotateCw`) is secondary. The shared components in `src/components/DataStates.tsx` take an optional `mascot` prop, so every screen uses the same pieces. |
| New-member card | §6.3; `docs/design/MASCOT.md` §4. A card with Pit (`wave-card`, no badges), the title, one line and a full-width primary **Share a prompt** button (lucide `Terminal`): in the side column from 1120 px (a 140 px `--brand-soft` panel with Pit standing at its bottom edge), otherwise at the top of the feed column with Pit 88 px at the inline-start. |
| Loading screen | `docs/design/MASCOT.md` §5. Only the full-screen loading while the app starts and reads the session; not in any page, and moving between pages shows skeletons, not Pit. For the first 400 ms only the empty `--brand-soft` page shows, so a fast session never flashes anything; after that the Ring P mark and wordmark sit at the top inline-start, and Pit (`walk`, 260 px from 640 px, 200 px below) walks in place above "Loading" (16 / 500, `--muted`) until loading ends, when the app replaces the screen at once. Plain CSS transforms, no JavaScript timers; the container is `role="status"` named "Loading" and Pit is `aria-hidden`. With reduced motion every part stops and Pit stands still. Pit walks to the right in both languages and never mirrors. This is the one exception to §7.3. |

### 7.5 Voice and copy
- Plain verbs and active voice. A button names its action, and the result echoes it: **Post** → "Posted", **Copy prompt** → "Copied".
- Errors say what happened and how to fix it, without apologizing. Empty states invite the next action.
- No "→" in button text. Don't join meta with middle dots. Lay meta out with spacing instead.

### 7.6 Sign-in pages and Pit (owner decision 2026-12-10)

Detail, sizes and mockups: `docs/design/SIGN-IN.md`, `docs/design/sign-in.html`. This applies to `/welcome` and `/welcome/create` only; no token value, the logo or the fonts change.
- **Display title:** 36 / 800, letter-spacing -0.025em, line-height 1.15 (30 under 640 px). It is the one size outside the §7.2 scale and is used on these two pages only.
- **Frosted card:** `--bg` at 72% opacity with a 24 px backdrop blur and a 1 px translucent white border, on a `--brand-soft` page; 16 px radius and `--card-shadow`. It is the one glass effect in the app (§7.1). The contrast of text on it was checked in both themes (`SIGN-IN.md` §3). Decorative shapes sit behind it from 1024 px (`aria-hidden`).
- **Pit, the mascot** (`src/design/Mascot.tsx`, source `docs/design/mascot/pit-themed.svg`): the Ring P mark as a character that waves and holds a prompt card, with optional heart and play badges. Its colours come from the tokens (ink, `--brand-text`, `--brand-line`, `--brand`, `--tint-mint` with `--on-tint`); only the white face and card, the eyes and smile, the cheeks and the card lines are fixed values, kept in `src/design/`. It never mirrors, is decorative (`aria-hidden`) on these pages and shows no badges under 200 px wide. On these pages Pit is the `walk` expression, walking in place (owner decision 2026-12-11; still with reduced motion, no badges).
- **Confetti:** static small rings, pills and dots in the token tints around Pit (about 10 pieces on desktop, 5 on phones), `aria-hidden`, no motion.
- **Pit in the app (owner decision 2026-12-10):** `docs/design/MASCOT.md`, mockups `docs/design/pit-in-app.html`. `Mascot` takes an `expression`: `wave-card` (the sign-in pages and the new-member card), `wave` (empty lists), `rest` (no alerts; "z z" in `--brand-text`), `offline` (a no-wifi badge: `--tint-blush` circle, lucide `WifiOff` in `--on-tint`), `error`, `lost` (page, profile or post not found; "?" in `--brand-text`), `thinking` (the chat bubble, §6.14: eyes up toward a thought cloud, one raised brow, a hand on the chin; the cloud is filled with `--brand-soft`) and `walk` (the loading screen, §7.4, animated). A still expression can be drawn with `crop="head"`, a square crop of the head, hand and cloud (viewBox `112 -28 272 272`) that stays readable at 52 px. The shapes are in `docs/design/mascot/pit-<expression>-themed.svg`; the body, head, antenna, feet and floor shadow are shared and only the face, arms and extra change. Colours stay tokens plus the fixed white face, eyes and cheeks above; the heart and play badges stay `wave-card` only. Pit is never mirrored and always `aria-hidden` in the app: the text beside it carries the message. Where Pit appears and how: §7.4.

---

## 8. Technical architecture

### 8.1 Stack
Versions were checked on 2026-11-28 (database and auth rows on 2026-12-04). **Verify the current major versions at install time**, and prefer each tool's official setup docs over memory.

| Area | Choice | Notes |
|---|---|---|
| Build | Vite 8, `@vitejs/plugin-react` 6 | Scaffold: `npm create vite@latest -- --template react-ts` |
| UI | React 19 | |
| Language | TypeScript 7 | Strict by default. No `baseUrl`. Tools that need the TS compiler API may need the `@typescript/typescript6` alias, so check typed-lint setups. |
| Styling | Tailwind CSS 4 via `@tailwindcss/vite` | No config file. Tokens in CSS (`@theme`). Use logical utilities (`ms-*`, `pe-*`, `start-*`) for RTL. |
| Components | shadcn CLI 4 (`npx shadcn@latest init -t vite`, consider the RTL option) | Uses the `cn` package. Remove `baseUrl` from the tsconfig snippets in its docs. |
| Routing | React Router 8, data mode | Import from `react-router` / `react-router/dom`. **Do not install `react-router-dom`.** |
| Async/server state | TanStack Query 5 | Caches all `/api/*` data, polls for live updates, optimistic likes. Used inside `src/data/` for app data. |
| Database | Neon Postgres (free tier, created at neon.tech); locally `postgres` in Docker, same major version | One shared database in Phase 1 (§13.1) |
| Query layer | Drizzle ORM 0.45 + drizzle-kit 0.31, over `pg` (node-postgres) | Versioned migrations in `drizzle/`. drizzle-kit on TypeScript 7 is proven in the first database task; the fallback is plain SQL migrations. `pg` runs in the long-lived Render process; Neon's pooled URL (PgBouncer, transaction mode) is the app's `DATABASE_URL`. |
| Auth | Better Auth 1.7: email + password, GitHub and Google, `admin()` plugin (including ban), database rate-limit storage | Mounted in our own `api/auth/`, Drizzle adapter, same database |
| Device storage | `localStorage` only (UI prefs, composer drafts) | Only inside `src/data/` |
| Validation | zod 4 | Forms, API inputs and outputs, seed data |
| i18n | i18next + react-i18next (verify versions) | ICU plurals (Hebrew has one/two/other forms) |
| Markdown | react-markdown 10 + remark-gfm + rehype-sanitize | Sanitize after any raw-HTML plugin |
| Realtime | `ws` 8 (exact-pinned, no `bufferutil` or `utf-8-validate`) | The WebSocket server for `/api/ws` (§8.5): only `server/realtime.ts` imports it; the browser uses its built-in `WebSocket` in `src/data/realtime.ts` only |
| Code highlighting | Shiki 4, fine-grained (`shiki/core`, JS regex engine), lazy-loaded | Code viewer only |
| Icons | lucide-react 1, simple-icons 16 | |
| PWA | vite-plugin-pwa 2 (Workbox 7) + `@vite-pwa/assets-generator` | |
| Server routes | Web-standard `Request → Response` handlers in `api/`, served in production by one small Node server (`server/`, `node:http`, no framework) on Render | `export function GET(request: Request)`, plus `POST`/`PUT`/`PATCH`/`DELETE` on data and auth routes |
| Local tooling | Docker Desktop with `docker compose` (database only) | Node, Vite and Playwright run on the host |
| Link previews | open-graph-scraper 6 (has SSRF guards) + our own limits (§8.5) | |
| Tests | Vitest 5 + Testing Library + jsdom; Playwright 1.6x; MSW 3 for `/api/*` mocks; a local test database for route and repository tests | |
| Lint/format | oxlint (ships with the Vite template) + Prettier, or the template's defaults | |

### 8.2 Folder structure (as built; the builder may adjust)
```
server/                   production Node server for Render (§8.8): static files, routing to the two api/ entries, security headers, the `/api/ws` upgrade (realtime.ts)
api/                      handlers (Request → Response); api/auth/index.ts and api/data/index.ts are the only entries
  auth/index.ts           Better Auth handler (§6.2)
  data/index.ts           one function for all data routes, with a small router (§8.5)
  _proxy/                 the GitHub (repo, tree, file, readme), link-preview and embed-check route modules, mounted by the data router
  _lib/                   http helpers, env, github client, cache, safe-fetch (SSRF), live-url resolver, frame-policy parser, blob stores, the in-memory limiter
  _db/                    database client, Drizzle schema, migrate, seed and unseed
  _auth/                  auth config, session helpers, invite-code and admin checks
  _data/                  server repositories (domain rules) and data route handlers
  _realtime/              the in-memory hub, the publisher and its Outbox, the database loaders behind the hub's caches (§8.5)
shared/                   zod schemas, domain types and pure domain rules (rules/) used by api/ and src/; realtime/ holds the live event schemas
drizzle/                  versioned SQL migrations
render.yaml               Render Blueprint (one free web service, variables `sync: false`)
docker-compose.yml        local Postgres only
src/
  app/                    router, providers, layouts (phone / tablet / desktop)
  features/               feed, post-card, composer, engagement (comments, likers), people, profile,
                          alerts, settings, auth-ui, github (card, code viewer, live viewer), link-preview,
                          messages (chat), chat-dock (the floating windows), market (listings, reviews, the market page),
                          code (language list, post highlighting), media, pwa
  data/                   repository interfaces, HTTP implementation, hooks, drafts and UI prefs
  design/                 tokens.css, fonts, theme switching
  i18n/                   en.json, he.json, setup
  components/ui/          shadcn components (restyled)
  lib/                    url parsers (GitHub, YouTube, Vimeo), formatting
tests/e2e/                Playwright specs
scripts/                  cross-platform Node scripts (hooks, checks, database)
```

### 8.3 The data layer (the screens' contract)
- `src/data/` exports **async repository interfaces**, and the UI uses only these:
  - `SessionRepo`: backed by the auth session: current user, sign in, create account, sign out, change password, finish onboarding; the sign-in providers that are on, starting a GitHub or Google sign-in or connection, and the connected providers
  - `UsersRepo`
  - `PostsRepo`: feed pagination with cursor, by author, CRUD
  - `CommentsRepo`
  - `LikesRepo`: `toggle` (a tap: no reaction becomes `like`, any reaction is taken away), `react(…, reaction)` (sets or replaces), `hasLiked`, `myReaction` (the viewer's reaction or none) and `likers(postId)` (people with their reactions, and the count of each). One channel for each post keeps a tap, a choice and the answer in order (one request at a time, the last wish wins, a failure returns to the last confirmed reaction); a choice that changes nothing sends nothing. The echo of your own `post.counts` is ignored only while this tab has a change in hand, so your other tabs and devices update.
  - `FriendsRepo`: requests, friendships
  - `NotificationsRepo`
  - `DraftsRepo` (device-local; a draft also holds the composer's listing fields). Its `restore` also reports drafted images the server has swept (`expired`)
  - `PrefsRepo` (UI prefs device-local, alert prefs on the server)
  - `AdminRepo`: account list, password reset, block and unblock (admin only)
  - `DemoRepo`: **local development only** (§6.11)
  - `DeviceRepo`: storage estimate
  - `MediaRepo` (images, §6.4.5): `process(file, kind, crop?)` (the device pipeline, in a Web Worker where `OffscreenCanvas` exists, else on the main thread), `upload(image, kind, onProgress, signal?)` (requests the ticket, sends the file to the bucket with `XMLHttpRequest` for progress, then calls `complete`), `remove(mediaId)` (discards the person's own unattached upload), `urlFor(mediaId, variant?: 'thumb')` (a URL, no request: the browser follows the redirect) and `usage()` / `cohort()` (the person's and, for admins, the shared totals). `XMLHttpRequest` is allowed only under `src/data/` (`src/architecture.test.ts`).
  - `ChatRepo` (§6.14): `list`, `unreadCount`, `get`, `directWith`, `messages(id, { before?, after? })`, `send(target, input)` (target is `{ conversationId }` or `{ userId }` for a first direct send), `edit`, `remove`, `markRead`, `createGroup`, `rename`, `addMember`, `removeMember`, `mute`, `typing`, and the send queue (`pendingSends`, `onPendingChange`, `retry`, `discard`). The queue lives in memory in the data layer: it waits while offline or the socket is down, retries on reconnect and `online` with the same `clientId`, and marks a send `failed` after 2 minutes (a session switch drops the old person's sends without a request)
  - `PresenceRepo`: `online()` (friends online), `getPrivacy()` and `setPrivacy(showOnline)`
  - `DraftsRepo` also keeps chat drafts per thread (`getChat`, `saveChat`, `clearChat`, `restoreChat`)
  - A **realtime client** (`src/data/realtime.ts`, the only file in `src/` that uses the browser `WebSocket`): one socket per tab; it applies server events to the TanStack Query cache (`setQueryData` for messages, counts and badges, `invalidateQueries` for hints) and exposes `useConnectionState()` (`connecting`, `open`, `reconnecting`, `closed`) and `useLive()`. Components never touch the socket; typing goes through `ChatRepo.typing`.
  - `MarketRepo` (§6.15): `search(query, cursor?)`, `listing(postId)`, `putListing(postId, input)`, `unlist(postId)`, `setSaved(postId, on)`, `rate(postId, input)`, `unrate(postId)`, `ratings(postId, cursor?)`, `removeRating(postId, userId)` (admin), `recordUse(postId, via)`, `tags(prefix)` and `popular()`. Saves and ratings are optimistic (the repository rolls back to the last confirmed state); `recordUse` is fire-and-forget and never shows an error. The market repository and its hooks (`src/data/market-hooks.ts`) load with the first market screen, not with the feed (§10.2): only lazy chunks and the side column import them.
- All methods return Promises, plus hooks for reading data. The Phase 1 implementation calls our `api/data/*` and `api/auth/*` routes over HTTP; TanStack Query caches the results, polls every 30 s while the tab is visible **and the live link is down** (while it is open, the polling of notifications, the unread counts, incoming requests, the feed head and the chat queries stops), and updates likes optimistically. A single provider chooses the implementation, so a later backend change touches **only** `src/data/` and the provider.
- **Domain rules run on the server, never only in the browser:**
  - notification creation and grouping (§6.10)
  - friend-request state machine (§6.8)
  - like/comment counters
  - cascade deletes (§6.4.4)
  - permission checks (author or admin)
  - image quotas, caps and the checks of an uploaded file (§8.5), and mention validation and alerts (§6.4.6, §6.10)
  - the market (§6.15): who may list what, no self-save, self-rating or self-use, one rating per person, the distinct-member used count, the save, rating and use counters, the alert rules, and the rate limits of listings, ratings and uses
  - chat: who may message whom, group size and ownership, the 15-minute edit window, visibility by membership period, unread counts, the 60-a-minute send rate, and which people receive each live event (§6.14, §8.5)

  The pure rule functions live in `shared/rules/` with unit tests (including `media.ts`: limits, magic-byte sniffing and header dimensions, grid layout, S3 keys; `mentions.ts`: tokens, trigger detection, edit diffs, the 10-mention cap; `chat.ts`: `CHAT_LIMITS`, `directKey`, `visibleIn`, `canSendDirect`, `canEdit`, `canAddMember`, `nextOwner`, unread and preview rules; and `realtime.ts`: `REALTIME`, `WS_CLOSE`, the backoff schedule and the audience of each event; and `market.ts`: `MARKET`, `RATE_MARKET`, which posts can be listed, tag and search-text normalising, `escapeLike`, the Bayesian score, the rating display and the card preview); the server repositories apply them inside database transactions. The browser may use the same functions to decide what to show, but the server decides what happens.
- The server takes the acting user only from the session cookie, never from the request body or URL.
- The UI never calls `fetch` for app data or touches storage outside `src/data/`, and a test enforces this.

### 8.4 Data model (TypeScript sketch; zod schemas mirror it)
```ts
type ID = string                       // ULID
type Lang = 'en' | 'he'

interface User {                       // public profile: never includes the email
  id: ID; handle: string; displayName: string; role: 'member' | 'admin'
  bio?: string; githubUsername?: string; website?: string   // avatar: avatarMediaId, else githubUsername (§6.9)
  avatarMediaId?: ID
  locale: Lang; createdAt: string
}
interface RepoRef {                    // url is always https://github.com/<owner>/<name>
  owner: string; name: string; url: string
  liveUrl?: string; liveUrlSource?: 'pages' | 'homepage' | 'author'
  snapshot?: { description?: string; language?: string; stars: number; pushedAt: string; defaultBranch: string; fetchedAt: string }
}
interface LinkPreview { url: string; title?: string; description?: string; image?: string; siteName?: string; favicon?: string; fetchedAt: string }

interface Media {                      // one stored image; the bytes are in the blob store, never in Postgres
  id: ID; ownerId: ID; kind: 'post' | 'avatar' | 'message'
  mime: 'image/webp' | 'image/gif'; width: number; height: number; bytes: number
  status: 'pending' | 'ready'; thumb: 'unknown' | 'ready' | 'none'
  createdAt: string; attachedAt?: string        // missing = unattached (swept after 24 h)
}
interface PostImage { mediaId: ID; alt?: string }   // ordered, 1 to 4, alt up to 500

type PostBody =
  | { type: 'text' }
  | { type: 'image'; images: PostImage[] }
  | { type: 'video'; video: { source: 'youtube' | 'vimeo'; id: string; url: string } }
  | { type: 'link'; url: string; preview?: LinkPreview; repo?: RepoRef; images?: PostImage[] }
  | { type: 'prompt'; prompt: string; model?: string; output?: string; repo?: RepoRef; images?: PostImage[] }
  | { type: 'code'; code: string; language?: string; sourceUrl?: string; images?: PostImage[] }   // code ≤ 20,000, language ≤ 30, sourceUrl on github.com or gist.github.com

type Post = PostBody & {
  id: ID; authorId: ID; caption?: string
  createdAt: string; editedAt?: string
  likeCount: number; commentCount: number    // maintained by the server
  topReactions?: Reaction[]                  // up to 3, most people first; absent when there are only likes (§6.7)
  listing?: ListingSummary                   // present while the post is listed, and for its author when it is not (§6.15)
}
type ListingCategory = 'prompts' | 'prompt_packs' | 'agent_skills' | 'claude_md' | 'code_snippets' | 'ui_components' | 'templates' | 'scripts_tools'
interface ListingSummary { title: string; category: ListingCategory; tags: string[]; listed: boolean }   // what a post card shows
interface Listing {                    // 1:1 with a post (§6.15); the post's author owns it
  postId: ID; title: string; category: ListingCategory; tags: string[]; notes?: string       // 80 / 0 to 5 of 24 / 2,000
  isTemplate?: boolean                 // from the GitHub API, refreshed on every listing write and post edit
  listedAt: string; unlistedAt?: string; updatedAt: string   // listedAt is the first listing time, kept on relisting
  saveCount: number; usedCount: number; ratingCount: number; ratingSum: number   // maintained by the server
}
interface ListingSave   { postId: ID; userId: ID; createdAt: string }                          // unique (postId, userId)
interface ListingUse    { postId: ID; userId: ID; firstAt: string; via: 'copy' | 'github' | 'template' }   // unique pair
interface ListingRating { postId: ID; userId: ID; stars: 1 | 2 | 3 | 4 | 5; review?: string; createdAt: string; editedAt?: string }   // unique pair; review ≤ 1,000
interface Comment { id: ID; postId: ID; authorId: ID; body: string; createdAt: string; editedAt?: string }   // body ≤ 2,000
type Reaction = 'like' | 'laugh' | 'wow' | 'fire' | 'celebrate' | 'insight'
interface Like { postId: ID; userId: ID; reaction: Reaction; createdAt: string }                                               // unique per (postId, userId)
interface FriendRequest { id: ID; fromId: ID; toId: ID; status: 'pending' | 'accepted' | 'declined' | 'cancelled'; createdAt: string; respondedAt?: string }
interface Friendship { userA: ID; userB: ID; since: string }                                               // userA < userB
interface Notification {
  id: ID; recipientId: ID
  type: 'like' | 'comment' | 'friend_request' | 'friend_accept' | 'friend_post' | 'mention' | 'listing_saved' | 'listing_reviewed'
  actorIds: ID[]; postId?: ID; commentId?: ID; requestId?: ID    // commentId: a mention in a comment
  conversationId?: ID; messageId?: ID                            // a mention in a chat message
  createdAt: string; updatedAt: string; readAt?: string
}
interface Conversation { id: ID; kind: 'direct' | 'group'; name?: string; directKey?: string; createdBy?: ID; createdAt: string; lastMessageAt?: string }   // directKey `${minId}:${maxId}`
interface ConversationMember { id: ID; conversationId: ID; userId: ID; role: 'owner' | 'member'; joinedAt: string; leftAt?: string; lastReadMessageId?: ID; muted: boolean }   // one row per membership period
interface Message {                    // ids are ULIDs: the paging cursor
  id: ID; conversationId: ID; authorId?: ID; clientId: string   // authorId missing for system lines; (authorId, clientId) is unique: a retry is idempotent
  body?: string; code?: { text: string; label?: string }; images?: PostImage[]; sharedPostId?: ID   // 4,000 / 20,000 / 30 / 1 to 4
  system?: { kind: 'created' | 'added' | 'removed' | 'left' | 'renamed'; actorId: ID; targetIds?: ID[]; name?: string }
  createdAt: string; editedAt?: string; deletedAt?: string
}
interface AlertPrefs { userId: ID; like: boolean; comment: boolean; friend_request: boolean; friend_accept: boolean; friend_post: boolean; mention: boolean; listing_saved: boolean; listing_reviewed: boolean }
```

**Database tables** follow these types, plus:
- the auth library's own tables (users, sessions, accounts with hashed passwords, rate limits) and a 1:1 profile table for the `User` fields above;
- an `is_seed` flag on every table that holds seed content (people, posts, comments, likes, friendships, requests, notifications), so the seed can be removed later (`npm run db:unseed`) without touching real data;
- indexes for the feed (`created_at`, author, type) and notifications (recipient, `updated_at`);
- **image tables** (`docs/DB-ARCHITECTURE.md` §4.7): `media` (the `Media` fields plus `thumb_checked_at`, `sha256`, `is_seed`; index on `(owner_id, attached_at)` for the quota and the cleanup); `post_images (post_id, media_id, position, alt)` with `ON DELETE CASCADE` from posts and from media and a unique `media_id`; `media_uploads`, an append-only log of accepted upload tickets with no foreign key, so the monthly cap survives discarded uploads; `mentions (source_type, source_id, user_id)`, so edits can work out what was added or removed and the cascade can find alerts; and `media_blobs (key, body bytea, content_type, state, created_at)`, which holds the files only under `BLOB_STORE=db` (§8.5) and is empty otherwise;
- **chat tables** (`docs/DB-ARCHITECTURE.md` §4.6): `conversations`, `conversation_members` (one row per membership period, a partial unique index on the open one), `messages` (soft delete; the unique `(author_id, client_id)`), `message_images`, plus `profiles.show_online` (default on) and `notifications.conversation_id` / `message_id`; `media.kind` and `mentions.source_type` gain `message`. Chat times are stamped from one JS `Date` per write, never SQL `now()`;
- **market tables** (`docs/DB-ARCHITECTURE.md` §4.9, migration `0007_code_market`, which first runs `CREATE EXTENSION IF NOT EXISTS pg_trgm`): `listings` (the `Listing` fields plus `title_key` and `search_text`, plain columns the server writes in the same transaction as the listing, both lower case without niqqud, and a generated `bayes_score`; trigram GIN indexes on `title_key` and `search_text`, a GIN index on `tags`, and one index per sort), `listing_saves`, `listing_uses`, `listing_ratings` (each with the post and person as the primary key, cascading from both) and `market_actions`, an append-only log (`user_id`, `kind` listing or rating, `created_at`, no `is_seed`: rows go with their person) that the listing and rating rate limits count; `alert_prefs.listing_saved` and `listing_reviewed`; the checks on `posts.type` and `notifications.type` gain `code` and the two market types. Search text is made by `marketSearchText` (title, tags, notes, caption, prompt or code; mention tokens removed);
- transactions for multi-row changes (like + counter + notification; delete cascades).

**Seed data** (deterministic, in `api/_db/seed/`; inserted by an idempotent `npm run db:seed`, all rows marked `is_seed`):
- About 16 people with a mix of English and Hebrew names, including one regular student used for local demos. Seeded people have no passwords, never sign in, and use initials avatars, except three with photos. There is no seeded admin.
- About 40 posts covering every type (text, video links, links, prompts, code), in both languages, some mixed (a Hebrew caption over an English prompt), plus six image posts (two Prompt posts and two Link posts with a screenshot, one photo post with three pictures, one animated GIF). A few captions and comments mention other seeded people and the demo student.
- **Seed chats:** three 1-to-1 chats (Dana–Maya, Dana–Yael, Maya–Omar) and a group of five ("Cohort study group", Dana the owner) among seeded people and the demo student (Dana), with unread messages for the demo student, one code block, one shared post and one mention of the demo student; rows are `is_seed` and `db:unseed` removes them. A real chat between two seeded people makes the seed skip that seed chat.
- **Seed market:** four posts (three Code posts and a link to a GitHub template repository) and eleven listed posts in all, with saves, ratings, reviews and uses among seed people only (nobody acts on their own listing), one listing with 2 ratings and one with 5 or more, and two read market alerts for the demo student; rows are `is_seed`, and `db:unseed` deletes them and recounts the four counters of any real listing a seed person touched.
- Likes, comments and friendships among seeded people, and for the local demo student two pending incoming requests, one outgoing request and a few unread alerts.
- The **welcome package** (§6.2): which seeded people befriend a new account and which one sends it a request.

**Seed repos:**
- Use real, stable public GitHub repos chosen to exercise every path:
  - live site via Pages (at least 2)
  - live site via `homepage` (1)
  - no live site (1)
  - a site that refuses framing (1)
- Record each repo's expected behavior in the seed comments. Mirror their API responses as MSW fixtures, so tests and offline dev don't need the network.

**Seed media:** a few small flat-colour WebP and GIF images made for the repo (no third-party photos, no real faces) in `api/_db/seed/media/`, with their thumbnails. `npm run db:seed` writes them to the S3 bucket (the `-dev` bucket locally, the production bucket with `--remote`; `db:seed` and `db:unseed` refuse `BLOB_STORE=db`) and inserts `media` rows with `is_seed`, `ready`, `thumb = 'ready'` and attached; seed images count toward no quota, and `npm run db:unseed` deletes the rows and, when the S3 settings are in the environment, their files (otherwise `npm run media:orphans -- --delete` removes them later). Without S3 settings the seed skips the image posts and avatars and says so; a later run with them adds them. Video posts use YouTube/Vimeo links.

### 8.5 Server routes (`api/`)
- Responses are JSON: `{ data }` or `{ error: { code, message } }`. Inputs and outputs are zod-validated with schemas from `shared/`. Error codes include `rate_limited`, `not_found`, `upstream_error`, `blocked_url`, `invalid_input`, `unauthenticated`, `forbidden`, `conflict`, `bad_origin`, `payload_too_large` and `server_error`. The reasons for chat are `not_friends`, `not_member`, `blocked`, `edit_window`, `group_full` and `already_member`; for the market `own_listing` (`forbidden`: saving or rating your own listing), `not_listable` and `template_only` (`invalid_input`), `listed` and `post_changed` (`conflict`) and `listing_rate` (`rate_limited`). The data layer adds a finer `reason` where the UI shows its own message: for images `quota_exceeded`, `uploads_paused` (a cap is reached, or no blob store is configured), `media_invalid` (the file failed its checks) and, in the browser only, `upload_failed`. Error messages never include stack traces, SQL or secrets.
- **Every route requires a signed-in session** except the auth routes themselves. Without one they return 401 `unauthenticated`. This keeps strangers from spending `GITHUB_TOKEN` or using the server to fetch arbitrary URLs. Because of that, the cache times in the table below apply as `Cache-Control: private, max-age` plus the in-memory LRU, never as shared CDN caching, so the CDN can't hand a gated response to someone without a session.
- **Proxy routes** (the table below) are GET with zod-validated query params.
- **Data routes** (`/api/data/*`, one function with a small router) serve the §8.3 repositories. Reads use GET; changes use POST, PUT, PATCH or DELETE. Every changing request must also carry an `Origin` header equal to the app's own origin, or it gets 403 `bad_origin`. Data responses are `Cache-Control: no-store`. Liking is idempotent (`PUT posts/:id/like` to like or react, `DELETE` to unlike), so two devices liking at once still give one like. `PUT` takes an optional strict JSON body `{ reaction }` (at most 1,000 bytes; none or `{}` means `like`, and it replaces any other reaction, so a client that sends no body keeps working; the same reaction again is a no-op), and answers with the counts and `topReactions`; a replacement keeps `created_at`, sends no alert and publishes `post.counts`. `GET posts/:id/likers` answers `{ items, counts }`: the newest 500 people with their reactions, and the count of each reaction over all rows. The feed, a user's posts and a post carry `topReactions` and the viewer's own non-`like` reaction (`reactionOf`).
- **Auth routes** (`/api/auth/*`) are the auth library's handler, behind an allow-list: sign up (with the invite-code check), sign in, sign out, session, change password, GitHub and Google sign-in with their two callbacks, connect a provider and list the connected ones; plus our own list of the providers that are on. Sign-in and sign-up are rate-limited.
- **Dev routes** (`/api/data/dev/*`, the demo tools of §6.11) answer 404 unless the server runs locally against a local database.

**Image routes** (`/api/data/media/*`; session required unless noted; the app server never carries or decodes the bytes, it reads 64 header bytes):
1. `POST /media/uploads` with `{ kind: 'post'|'avatar'|'message', mime: 'image/webp'|'image/gif', bytes, width, height }`. The server checks the declared limits (§4), the person's 40 MB quota, the shared caps and the rate (30 tickets per person in 10 minutes), counted under one advisory lock (`pg_advisory_xact_lock`, pooler-safe) so concurrent requests cannot both pass the last slot; an upload ticket counts even if the upload is later discarded. It inserts a `media` row (`status = 'pending'`) and a `media_uploads` row, and answers `{ mediaId, upload: { url, fields } }`: a **presigned POST** for the staging key `uploads/<mediaId>` (never `media/`), valid for 10 minutes, whose policy fixes `content-length-range` [1, the limit], `Content-Type`, the `Cache-Control` below and the tag `state=unattached`. Rows left unattached for more than 24 hours are swept when their owner next asks for an upload ticket, and by `npm run media:orphans`.
2. The browser sends the file in a multipart POST (XHR, for progress) straight to the bucket; the bucket's CORS allows `POST` from the app's origins only.
3. `POST /media/:id/complete` locks the media row (`SELECT … FOR UPDATE`, 3 s `lock_timeout`; a timeout is a retryable `conflict`), reads `HeadObject` of `uploads/<id>` (size and type must match the row; it keeps the ETag) and the first 64 bytes, checks the **magic bytes** (WebP or GIF only; never the declared type or the file name) and reads the real dimensions from the header. On a match it copies the object to `media/<id>` with the ETag as a precondition (`copyIfMatch`, S3 `CopySourceIfMatch`, so an object changed after the check is refused), deletes `uploads/<id>`, then marks the row `ready` with the real size. A retry after a half-finished call checks `media/<id>` the same way. On any mismatch (a PNG renamed `.webp`, SVG, HTML, a wrong avatar size, a GIF header on other bytes, header dimensions that differ from the declared ones, a file larger than declared) it deletes the objects and the row and answers `invalid_input` (`media_invalid`); a file that has not arrived yet answers `media_invalid` too but keeps the row, and the browser retries. Only `ready` media can be attached; `uploads/<id>` is never served. The presigned POST can be reused until it expires, which is why nothing under `uploads/` is trusted and only the checked copy is served.
4. `GET /media/:id` and `GET /media/:id?v=thumb` answer `302` to a **signed GET URL** with `Cache-Control: private, max-age=3600`. Access: attached post media for every member, avatars for every member, message images only to a member whose membership period covers the message (the owner may read ready media before it is attached), and `not_found` for a pending row and for everything else. **Signed URLs are stable for a week** (free-tier rule, so the browser cache works): the signing date is 00:00 UTC on Monday of the current week and the URL expires at the end of that week (604,800 s, the SigV4 maximum), so the same image has the same URL all week; the signing date is **never in the future**, and in the last hour of the week the date is the start of the current hour instead, so a URL never has less than an hour left. Signing is pure computation. `?v=thumb` redirects to `thumbs/<id>.webp` when `thumb = 'ready'`; while it is `'unknown'` the server looks for the thumbnail at most once a minute per id, from 10 s after the upload is confirmed, and settles `ready` or, 5 minutes after the upload is confirmed, `none`, and until then (and for `none`) redirects to the original. The feed grid uses the thumbnail, the viewer the original. A reader's browser also looks for a GIF's still thumbnail with a `HEAD` request on `?v=thumb` (§6.4.5, reduced motion).
5. `DELETE /media/:id` by the owner while the media is unattached (discard); attached media answers `conflict` ("remove it from its post first"); the browser treats `not_found` as already removed.
6. `GET /media/usage` (the person's stored bytes and quota) and `GET /media/cohort` (admins only: stored bytes against the cap, this month's uploads against 400); seed rows count in neither.
- **Attaching.** Post create and edit take `images` (`ready` media owned by the author, unattached or already on that post); profile update takes `avatarMediaId` (owned, `kind = 'avatar'`, `ready`) or `null`. The server sets `attached_at` under per-person row locks (in a fixed order, §6 of `docs/DB-ARCHITECTURE.md`), then tags the original and the thumbnail `state=attached` (originals first) as the last statement before the commit, so a failure can leave an orphan object but never loses a posted image. A removed or replaced image, a deleted post and an admin's delete remove their `media` rows in the same transaction and their files after the commit; a failed file delete is logged by name and left for `npm run media:orphans`.
- **Stored objects.** Keys: `uploads/<id>` (staging), `media/<id>` (the checked WebP or GIF, written only by the server's copy) and `thumbs/<id>.webp`. Only `image/webp` and `image/gif` are ever stored, with `Cache-Control: private, max-age=31536000, immutable` (a media id never changes content). A bucket lifecycle rule expires objects tagged `state=unattached` and everything under `uploads/` after 1 day, so the app runs no S3 sweep.
- **`BlobStore`** (`api/_lib/blob-store.ts`, server-only) is the only way routes reach file bytes: `presignUpload`, `signedGetUrl`, `head` (size, type, ETag), `copyIfMatch`, `readHead`, `setStateTag` (originals before thumbnails), `delete`, `list` (`media/`, `thumbs/`, `uploads/`), `read` and `put` (seed and export). `S3BlobStore` (`api/_lib/s3.ts`, the AWS SDK) is the default; `DbBlobStore` (`api/_lib/db-blob-store.ts`) keeps the bytes in `media_blobs` and is chosen with `BLOB_STORE=db`: the upload URL is then `POST /api/data/media/blob/uploads/<id>?mime&max&exp&sig` and a read URL is `GET /api/data/media/blob/<media|thumbs>/<name>?exp&sig`, both authorized by an HMAC (key derived from `BETTER_AUTH_SECRET`) in place of an S3 signature (no session needed; the upload URL lasts 10 minutes and the read URL follows the week rule above; the upload body is read only after the signature passes and is capped at the signed size plus 64 KB, at most `MEDIA_UPLOAD_BODY_LIMIT`). With any other store those two routes answer 404. The database store has its own pool of 3 connections, makes no thumbnails (so `thumb` ends `none`) and caps the cohort at 350 MB. An in-memory `MemoryBlobStore` (`api/_test/`) stands in for both in route tests and passes the same contract suite.
- **Thumbnails** are made by one S3-triggered Lambda per environment (`lambda/thumbnails/`, Node.js 26 on `arm64`, 512 MB, 15 s, trigger `s3:ObjectCreated:*` on prefix `media/`, which includes the copy): a 480 px wide WebP (never upscaled, the first frame of a GIF, quality about 0.8) written to `thumbs/<id>.webp` with the same `Cache-Control` and `state` tag. It is the only place that decodes images and has its own `package.json` and lockfile (`sharp`). Production has `promptpit-thumbnails`, `npm run aws:setup -- --dev` makes `promptpit-thumbnails-dev` for the `-dev` bucket; the `-test` bucket has none. The Lambda role may only read `media/*` and write `thumbs/*` of its own bucket (`infra/s3/`).
- **Why stored XSS stays out:** the bucket serves only `image/webp` or `image/gif` (fixed by the POST policy and checked after the upload) from the AWS origin, not ours, so a hostile file cannot reach the app's cookies or DOM. Under `BLOB_STORE=db` the read route sends the stored type with `X-Content-Type-Options: nosniff`.
- **Buckets and keys.** One private bucket per environment, Block Public Access on, SSE-S3, versioning off: `promptpit-<suffix>` (production), `-dev` (local `npm run dev` and e2e) and `-test` (Vitest, expires everything after a day). Two IAM users, `promptpit-app` (production bucket only; keys only in Render and `.env.production.local`) and `promptpit-dev` (dev and test buckets; keys in `.env.local`), so local work cannot touch production images. Guards (messages name the variable, never the value): under Vitest only a `-test` bucket is accepted, a server that is not deployed (`npm run dev`, e2e) accepts only a `-dev` or `-test` bucket, and a deployed server refuses both. A server with none of the four S3 variables runs with uploads paused (`uploads_paused`); a partial set is a `ConfigError`. `npm run aws:setup` (owner, a dry run unless `--apply`; `--verify` checks the result) creates all of it, the Lambda and a zero-spend budget, on the Free plan only. Only `*.s3.test.ts` call AWS (`npm run test:s3`, part of `verify`, not of `check`).

**Chat routes** (`/api/data/*`, session required; membership is checked on every one, and a conversation or message the caller cannot see is `not_found`, not `forbidden`, so nobody learns that it exists):

| Route | Notes |
|---|---|
| `GET conversations?cursor` | The list, 20 at a time: `{ items, nextCursor? }` with preview, unread count, `muted`, `online`, `readOnly?` (`not_friends`, `blocked` or `left`) |
| `GET conversations/unread` | `{ count }`: conversations with unread messages, muted not counted |
| `GET conversations/direct?userId=` | The existing 1-to-1 or `null`; it never creates one |
| `GET conversations/:id` | The conversation with its members (`role`, `active`, `blocked`), `myRole` and `readOnly?` |
| `POST conversations/direct/messages` | `{ userId, clientId, … }`: the first send; creates the conversation and the message in one transaction (one conversation even when two sends race); friends only (`forbidden`/`not_friends`, or `blocked`) |
| `POST conversations` | `{ name, memberIds }`: a group; every id must be the caller's friend; ≥ 2, ≤ 19 others |
| `PATCH conversations/:id` | `{ name }` (owner only) |
| `POST conversations/:id/members` · `DELETE conversations/:id/members/:userId` | Add one of your friends (`not_friends`, `group_full`, `already_member`, `blocked`); the owner removes, or you remove yourself (leave) |
| `PUT` / `DELETE conversations/:id/mute` | Mute and unmute |
| `GET conversations/:id/messages?before=&after=` | Pages of 30 (`{ items, hasMore }`, `before` and `after` not together); only messages inside the caller's membership periods |
| `POST conversations/:id/messages` | `{ clientId (ULID), body?, code?, images?, sharedPostId? }`, at least one of them; answers 200 with the stored message for a new or a retried `clientId`. At most 60 a minute per person (`rate_limited`; a retry of an existing `clientId` is not counted) |
| `PATCH messages/:id` · `DELETE messages/:id` | Edit text or code (author, 15 minutes, `edit_window`) and delete (author only; the admin has no special right) |
| `PUT conversations/:id/read` | `{ messageId }` moves the read cursor forward only (204) |
| `GET presence` | `{ online }`: friends online (the polling fallback) |
| `GET` / `PUT prefs/privacy` | `{ showOnline }` |

**Market routes** (`/api/data/*`, session required; the writes are Origin-checked like every data write; an unlisted listing is `not_found` to everyone but its author):

| Route | Notes |
|---|---|
| `GET market?q&category&tag&sort&tab&cursor` | `{ items, nextCursor }`: 10 listing cards (post type, listing, author, `preview`, `repo`, the viewer's saved and rating state). `tab` is `all`, `saved` (listed ones the caller saved) or `mine` (the caller's, unlisted included); `sort` is optional (`newest`, `saved`, `used`, `rated`): with `q` the order is relevance, else newest. `q` is trimmed (blank = none), at most 100 characters, no control characters; `tag` is normalised; an empty `category`, `tag` or `q` is absent. The cursor is an opaque offset |
| `GET market/tags?prefix` | Up to 8 `{ tag, count }`, listed listings only, count then name |
| `GET market/popular` | Up to 3 cards (§6.15); `[]` when nothing is listed |
| `PUT` / `DELETE posts/:id/listing` | `ListingInput` (author only; the post type, template check and rate limit are applied in §6.15) → `ListingWire`; unlisting is idempotent, 204. `POST posts` and `PATCH posts/:id` also take `listing` / the Code fields |
| `GET listings/:id` | The `Listing` with `listed`, the caller's `viewerSaved` and `viewerRating` |
| `PUT` / `DELETE listings/:id/save` | Idempotent, `{ saved, saveCount }`; the author is `forbidden` (`own_listing`) |
| `PUT` / `DELETE listings/:id/rating` | `{ stars, review? }` (upsert, sets `edited_at`) and removal → `{ ratingCount, ratingSum }`; not the author |
| `GET listings/:id/ratings?cursor` | Reviews, newest first, 20 a page, with an offset cursor |
| `DELETE listings/:id/ratings/:userId` | Admin only: removes that person's whole rating (works while unlisted); a member gets `forbidden` |
| `POST listings/:id/use { via }` | `copy`, `github` or `template`; 204 every time (the first use of a person counts once; the author, an unlisted listing and a repeat record nothing); a 61st in a minute is 429 |

A save or a rating locks the post (`lockPost`) and recounts `save_count`, `rating_count` and `rating_sum` from the rows, so they always equal them; a use takes `FOR KEY SHARE` on the listing and post rows and raises `used_count` by 1 only when its insert of the (listing, person) row succeeded. A rolled-back change publishes nothing.

Message images are read through `GET /media/:id` only by someone whose membership period covers the message (§8.5 image routes, rule 4), and are deleted with the message or the conversation. A mention in a message alerts only members of that period (§6.10).

**Live link** (`GET /api/ws`, upgraded to a WebSocket; `server/realtime.ts` is the only file that imports `ws`). One Node process holds an in-memory hub (`api/_realtime/hub.ts`, a `globalThis` singleton), so there is no message bus and no `LISTEN/NOTIFY`; the app needs one instance. **Writes stay HTTP** (with their zod checks, Origin check, rate limits and transactions); the socket pushes events, and a repository publishes only **after the transaction commits** (an `Outbox` flushed right after the commit; a failed publish is logged and never fails the request).
- **Upgrade:** the path is exactly `/api/ws`. In this order: `Origin` equals the app's origin (else 403), a session cookie (else 401), a valid, unblocked session (401 / 403). One person may have at most 10 sockets (the 11th closes with 1008). The upgrade does not refresh the session.
- **Frames:** JSON text only (binary closes with 1003), at most 1,024 bytes (1009), no compression. Client to server: `{ t: 'typing', conversationId }` (only for a conversation the caller belongs to; at most one per 2 s per person and conversation) and `{ t: 'ping' }` (answered by `{ t: 'pong' }`). The server also sends a protocol ping every 25 s and drops a socket silent for 60 s (so a hidden tab keeps its socket and a dead link is found); a flood of frames closes the socket.
- **Server to client** (`t`, schemas in `shared/realtime/events.ts`): `message.new`, `message.edited` (to the conversation's current members, the author's other tabs included, and only if the message time falls in the member's period), `message.deleted`, `conversation.changed`, `read` (all members), `typing` (members except the typist), `presence { userId, online }` (to friends, only when both people have it on), `alert.changed { unread }` (the recipient), `feed.posted { authorId }` (everyone else), `post.counts { postId, likeCount, commentCount, reactions?, actorId }` (`reactions` is the top three and is left out when there are only likes) and `comment.changed { postId, actorId }` (everyone; clients ignore posts they do not hold and their own actor), `listing.changed { postId }` (everyone except the actor, no person named: a save, rating, review, use, listing or unlisting; clients refetch the listing, its reviews and Popular), `pong`. A client ignores the echo of its own change and de-duplicates messages by `id` and `clientId`. The hub sends nothing about a person's online state to a new socket, so the client refetches `presence` on every open.
- **Who is cut off:** sign-out closes only that session's sockets and a password change or an admin password reset closes all of the person's (code 4001); a block closes all (4003); a socket also closes at its session's expiry (4001). On 4001 or 4003 the client stops reconnecting and re-reads its session. The hub remembers such closes for 60 s, so an upgrade that checked its session just before them is refused too. After the upgrade the socket reads the database only on a cache miss, so an idle tab does not wake Neon.
- **Client:** connects when signed in. Backoff 1 s doubling to 30 s with jitter; a connect attempt times out after 10 s; a hidden tab does not reconnect and a visible tab or an `online` event reconnects at once; the client's JSON `ping` every 25 s must be answered within 10 s or the socket is recycled. After every reconnect it **catches up**: it pages the open threads after their newest message id, re-reads each open thread's newest page (so edits and deletes made during the outage show) and refetches the conversation list, alerts, the unread counts, `presence` and the feed head. Without the socket every polled query returns to the 30 s polling of §8.3, and messages are queued (§6.14).
- **Dev and tests:** the Vite API bridge (§8.7) attaches the same upgrade handler for `/api/ws` only. The e2e specs (RC.22, not written yet) will use the real `/api/ws` and the local e2e database for two browser contexts (a socket mocked per context cannot carry events between contexts), and Playwright's `page.routeWebSocket` for single-context states (the connection lines, "Not sent · Retry").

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

**Our own response headers** (`server/headers.ts`, on every response of the production server; tested in `server/headers.test.ts`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Strict-Transport-Security: max-age=31536000` (owner decision 2026-12-16; sent only when the public origin `BETTER_AUTH_URL` is an `https:` address that is not a local host, so `npm start` and `e2e:pwa` (`preview:e2e`) on localhost never pin localhost; the Vite dev server (`npm run dev`, `dev:e2e`) sends none of these headers; no `includeSubDomains` and no `preload`, because the host is one subdomain of the shared `onrender.com`) and a CSP with `default-src 'self'`, `script-src 'self'` (no inline script, no eval), `style-src 'self' 'unsafe-inline'` (the UI libraries add `<style>` elements), `font-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, and the following. The CSP for the app shell allows `frame-src https:`, `img-src https: data: blob:`, `media-src https: blob:`, YouTube/Vimeo, and `connect-src 'self'` plus, when image bytes are in S3, the bucket origin (`https://<bucket>.s3.<region>.amazonaws.com`, read from the server env, so the browser can POST uploads to it) and the origin of the live link (`wss://<host>`, or `ws://<host>` for an `http` origin), read from `BETTER_AUTH_URL` on every response. Never set `Referrer-Policy: no-referrer` globally, because YouTube embeds break.

### 8.6 Configuration and secrets
All of these are **server-only**: never `VITE_`-prefixed, never read in `src/`, never printed or logged. Secrets never pass through chat; the owner sets them.

| Variable | What it is | Where |
|---|---|---|
| `DATABASE_URL` | Neon pooled connection string | The Render dashboard (`render.yaml` declares it with `sync: false`). Locally it defaults to the Docker database; pointing local development at the shared database is an explicit opt-in (`PP_ALLOW_REMOTE_DB=1`). |
| `DATABASE_URL_UNPOOLED` | Neon direct connection, used for migrations and seeding | The owner's `.env.production.local` only (never on Render); used by the `db:* --remote` scripts the owner runs |
| `BETTER_AUTH_SECRET` | Signs session cookies | Render; a fixed non-secret value is used for local and e2e databases only |
| `BETTER_AUTH_URL` | The app's public origin (`https://<service>.onrender.com`). The server builds every request URL from it, never from the `Host` header. | Render |
| `INVITE_CODE` | The cohort invite code (§6.2). Rotate by changing it. When unset, sign-up is closed. | Render and `.env.local` |
| `ADMIN_EMAILS` | Comma-separated admin emails (§6.12). An address becomes admin only once GitHub or Google has verified it (§6.2) | Render and `.env.local` |
| `GITHUB_TOKEN` | Fine-grained personal access token with **public repositories read-only** access (5,000 requests/hour). Optional locally, **required for the deployed app**. | `.env.local` and Render |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | The GitHub OAuth app for sign-in (§6.2), unrelated to `GITHUB_TOKEN`. One app per address, callback `<origin>/api/auth/callback/github`. Optional: without both there is no GitHub button. | `.env.local` and Render |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The Google OAuth client for sign-in, with `<origin>/api/auth/callback/google` registered for each address and the consent screen published. Optional in the same way. | `.env.local` and Render |
| `AWS_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Image storage (§8.5). Set all four or none: with none (and `BLOB_STORE` unset or `s3`) the server runs with image uploads paused, a partial set is a startup `ConfigError`. `S3_BUCKET` is `<bucket>-dev` locally and `<bucket>` in production. The keys are the IAM user's (`promptpit-dev` locally, `promptpit-app` in production), written by `npm run aws:setup`, never printed. | `.env.local` (dev) and Render (production; also `.env.production.local` for the owner's scripts) |
| `S3_TEST_BUCKET` | The `-test` bucket, used only by `npm run test:s3` | `.env.local` only |
| `BLOB_STORE` | Where image bytes live: `s3` (default) or `db` (the Neon `media_blobs` store, §8.5). Any other value is a `ConfigError`. | Render and `.env.local` (optional) |

- Render sets `RENDER=true` and `PORT`; the app treats `RENDER=true` (or `VERCEL=1`) in the real process environment as "deployed": secrets required, an https origin, no demo tools. Neither is ever read from an env file.
- The owner's production values live in `.env.production.local` (git-ignored, read only by `db:* --remote`), never in `.env`: Vite and the dev bridge load `.env` in every mode.
- `.env*` files are git-ignored except `.env.example` (lists every variable, no values) and `.env.e2e` (non-secret test values for the local e2e database).
- **Moving the images off S3 (owner procedure, before the Free plan ends at month 6):** run `npm run db:migrate -- --remote` (production needs `0006_media_blobs` first), then `npm run media:export -- --from s3 --to db --remote` (copies every original and thumbnail and checks the target against the `media` rows; add `--dry-run` first), add `BLOB_STORE=db` in the Render dashboard (it is not in `render.yaml`) and let it redeploy, run the same export again (it copies the uploads made between the first export and the redeploy and must end `OK`), and only then empty the bucket. Nothing in the script deletes from either store. The export refuses more than 350 MB when the target is `db` (Neon free holds 0.5 GB). `npm run media:orphans` (a dry run; `--delete` removes what it lists; `--remote` for production) lists `uploads/`, `media/` and `thumbs/` objects that no `media` row owns and rows never attached after 24 hours; it reads S3 only, so it needs `BLOB_STORE` unset or `s3`.

### 8.7 Local development
*Amended 2026-12-12 (M6.5):* e2e runs against the local e2e database with the server in fixture mode (`PP_GITHUB_FIXTURES=1`, refused when deployed), which answers GitHub, the Pages confirmation, the embed check and link previews from recorded fixtures; browser MSW is no longer used. Only one e2e run at a time.
- **Images locally:** there is no S3 container (owner decision 2026-12-11). Local `npm run dev` and e2e use the real `-dev` bucket and `npm run test:s3` the `-test` bucket, with the dev IAM user's keys that `npm run aws:setup -- --dev` writes to `.env.local`; without them uploads are paused and everything else works. Route and repository tests use `MemoryBlobStore`. The thumbnail Lambda has its own packages: `npm run lambda:install` once per clone, `npm run lambda:build` for the zip.
- **Database:** `docker compose up -d db` starts one local Postgres (same major version as Neon, capped memory, named volume). `npm run db:migrate` and `npm run db:seed` target it by default.
- `npm run dev` runs everything: Vite plus `api/` routes (proxy, data and auth) through a small dev-only Vite plugin that loads the `api/` handlers (`server.ssrLoadModule`), supports every HTTP method and catch-all routes, and adapts them to Node. It uses the local database unless the owner opts in to the shared one.
- Because handlers are Web-standard `Request → Response`, tests call them directly. Route and repository tests run against the local container in a separate test database created per test file, so they never see development data. Pure-rule tests need no database. `npm run check` fails with a clear "start Docker: docker compose up -d db" message when the database isn't running.
- **The live link locally:** `npm run dev` and `npm run dev:e2e` attach the `/api/ws` upgrade to Vite's HTTP server through the same plugin (`vite/api-dev-plugin.ts`, only for that path and a host the plugin already allows; Vite's own HMR socket is untouched), loading `server/realtime.ts` with `ssrLoadModule`. The hub is a `globalThis` singleton so both copies of the module reach the same sockets.
- `npm run build && npm start` runs the production server locally (`server/index.ts`, default port 3000, `BETTER_AUTH_URL` set to its address) for a smoke test before a deploy.
- e2e runs the app against its own local seeded database. MSW mocks only the proxy routes (GitHub, link preview, embed check) for determinism; data and auth routes are real.

### 8.8 Deployment (Render and Neon, owner decision 2026-12-11)
- **One Render web service** (`render.yaml` Blueprint: free plan, Node, branch `phase-1` unless the owner changes it, auto-deploy on push). Build: `npm ci --include=dev && npx vite build` (no type check on the 512 MB instance; `npm run verify` runs locally before every deploy). Start: `npm start` = `node server/index.ts`, which listens on Render's `PORT` and serves the built `dist/` and the two `api/` entries from **one origin**, so the sign-in cookies and `BETTER_AUTH_URL` work unchanged.
- The server: `/api/data/*` and `/api/auth/*` go to the two entries with the original URL; any other `/api/*` is a JSON 404; a file that exists in `dist/` is served (no path escapes `dist/`); a missing file under `/assets/` is a 404, and any other path gets `index.html` (the SPA fallback). It sets the §8.5 response headers on every response, replaces the client-sent `X-Real-IP` with the address Render's proxy appended to `X-Forwarded-For` (so a client can't choose its sign-in rate-limit bucket), and shuts down gracefully on SIGTERM. The health check is `GET /api/data/health` (200, no session, no database).
- **Neon free** is created by the owner at neon.tech, in the same region as the Render service (default Frankfurt). `DATABASE_URL` on Render is the **pooled** string; `DATABASE_URL_UNPOOLED` (direct) is only in the owner's `.env.production.local`, for `db:migrate -- --remote` and `db:seed -- --remote`, which the owner runs explicitly after each schema change. Builds never migrate.
- **The live link on Render:** `server/index.ts` attaches the `/api/ws` upgrade to the `http.Server` (any other upgrade is destroyed); it needs no new variable. On SIGTERM sockets close with 1001 and stragglers are cut after 2 s. The free instance still sleeps after about 15 minutes without inbound traffic and every socket drops when it does; the clients reconnect and catch up when it wakes. Whether an open idle socket keeps the instance awake (and keeps Neon asleep) is an owner check recorded by PLAN RC.23.
- The owner enters every §8.6 variable in the Render dashboard; none is in git. A deployed server refuses to start its first API request without the required ones (`ConfigError`, naming the variable only).
- **Share the production URL with the cohort**, with the invite code. The free service sleeps when idle, so the first visit after a quiet period can take up to a minute (the README says so); Neon free also scales to zero.
- The first deploy comes right after the core loop works (after M3, §11), and again after later milestones: pushing to the deploy branch redeploys. Image files live in a private AWS S3 bucket (AWS Free plan only, §4) or, after the move, in Neon (`BLOB_STORE=db`); the Render design is `docs/superpowers/specs/2026-12-11-render-deploy-design.md` and the images design `2026-12-11-images-and-mentions-design.md`. The four S3 variables are declared in `render.yaml` and are filled in by the owner once the production bucket exists (`npm run aws:setup` without `--dev`); until then the deployed app runs with uploads paused.

---

## 9. Languages and right-to-left
- **UI languages:** English (`en`) and Hebrew (`he`). Set `<html lang dir>` from the active language, which defaults to the browser language (Hebrew if it starts with `he`, otherwise English) and is switchable in Settings.
- **No hard-coded UI strings.** Every string lives in `src/i18n/en.json` and `he.json`, with matching keys (a test fails on missing keys). Exception for the feed budget (§10.2): the strings of the lazy screens of the code market live in `src/i18n/market.en.json` and `market.he.json`, merged into the same namespace and loaded by `ensureMarketStrings()` before the screen renders; strings shown by the feed, the shell, the nav or alerts stay in `en.json` and `he.json`.
- **Layout:**
  - Use logical properties and utilities everywhere (`ms`/`me`, `ps`/`pe`, `start`/`end`, `text-start`).
  - Mirror direction-bearing icons (chevrons, back arrows, the slide direction of drawers).
  - Do not mirror logos, media controls, code or the prompt block.
- **User text** (captions, comments, bios, outputs): rendered `dir` comes from a pure rule in `shared/rules/` that ignores web addresses and counts Hebrew and Latin letters in the first 200 characters (more Hebrew → rtl, more Latin → ltr, tie or none → the UI direction), because a Hebrew sentence starting with an English term must not be laid out left-to-right. Inputs keep `dir="auto"` while typing. Prompts, code, file paths, repo names and URLs are always `dir="ltr"`.
- **Dates and numbers** use `Intl.DateTimeFormat`, `Intl.RelativeTimeFormat` and `Intl.NumberFormat` for the active language. Plurals use ICU rules (Hebrew has one/two/other forms).
- **Testing:** the e2e suite runs the core flows in both languages. Visual checks cover RTL on phone and desktop widths.

## 10. Quality bar

### 10.1 Accessibility (WCAG 2.2 AA)
- Contrast as in §7.1.
- Visible focus rings. Full keyboard navigation on desktop.
- Dialogs trap focus and return it on close, and they have labels.
- Live regions announce the result of actions such as "Copied" and "Posted".
- Touch targets are at least 44×44 px. Two exemptions, both content that other people wrote (WCAG 2.5.8 "inline" for the first): a URL link inside a caption, comment or chat message (`data-slot="user-link"`), and the links of a repository README in the code viewer. Every link or button the app builds itself, also one inside a sentence ("Name and 2 others"), is 44 px. `tests/e2e/targets.ts` applies this rule.
- Reduced motion is respected: overlays only fade, nothing slides or zooms, no endless animation (`tests/e2e/a11y-modes.spec.ts`).
- The audit is `tests/e2e/a11y-screens.spec.ts` (axe, WCAG 2.0 to 2.2 A and AA plus best practices, every screen and state, en and he, light and dark, phone and desktop) and `a11y-modes.spec.ts` (320 px reflow, 200% zoom, text spacing, reduced motion, focus ring and focus not obscured, Escape and focus return).

### 10.2 Performance
- At most 225 KB gzip of JS for the initial feed route (`npm run size`, part of `verify`; amended 2026-12-12, §13.1).
- The code viewer, Shiki and the live-app viewer are lazy-loaded.
- The first request after the database has been idle can take a few seconds (§4): loading states stay up, reads retry once, and nothing is submitted twice.
- Images use `loading="lazy"` and explicit dimensions.
- LCP under 2.5 s on a mid-range phone over 4G for the production build.
- Lighthouse (mobile): Performance ≥ 90, Accessibility ≥ 95, Best Practices ≥ 95. The PWA is installable.

### 10.3 Testing

| Layer | What it covers |
|---|---|
| Unit (Vitest) | Pure domain rules in `shared/rules/`: notifications and grouping, friend state machine, permissions, feed filters, handles. URL parsers: GitHub, YouTube, Vimeo. Live-site resolver. Frame-policy parser. Safe-fetch IP filtering. i18n key parity. Images and mentions: magic-byte sniffing (WebP, GIF, a PNG renamed `.webp`, SVG, HTML with a `RIFF` prefix), header dimensions, limits, grid choice, mention tokens, trigger rules (`a@b` against `@b`), edit diffs and the 10-mention cap, the signing week (Sunday 23:00:00, 23:59:59 and Monday 00:00:00 UTC; the signing date never in the future, at least an hour left, at most 604,800 s), the thumbnail state machine, the lifecycle and IAM policy JSON, the bucket-name guards, and the thumbnail Lambda's `makeThumbnail` (in the `server` project, which needs `npm run lambda:install`). |
| Route and repository (Vitest, local test database) | Every data route: the rules applied in transactions (counters, cascades, notifications), permissions (acting on another person's post, comment, profile, request or notification is refused), concurrency (double like from two devices, accept twice, simultaneous sign-ups), no session → 401, no `Origin` → 403. Auth: invite code, admin emails, welcome package, admin password reset, rate limits. Seed and unseed. Dev routes refuse outside local development. Images (with `MemoryBlobStore`): hostile uploads are refused and leave no object, the person quota and the shared and monthly caps (two concurrent requests at 399 uploads give one ticket), owner-only access to unattached media, attach and discard, cascades on post, account and message delete, mention alerts on create, edit and delete, the preference off, no self-alert. |
| Image storage on AWS (`*.s3.test.ts`, `npm run test:s3`) | The `BlobStore` contract for `S3BlobStore` against the real `-test` bucket (the same suite runs on `MemoryBlobStore` and `DbBlobStore`); the presigned POST policy (a larger body, another `Content-Type` or a missing tag is refused by the storage server); signing; tagging; delete. Part of `npm run verify`, not of `npm run check`; without the dev keys it fails with "run npm run aws:setup -- --dev", it never skips. |
| Realtime and chat (Vitest) | Pure rules (`shared/rules/chat.ts`, `realtime.ts`: membership-period visibility table, the 15-minute edge at 900,000 and 900,001 ms, group limits, backoff, audiences). Chat routes in `*.db.test.ts`: membership and permission checks, `not_found` for strangers and for the admin, idempotent send (two concurrent POSTs with one `clientId` give one row and one event), rollback publishes nothing, the rate limit, cascades. The upgrade in `server/realtime.db.test.ts` with a real `ws` client and a test database: no cookie, wrong or missing Origin, blocked, the 11th socket, oversize and binary frames, closes on sign-out and block, the heartbeat. The hub and the client socket with fake timers. |
| Code market (Vitest, Playwright) | Pure rules in `shared/rules/market.ts` (eligibility, tag normalising, niqqud folding, the Bayesian order, "New" under 3 ratings, previews). Routes in `*.db.test.ts`: only the author lists, edits or unlists; no self-save, self-rating or self-use; one rating per person (concurrent ones leave one row); the used count counts a person once; unlist and relist keep the counts; the delete cascade; Hebrew and English search with and without niqqud, `%` and `_` literal, title before tag before body; each sort and tie-break; Popular's 30-day edge; alerts and their preferences; a rolled-back save publishes nothing; the seed and unseed counters. Components: the Code post (clamp, exact Copy, plain and highlighted), the listing form, the market page states, ratings. E2E (phone and desktop, en and he): list a Code post, find it by a Hebrew tag, save and rate it as another member, the alert, Copy code counts once, Use this template opens the generate URL, the seven-item navigation fits at 390 px in Hebrew. |
| Client data layer (Vitest + MSW) | Each repository method calls the right route; 401 signs out; offline refuses writes and shows no stale data; reads retry once after a cold start; polling pauses when the tab is hidden. |
| Component (Testing Library) | Every post-card variant. Composer validation per type, image states (processing, uploading, failed with Retry, too large, GIF too large, quota, paused), the grid for 1 to 4, the viewer, the mention picker and the avatar crop. Friend button states. Likers list. Sign-in, create-account and onboarding forms. |
| End to end (Playwright) | Phone (about 390×844) and desktop (1280×800) viewports, English and Hebrew, against a local seeded e2e database. Covers: create account with the invite code, onboarding, sign out and in; GitHub and Google up to the redirect to the provider (real providers are never called); block and unblock a member; compose each post type; like, unlike and the likers list; comment, edit and delete; friend request via Act as (local only) → accept → Friends tab and alert; open the code viewer and the live viewer (MSW fixtures); mention someone in a comment and open the alert (IM.22); post an image post with alt text, open the viewer and close it with Back (IM.22; the composer image spec runs only with `PP_E2E_S3=1`, once the dev bucket and its Lambda are set up); install banner logic; offline shell. |
| Gates before any milestone is done | Typecheck, lint, unit, e2e and production build all pass. Plus a visual check of the touched screens in light and dark, LTR and RTL. |

### 10.4 Security
- Sanitize all rendered HTML/Markdown.
- Uploaded images are checked by their bytes on the server before anything serves them (§8.5); the bucket is private and a signed URL is given only after the session and access checks; only `image/webp` and `image/gif` are stored; EXIF is dropped by re-encoding on the device. AWS keys are server-only, and a test fails when `src/` imports `@aws-sdk`, reads `process.env` or names an AWS key or bucket variable.
- Sandbox iframes. SSRF-safe fetch.
- No secrets in the client bundle (check the build output for `GITHUB_TOKEN`, database URLs, `BETTER_AUTH_SECRET`, `INVITE_CODE`, the four GitHub and Google client variables and the AWS and S3 variables).
- Passwords are hashed by the auth library and never logged. Session cookies are `HttpOnly`, `Secure`, `SameSite=Lax`.
- Every write is authorized on the server from the session; changing requests also check `Origin` (§8.5).
- Dependencies come from official packages only.

## 11. Phase 1 milestones (order of delivery)
Each milestone leaves the app runnable and demoable. Detailed tasks belong in the implementation plan.

| # | Milestone | Done when |
|---|---|---|
| M0 | Repo, tooling, scaffolding | git initialized. Vite + React + TS + Tailwind + shadcn run. Lint, typecheck, Vitest and Playwright wired up. Cross-platform scripts. `.env.example` exists. |
| M1 | Design system, app shell, i18n/RTL, themes | Tokens and fonts in place. Phone, tablet and desktop layouts with navigation. Language and theme switching. Empty pages per route. A component gallery route (`/dev/ui`, dev only) shows every restyled component in light/dark and LTR/RTL. |
| M2 | Shared database, sign-in, data layer, seed, demo tools | Local Postgres in Docker with migrations and an idempotent seed. Create account (invite code, welcome package), sign in, sign out and onboarding work. Every §8.3 repository runs over HTTP against server routes, with tests for every domain rule. No test or local run touches the shared database. Demo tools work in local development only. |
| M3 | Feed + post cards + composer | Every post type of that time (Text, Image, Video, Link, Prompt; Code came with the market) can be composed (with validation and drafts) and rendered. Tabs, filters and infinite scroll work. Edit and delete work. |
| M4 | Likes, comments, likers list, post detail | §6.4.3 footer, §6.7 and `/p/:postId` complete. |
| M5 | People, friends, profiles | §6.8 and §6.9 complete. Friends tab wired. |
| M6 | GitHub: API routes, repo card, code viewer, live viewer | §6.5 and the §8.5 GitHub routes complete with real repos (token) and MSW fixtures. Embed check and fallbacks work. |
| M7 | Link previews and video embeds | §6.6 and the video parts of §6.4 complete. SSRF tests pass. |
| M8 | Alerts and settings | §6.10 and §6.11 complete, including preferences and grouping. |
| M9 | PWA, install UX, offline, polish | §6.13 complete. Accessibility and performance targets (§10) met. (The §6.2 screens moved to M2.) |
| M10 | Deploy | **Runs right after M3** (decided 2026-12-04), then redeploys after later milestones. Render production deploy (one web service) with Neon, the §8.6 variables set by the owner in the Render dashboard, migrations and seed run (PLAN RD). Smoke-tested on a real Android phone and iPhone (installed) once M9 is in. Short README for classmates. |

- **Later tracks** (after M10, each with its own design and tasks in `docs/PLAN.md`): images and mentions (IM, §6.4.5, §6.4.6), realtime and chat (RC, §6.14), the code market (MK, §6.15) and the chat bubble and reactions (UX).
- **Order of delivery:** M0, M1, M2, M3, **M10**, M4, M5, M6, M7, M8, M9, then the final M10 redeploy and device test. A shared app is only useful online, so the deploy comes as soon as the core loop works. Use the production URL (`https://<service>.onrender.com`).
- **If scope ever has to shrink**, cut in this order:
  1. Simulate activity (local development only anyway)
  2. Link-preview cards (plain links remain)
  3. Draft autosave
  4. Alert grouping

  Never cut prompt posts, GitHub previews, the feed, likes and comments, friends, profiles, Hebrew/RTL or installability.

## 12. Phase 2 outline (not built now)
The shared database, email + password accounts, the invite code and server-side domain rules moved into Phase 1 on 2026-12-04 (§13.1). What stays for Phase 2:
- **Sign-in:** email magic links, through the same auth library. (GitHub and Google moved into Phase 1 on 2026-12-10, §13.1.)
- **Email:** an email service for verification and self-service password reset (replacing the admin reset).
- **Admin:** an invite-code screen (rotation without editing environment variables), deleting accounts with session invalidation and cascades, other moderation tools. (Blocking a member is in Phase 1 since 2026-12-10.)
- **A clean production database**, separate from the seeded one, with the seed removed (`db:unseed`) or never inserted.
- **Media:** uploaded videos. *(Images, screenshots and avatars moved into Phase 1 on 2026-12-11 and are built, §6.4.5 and §8.5: stored in S3, later in Neon.)*
- **Push:**
  - Web Push with VAPID keys, a subscriptions table, and per-type preferences from §6.11.
  - On iOS 16.4+ push works only for installed apps.
  - Declarative Web Push payloads (iOS 18.4+) improve reliability.
  - The permission is requested from a user tap, never on load.
- **Realtime:** built in Phase 1 (§6.14, §8.5 "Live link"). Left for later: a message bus for more than one instance, push when the app is closed (Web Push, above), message search, and reactions and replies on chat messages.
- **Data migration:** real accounts and their content carry over; seed rows are removable by their `is_seed` flag.

## 13. Decisions log

### 13.1 Decided by the owner
- **Name:** PromptPit. **Access:** one rotatable cohort invite code.
- **Prompt posts:** prompt, model, output, Copy button, optional GitHub project.
- **GitHub:** a code pop-up, plus a live app via GitHub Pages first, then the `homepage` field, then an author-entered URL.
- **Friendship:** a Friends feed tab plus friend-post alerts. Posts are visible to the whole cohort.
- **Phase 1:** mock data only, no database, no auth. Real GitHub previews. *(Superseded 2026-12-04, see below.)*
- **Stack:** Vite + React SPA with `api/` handlers (approach B). *(Hosting superseded 2026-12-11: one Node server on Render, §8.8.)*
- **Visual direction:** A. Pit Board. *(Superseded 2026-12-07: Show and Tell, see below.)*
- **Languages:** English and Hebrew.
- **Scope:** all proposals in §6 accepted ("add the things that you offered").
- **Phase 1 is a demo** (per-device mock data). Real cohort use starts in Phase 2. *(Superseded 2026-12-04, see below.)*
- **Dates:** no fixed dates or course requirements for now.
- **2026-12-04: shared database and basic sign-in** (design: `docs/archive/2026-12-04-shared-database-design.md`). The owner decided:
  1. **A real shared database in Phase 1.** This overrides "mock data only, no database" above.
  2. **Neon Postgres**, with sign-in handled by a library running inside our own `api/` functions. Not Supabase.
  3. **Sign-in is email + password, for now.** Google, GitHub or email links may come later. *(GitHub and Google added 2026-12-10, see below.)*
  4. **No stored images or videos.** No uploads of any kind. *(Images superseded 2026-12-11, see below.)*
  5. **One environment for now:** a single database seeded with dummy people and posts; real users add their own content alongside it. A separate clean production database may come later.
  6. **Docker runs the database only** for local development and tests: one Postgres container (`docker compose`), matching Neon's Postgres major version. Node, Vite and Playwright stay on the host. Production stays on a hosted service + Neon *(Vercel until 2026-12-11, then Render, §8.8)*.
  7. **New users get a welcome package:** at sign-up, a few seeded people become their friends and one sends them a pending friend request. These rows are marked as seed content. Seeded people never act on their own after that.
- **2026-12-07: visual direction changed from Pit Board to Show and Tell** (`docs/archive/SHOW-AND-TELL.md`, mockups `docs/archive/show-and-tell.html`). §7 was replaced, and §3.3, §6.1, §6.3, §6.4.3, §6.9, §6.10 and §6.13 were amended. Behaviour and routes are unchanged. The owner then settled SHOW-AND-TELL.md §9 the same day: keep **Live this week** on the feed and add **Live apps** on the profile (§6.9); prompt clamp 5 lines on phones, 8 on desktop; `--danger` #B3261E / dark #FF8A80, never filled; manifest colours #FFFFFF (dark theme-color #111318) and the vermilion bubble-tail "P" icon; dark `--unread` #2A1C18, dark `--success` #4CC38A, dark dialogs and sheets on `--surface`; light `--unread` #FEF4F0 (was #FDF1ED) so accent text on unread rows passes AA.

- **2026-12-07: visual direction revised to the Community look** (`docs/design/COMMUNITY-LOOK.md`, after the Figma "Community App (Community)" file the owner named). Violet #7C3AED replaces vermilion as the one accent (fills and text), primary buttons are violet, posts and side cards are white cards with a soft shadow on a light grey page, tabs are underlined, the feed has a composer card again, Live rows are story circles, and phones get five tabs (Post in the middle) instead of the floating button. Rubik stays (Inter has no Hebrew and is a §3.3 anti-goal). §3.3, §6.1, §6.3, §6.4.3, §6.13 and §7 amended.
- **2026-12-08: clean pass and Shelves home** (`docs/design/CLEAN-PASS.md`, mockups `docs/archive/clean-pass-shelves.html`; preview approved). One top bar from 640 px (no side navs or right rail), shelves of large tiles, prompt cards and compact rows, no composer card, neutral secondary buttons, labelled prompt and output blocks instead of bubbles, a new type scale, three radii, and a counting rule for text direction. It replaces the conflicting 2026-12-07 decisions. Routes, data and fonts are unchanged. §6.1, §6.3, §6.4.3, §6.5.3, §6.7, §6.9, §7.1–§7.4 and §9 amended.
- **2026-12-09: network layout replaces the Shelves home** (`docs/design/NETWORK.md`, mockups `docs/design/network.html`; owner decision). A profile summary, one feed of post cards and a side column; one post card form everywhere with a counts row and an action bar (Like, Comment, Copy prompt); repo attachment and project card; a composer card on home; a five-item top bar from 640 px and three columns from 1120 px; profile with a Projects card. Colours, the Ring P logo, icons, fonts, radii, routes and data are unchanged; the only new colours are GitHub's language dots. §6.1, §6.3, §6.4.3, §6.5.3, §6.7, §6.9 and §7.4 amended.
- **2026-12-10: sign in with GitHub and Google** (design: `docs/superpowers/specs/2026-12-10-social-sign-in-design.md`, mockup `docs/design/social-sign-in.html`; approved by the owner). Both sit next to email + password, and the invite code is still required, entered before the redirect. Includes the admin accounts screen with **Block / Unblock** (brought forward from Phase 2). Settled while building:
  1. A password reset also disconnects GitHub and Google and marks the account's email unverified; the person connects again from Settings.
  2. Block / Unblock is approved and built. Admins can block other admins, as they can reset them.
  3. The admin accounts list shows name and email (no handle), as in the approved mockup.
  4. Known limitation: an account with no password can't have a wrong second connection removed except by Block (or by hand in the database).
  5. Email and GitHub or Google sign-up share one invite-guess limit: 30 wrong codes an hour per IP address.
  6. A provider list already loaded stays on screen while offline; after a failed first load the person retries from below the form.
  7. **Sign out from the Profile menu** (added the same day): asked for a way to sign out from the profile menu, the owner chose a menu on the bar's Profile item (My profile, Settings, Sign out) over a button on the profile page. Settings keeps its Sign out; the profile page keeps Edit profile and Settings. §6.1, §6.2 amended.

  §3.2, §3.3, §6.2, §6.11, §6.12, §6.13, §8.3, §8.5, §8.6, §10.3, §10.4 and §12 amended.
- **2026-12-10: new sign-in pages and the mascot Pit** (`docs/design/SIGN-IN.md`, mockups `docs/design/sign-in.html`, mascot files `docs/design/mascot/`; owner decision, after the Figma "Login Page Design (Community)" file for layout only). `/welcome` and `/welcome/create` get a tinted page, a frosted card and a large character, Pit, with confetti; the provider buttons move below the submit, side by side (logo and brand name); a display title and a show/hide password button are added. Colours, the Ring P logo, fonts, every existing string and all behaviour of §6.2 are unchanged. §6.2 and §7 (new §7.6) amended.
  - **2026-12-10, settled while building:** the show/hide button keeps its changing name ("Show password" / "Hide password") and has no `aria-pressed` (WAI-ARIA APG: a toggle's label must not change with its state; Google and GitHub sign-in do the same). It sits at the right of the password input in both languages, because the input is left to right. A provider's message sits just above the "or" divider, next to the buttons; on Create account a message about the invite code stays on the code field, which a refused press scrolls into view. The 640 to 1023 px range has no confetti.
- **2026-12-11: Pit walks on the sign-in pages** (owner decision). `/welcome` and `/welcome/create` show the `walk` expression at all three sizes (150, 200, 500 px) in place of the still `wave-card` with its badges; it stands still with reduced motion. §7.3 and §7.6 amended; SIGN-IN.md §5 and MASCOT.md §1 follow. Nothing else changes: inside the app Pit still walks only on the app-start loading screen.
- **2026-12-11: pre-publish security fixes** (owner decision, after a security review; PLAN section SEC). (1) **Admin needs a verified email:** `ADMIN_EMAILS` no longer grants the admin role to an unproven address. Anyone holding the invite code could sign up by email with a listed address that had no account yet and become admin. Now only an account whose email is verified (it came from GitHub or Google, or a sign-in with a connected provider of the same address marked it verified) is promoted, at creation and at every sign-in; the same check demotes an admin whose email stopped being verified (an admin's password reset), at that person's next sign-in. §6.2, §6.12 and §8.6 amended. The owner creates the account by email first (before sharing the invite code), connects Google or GitHub with the same address in Settings, and signs in with it once. (2) **Test code stays out of the deployment:** Vercel made a function of every code file under `api/` whose path has no `_`-prefixed folder or file name, so the test harness moved from `api/test/` to `api/_test/` and the entry tests out of the function folders; a test fails when a test file or a third entry would be public. *(Since the move to Render, 2026-12-11, `server/index.ts` imports the two entries statically; the test stays as a guard.)* (3) **Security headers:** the server sends the CSP and hardening headers described in §8.5 (first `vercel.json`, then `server/headers.ts` since 2026-12-11). Sign-in with GitHub or Google is a top-level navigation, which the CSP does not govern.
- **2026-12-10: Pit in the app** (`docs/design/MASCOT.md`, mockups `docs/design/pit-in-app.html`, files `docs/design/mascot/`; owner decision). Pit, the sign-in mascot, now also stands where a screen would otherwise be empty or where something went wrong (empty lists, no alerts, offline, load error, not found), on a new-member card on home and, walking, on the app-start loading screen; skeletons stay for loading inside the app. Six still expressions (`wave-card`, `wave`, `rest`, `offline`, `error`, `lost`) and one animated one (`walk`). Strings added: `feed.start.title`, `feed.start.body`, `feed.start.action`, `alerts.emptyHint`, `feed.empty.noFriendsHint`, `states.offlineHint`. **The loading screen is the one exception to §7.3 ("motion only in response to the user")**: ambient motion approved for that screen only, after 400 ms, and still with reduced motion. Colour tokens, the Ring P logo, icons, fonts, the network layout, the post card, every existing string and every behaviour are unchanged. §6.3, §6.8, §6.9, §6.10, §6.13, §7.3, §7.4 and §7.6 amended; the build is plan tasks MP.1 to MP.5.
- **2026-12-11: hosting on Render, then images, mentions, realtime, chat and a code market** (owner decisions; designs in `docs/superpowers/specs/`: `2026-12-11-render-deploy-design.md`, `2026-12-11-images-and-mentions-design.md`, `2026-12-11-realtime-and-chat-design.md`, `2026-12-11-code-market-design.md`). Built in that order. The owner decided:
- **2026-12-12: feed-route JS budget 225 KB gzip** (owner decision, M9.4). §10.2 said about 200 KB. After the menus, toasts, install sheet, side columns and Hebrew strings became lazy, the feed route still loads 219 KB, and the libraries it needs at first paint (React DOM, React Router, zod, i18next, TanStack Query) come to about 205 KB on their own. The owner chose a 225 KB limit over replacing zod or i18next. `scripts/check-bundle.mjs` measures the entry and its static imports from the Vite manifest; the Hebrew strings and the side columns from 1120 px load later and are not counted.
  1. **Render + Neon** replace Vercel (one Node web service serving the SPA and `/api`, same origin; Neon free).
  2. **Images and avatars in a private Amazon S3 bucket**, metadata in Neon (revised the same day from "images in Neon"; Supabase was considered and dropped): 1–4 images per post, shrunk to WebP 1600 px on the device, animated GIF up to 2 MB, avatar 256 px, 40 MB per person, a 4 GB total cap and 400 uploads a month. **AWS stays on the Free plan, never upgraded (owner rule: free tier only); storage sits behind a `BlobStore` interface and moves to a free store (Neon or R2) before the 6-month Free plan ends.** Presigned POST uploads straight to S3, checked by our server afterwards; reads through `/api/data/media/:id`, which checks the session and redirects to a signed URL; a lifecycle rule deletes abandoned uploads after a day; an S3-triggered Lambda makes thumbnails; AWS for development and tests too (separate `-dev` and `-test` buckets and a dev IAM user; no MinIO; only `*.s3.test.ts` call AWS, through `npm run test:s3`). Alt text optional. Files deleted with their post.
  3. **@mentions** in captions, comments and chat, stored as user-id tokens and shown with the current handle; a `mention` alert with its own preference.
  4. **WebSockets on Render** for chat, alerts and badge, the "N new posts" pill and like/comment counts; polling stays as the fallback.
  5. **Chat:** 1-to-1 between friends (read-only after unfriending) and group chats of up to 20; text, mentions, images, code blocks and shared posts; read receipts, typing, presence (friends only, with an off switch), edit within 15 min and delete; a Messages nav item with a floating dock on desktop; queued sends while offline; history kept, no search yet. **The admin has no access to chats they are not in.**
  6. **Code market:** free only; a listing is a Prompt, Code (new type) or project post marked for the market with title, category, tags and usage notes; saves, ratings with reviews (not by the author, average shown from 3 ratings) and a distinct-member used count; categories, tags, search and sorts; a Market nav item and a "Popular in the market" side card.

  §3.2, §6.4.1, §8.3 and §12 carried pointers at first; the sections for images and mentions were rewritten as built on 2026-12-14 (next entry), and the others (§6.1, §6.3, §6.10, §8.4, §8.5, §8.8 for chat and the market) are rewritten by each milestone as it lands.
- **2026-12-14: images and @mentions as built** (IM milestone; design `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md`, the "IM-spec"). §3.2, §3.3, §4, §6.1, §6.3, §6.4 (new §6.4.5 Images and §6.4.6 @mentions), §6.9, §6.10, §6.11, §8.3 to §8.8, §10.3, §10.4 and §12 amended. The decisions taken while building, which the sections above now state:
  1. **Free tier wins over everything.** The AWS account stays on the Free plan, never upgraded. The owner's account allows regional services only in `eu-north-1` (Stockholm), so the buckets and the Lambda are there (not `eu-central-1`); Render stays in Frankfurt.
  2. **Storage only through `BlobStore`**, with the names `head`, `delete`, `read`, `put`, `copyIfMatch`, `readHead`, `setStateTag`, `list`, `presignUpload` and `signedGetUrl`. The second store is **Neon `bytea`** (`DbBlobStore`, `BLOB_STORE=db`; R2 was set aside because it has no presigned POST policies or object tagging). `npm run media:export` moves the files between the two stores either way; the owner's order is export, switch `BLOB_STORE`, export again, then empty the bucket (§8.6). The database store caps the cohort at 350 MB and makes no thumbnails.
  3. **Signed read URLs are weekly, never daily and never dated in the future:** signing date 00:00 UTC Monday, expiry at the end of the week (at most 604,800 s); in the last hour of the week the date is the start of the current hour, so a URL always has at least an hour left (§8.5).
  4. **Uploads go to a staging key** `uploads/<id>`; only the server's checked, ETag-guarded copy writes `media/<id>`; a lifecycle rule expires `uploads/` and unattached objects after a day. An animated GIF may be 2 MB and 1600 px on a side (owner, 2026-12-13).
  5. **The monthly cap of 400 is counted from an append-only `media_uploads` log** under a transaction-level advisory lock (pooler-safe), so discarded uploads still count.
  6. **The image viewer and the avatar crop are `?view=` overlays** (`?view=image&post=<id>&i=<n>`, `?view=avatar`), not URL-less (§6.1). A mention alert in a comment opens `/p/:postId#c-<commentId>`.
  7. **MB means 1,048,576 bytes everywhere**, display included.
  8. **One thumbnail Lambda and role per environment** (`promptpit-thumbnails`, `promptpit-thumbnails-dev`), Node.js 26 on `arm64`; `sharp` lives only in `lambda/thumbnails/` with its own lockfile (`npm run lambda:install`, `npm run lambda:build`).
  9. **Mentions:** a token typed by hand outside the picker is a real mention (any cohort member may be mentioned, the server is the guard); the server keeps the first 10 valid tokens and rewrites the rest to plain text; mention alerts are never grouped.

- **2026-12-14: realtime and chat as built** (RC milestone; design `docs/superpowers/specs/2026-12-11-realtime-and-chat-design.md`, the "RC-spec", amended to match). §3.2, §6.1, §6.3, §6.4.3, §6.7, §6.8, §6.10 to §6.13, the new §6.14, §8.3 to §8.5, §8.7, §8.8, §10.3 and §12 describe it. The decisions taken while building:
  1. **Writes over HTTP, the socket only pushes.** Events are published after the commit; a client ignores its own echo; the only client frames are `typing` and `ping`. One Node process, an in-memory hub, no bus. Polling stays the fallback and takes over whenever the socket is down.
  2. **"Blocked" means the admin block** (`user.banned`, checked with the session). Blocking closes the person's sockets (4003) and takes the account out of friend lists and pickers; unblocking restores everything. **The admin has no chat access** beyond being an ordinary member.
  3. **No presence heartbeat.** A person is online while a socket is open; the server's protocol ping is the liveness check. "Show when I'm online" is reciprocal and stored in `profiles.show_online`.
  4. **The socket reads the database only at the upgrade and on cache misses**, so an idle tab does not wake Neon; sign-out, password change, block and admin reset call explicit close hooks, and a timer closes a socket at its session's expiry.
  5. **A person who left a group, or was removed, is read-only:** they read their own membership periods and cannot send, edit or delete (this wins over "delete your own message at any time"). An unfriended 1-to-1 and a blocked other person are read-only too (`forbidden` with the reasons `not_friends`, `not_member`, `blocked`).
  6. **Visibility by membership period lives in `shared/rules/chat.ts` and the one SQL predicate that mirrors it** (a message at exactly `joinedAt` is visible, at exactly `leftAt` it is not); the same table of cases runs against both. Message and membership times come from one JS clock per write.
  7. **Idempotent sends:** `(author_id, client_id)` is unique across conversations; a retry returns the stored message with no new event; a `clientId` already used in another conversation is `invalid_input`.
  8. **Chat UI rulings:** unread conversations show a dot, the nav badge counts unread unmuted conversations; chat code blocks are plain monospace LTR (no Shiki); conversation info is a child route of the thread (the thread stays mounted); the dock opens from the Messages nav item as a popover, is hidden on `/messages*`, keeps per-account state in `pp.ui` and never opens on an incoming message; a message counts as read only when visible in a focused thread (in a dock window, focus inside it); `ConversationRowWire.readOnly` marks the chats the caller cannot write to; pending and failed sends render inside the bubble; the `beforeunload` warning is app-wide while a send is pending; Enter sends from 640 px; images and the `msg`/`conv` overlay params let the viewer open a message's pictures from the dock; a chat mention alert opens `/messages/:id#m-<id>` and is created even in a muted chat.
  9. **Seed chats** (three 1-to-1 chats and a group of five) ship with the seed; the seed ids are `00SEED…` so they sort before real ULIDs.
  10. **`ws` is the one new runtime dependency**, exact-pinned and reviewed, without `bufferutil` or `utf-8-validate`; only `server/realtime.ts` (and tests) import it and only `src/data/realtime.ts` uses the browser `WebSocket` (`src/architecture.test.ts`).
- **2026-12-16: Market in the navigation, 11 px tab-bar labels** (MK.9; design `docs/superpowers/specs/2026-12-11-code-market-design.md`, the "MK-spec" §6; reviewer-accepted). Market (lucide `Store`) is the seventh item, after Messages, in the phone tab bar and the top bar; route `/market`. Seven tabs share 390 px (55.7 px each), and the English "Messages" is 57 px wide at 12 px, so the phone tab-bar labels are 11 px (new type role `text-tab`, 11 / 500, active 600); the top-bar labels stay 12 px, and top-bar items are at least 60 px wide below 768 px (were 64) so seven fit a 640 px bar. §6.1, §7.2 and §7.4 amended.
- **2026-12-17: the code market as built** (MK milestone; design `docs/superpowers/specs/2026-12-11-code-market-design.md`, the "MK-spec", amended to match). §3.2, §6.1, §6.3, §6.4, §6.10, §6.11, the new §6.15, §7, §8.2 to §8.5, §10.3 and §11 describe it. The rulings taken while building (the planner's 18 conflicts, accepted as pinned, plus later calls):
  1. **Search text and keys are plain columns.** `listings.title_key` and `search_text` are written by the server in the listing's own transaction (`marketSearchText()`, niqqud folded in JavaScript by `searchKey`), not generated columns; the trigram GIN indexes sit on them. **`ILIKE` over them is always the matcher**; with `MARKET.fuzzy` (true: the MK.1 check on the local Postgres 18 found Hebrew trigrams) `word_similarity(q, title_key) >= 0.4` is ORed in for keys of 3 or more characters. The same check on Neon is an owner step; if it fails, `fuzzy` becomes `false` and search stays correct.
  2. **`GET listings/:id`** exists (the listing page and dialog need it); `sort` is optional (relevance with `q`, else newest); the cursor is an opaque offset and the client drops repeats by post id.
  3. **No "·" in the rating display** ("4.6" beside "12 ratings", "New" beside "2 ratings"). Owner decision 2026-12-17: the **Popular card** shows the count under 3 ratings as "New · 2 ratings" ("New" with none).
  4. **Limits:** listing writes 10 and ratings 30 per 10 minutes from the append-only `market_actions` log; uses 60 a minute from an in-memory limiter (one process; a 429 is ignored by the client). Limits count code points.
  5. **Rules of the data:** the admin deleting a review removes the whole rating; relisting keeps the first `listed_at`; Popular fills up with listings with no recent saves, newest first; a Code post takes 0 to 4 images (the MK-spec said 1 to 4); a banned author's listings stay, like their posts; if GitHub cannot answer, the stored `is_template` is kept for the same repo (and is `false` for a new or changed one), and `templates` with `false` is refused.
  6. **Alerts:** `listing_saved` groups like likes (`groupKeyFor`, `listing_saved:<postId>`); `listing_reviewed` is not grouped; the alert stars and quote are read when the list is loaded.
  7. **Privacy of the live event (changes the MK-spec):** `listing.changed` is `{ postId }` with no `actorId` and goes to everyone except the actor (`Outbox.addExcept`), so no client learns who saved or used a listing; the acting tab updates from the answer to its own request.
  8. **One violet button per view:** on a listing page the market panel's primary action replaces the action bar's Copy and **Open live app** is secondary (amends MK-spec §1). A Prompt listing's attached template repo gets a secondary **Use this template** link that records `template`.
  9. **Hebrew:** a listing is "פריט" (plural "פריטים") in every string. The star rating group stays left to right in Hebrew, and Right and Up add a star (owner decision 2026-12-17; `StarInput.test.tsx` states it for Hebrew).
  10. **Navigation:** Market is the fourth item of seven (2026-12-16 entry above). The market page, the listing dialog and the market strings are lazy (`src/i18n/market.*.json`, `ensureMarketStrings()`), and the market repository loads at its first call, so the feed entry stays under 225 KB gzip (§10.2).
  11. **Seed:** version 5 added the market (p-43 to p-46 and eleven listings). `market_actions` has no `is_seed` (a log; rows go with their person), the one exception to "is_seed on every content table" (`docs/DB-ARCHITECTURE.md`).
  12. **Release order:** the owner runs `npm run db:migrate -- --remote` (0007, then 0008) **before** the push of code that needs it, and confirms the output says "remote" and the Neon host; the new code reads the new `alert_prefs` columns, so an unmigrated database breaks a first sign-in and the alert settings. On 2026-12-16 a first run with a space in `-- remote` migrated the local database and the feed failed until the owner repeated it.
- **2026-12-17: the chat bubble and reactions as built** (UX milestone; owner request 2026-12-16: "Chat bubble on the web version shows an icon of the mascot thinking, and when you click on it, it opens the chat history" and "When you hold the like button, add the option to select a few emojis"; design `docs/superpowers/specs/2026-12-16-chat-bubble-and-reactions-design.md`, the "UX-spec"). The owner said to take the recommended choice without waiting, so **every decision below is an orchestrator decision (recommended) that the owner may change**. §3.2, §6.4.3, §6.7, §6.10, §6.11, §6.14, §7.3, §7.4, §7.6, §8.3 to §8.5 and §12 describe it. The decisions:
  - **D1 to D8, the bubble:** from 1120 px (the dock's width), hidden on `/messages*`; the lowest item of the dock rail at the inline-end; a click opens a panel with the conversation list and choosing a row opens a dock window; the badge is the Messages unread count; **owner exception to MASCOT.md §1: Pit appears inside the button** (the new `thinking` expression, a head crop at 52 px) and does not count toward "once per screen"; no ambient animation; the card shadow and `--brand-soft`, never solid `--brand`.
  - **D9, six reactions:** `like`, `laugh`, `wow`, `fire`, `celebrate`, `insight`. The first proposal was thumbs-up, heart, laugh, wow, fire, party; it **changed on purpose** because Like is a violet lucide heart, so `like` stays that heart, `love` is dropped (a red heart beside a violet one would be two hearts) and the sixth is a light bulb for a course where people share prompts.
  - **D10, owner exception to §7.3 "no emoji":** the five reaction glyphs only, as system emoji, in one file as escapes; no other emoji anywhere (a test enforces it).
  - **D11 to D13:** one reaction per person per post, a replacement keeps `created_at`, a tap on Like is `like` (or takes any reaction back), the picker opens by a 500 ms hold or hover and from the keyboard (ArrowUp, Menu, Shift+F10), and choosing the same reaction does nothing.
  - **D14 to D16, display:** the top 3 reactions as overlapping circles then the total (a likes-only post looks as before); the likers list shows each person's reaction and has tabs (built rule: tabs show only when 2 or more kinds have people); alerts stay one `like` type with its grouping, and the text says "reacted <glyph>", "reacted" or "liked" (§6.10).
  - **D17, D18, data and API:** one column `likes.reaction` (default `like`, a CHECK list; migration `0008_reactions`, backward compatible), `posts.like_count` stays the total, and `PUT posts/:id/like` takes an optional `{ reaction }` body (a client without a body still likes).
  - **D19 to D22:** posts only; glyphs in `shared/rules/reactions.ts` with names in i18n; the Hebrew term is "תגובות אימוג'י" ("תגובה" alone is a comment); the `like` alert preference keeps its key and is labelled "Likes and reactions on your posts".
  - **D23, deploy:** the owner runs `npm run db:migrate -- --remote` before the new code is deployed (the column must exist; old code keeps working with it). Done together with 0007 on 2026-12-16.
  - **As built, beyond the design:** own `post.counts` echoes are ignored only while this tab has a like in hand, so other tabs and devices of the same person update; `--dock-clearance` is the larger of 440 px (a window open) and 88 px plus 56 px per head; the base UI direction provider makes every tab list follow RTL arrows; the likers tab-row rule and the Hebrew wording are in §6.7.
- **2026-12-17: session limits** (owner request: "the session of a user won't last more than a day or a couple of hours unless he's connected/active; if he's not active in the app, log him out automatically"; the owner then set the app idle limit to 1 hour). §6.1 "Sessions" describes it. The server session expires after 24 hours unused and slides (Better Auth `expiresIn` 24 h, `updateAge` 1 h); the app signs out after 1 hour without activity, tracked in `localStorage` (`pp.lastActive`) so all tabs share it. A live socket closes at the expiry it saw when it connected; the client then reads the session and, for a session that was renewed, opens a new socket.

### 13.2 Decided by the spec author (owner may override)
- Email sign-in will be a **magic link** (no passwords). *(Superseded 2026-12-04: email + password, §13.1.)*
- The Friends tab includes your own posts.
- Fonts are self-hosted, with Heebo as the Hebrew companion to Archivo. *(Superseded 2026-12-07: Rubik covers both scripts, §7.2.)*
- The model field is free text with suggestions.
- Limits: caption 5,000, prompt/output 20,000, comment 2,000, bio 160. *(The image limits are back since 2026-12-11, §4; there are still no video limits, as videos are links.)*
- Images are downscaled on the device (2048 px; avatars 512 px). *(Superseded 2026-12-04: no uploads; then 2026-12-11: 1600 px, avatars 256 px, §4.)*
- Two latest comments show in the feed.
- Demo tools (Act as, Simulate activity, Reset) are visible in the deployed Phase 1 demo. *(Superseded 2026-12-04: local development only.)*
- `GITHUB_TOKEN` is required for the deployed app.
- Seed composition (§8.4).
- No OS notifications in Phase 1 (push is Phase 2, as agreed).
- The cut order and the "show progress early" option in §11. Neither is needed today. *(The deploy now runs after M3, 2026-12-04.)*
- **2026-12-04: proposed with the shared-database design and approved by the owner:**
  1. **Invite code at sign-up**, checked on the server (`INVITE_CODE`), so a found URL isn't enough to join. Rotated by changing the variable; an admin screen for it stays Phase 2.
  2. **Forgotten passwords:** no email service, so the admin resets a password from an admin-only screen and passes it on by hand. Self-service reset comes with an email service later.
  3. **Domain rules run on the server** (notifications and grouping, friend-request state machine, counters, cascades, permissions), behind the §8.3 interfaces. The pure rule functions live in `shared/rules/` so the server uses them and they stay unit-tested.
  4. **The browser keeps only local conveniences:** UI prefs and composer drafts. Dexie is dropped.
  5. **Demo tools** (Act as, Simulate activity, Reset demo data) are **local development only**, never against the shared database. Storage used and install help stay in Settings.
  6. **Offline:** the app shell opens offline; data screens show a clear "You're offline" state instead of stale data. No offline writes.
  7. **Deploy earlier:** the deploy moves to right after the core loop works (end of M3), with the owner's hosting and Neon accounts. *(Hosting: Render since 2026-12-11.)*
  8. **Admin:** the owner's own account becomes admin via `ADMIN_EMAILS`, checked at sign-up and sign-in. Seeded people never sign in (no passwords). *(Amended 2026-12-11: only once GitHub or Google has verified the email, see below.)*
  9. **Account removal is out for now.** If someone misbehaves, the admin deletes their posts and comments, resets their password and rotates the invite code. *(Amended 2026-12-10: the admin can also block them, §6.12.)*
  10. **The §8.5 proxy routes** (GitHub, link preview, embed check) **require a signed-in session**.
  11. **Database credentials are set in the hosting dashboard only**, never in git or in a local env file. *(Vercel Production-only scoping, until 2026-12-11; Render has no preview environments in this setup.)*

### 13.3 Left to the builder
- Exact folder layout.
- State-management details inside features.
- shadcn primitive library (current CLI default) and component internals.
- The dev bridge implementation for `api/`.
- Icon artwork within §7.
- Lint/format tooling details.
- Exact cache TTLs within the ranges above.
- Which real repos to seed (within the criteria in §8.4).
- Added 2026-12-04: the query layer (Drizzle, Kysely or plain SQL, subject to TypeScript 7), exact route shapes and pagination cursors, polling intervals and when to pause them, which seeded people form the welcome package and how many, password rules within the auth library's defaults (at least 8 characters), cache TTLs and rate-limit numbers.
