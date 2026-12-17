# Network layout: the clean pass with a professional-network feed

| | |
|---|---|
| Status | Owner decision 2026-12-09, from the "D2" mockups. Folded into `docs/SPEC.md`. This file wins over SPEC §6 and §7 and over `CLEAN-PASS.md` where they differ. |
| Revises | `CLEAN-PASS.md` (the Shelves home and the three post forms). Everything in it that this file does not change still applies. |
| Mockups | `docs/design/network.html` (home desktop light and dark, phone, phone in Hebrew, profile) |
| Unchanged | **All colour tokens, both themes** (`src/design/tokens.css`), the three radii (pill, 16, 12), the card and dialog shadows, Rubik and DM Mono, the type scale, the **Ring P logo and icons** (`docs/design/icons/`, `public/`), lucide icons and simple-icons brand logos, routes, query params, data, the seven-tab phone bar, the prompt and output blocks, the direction rule |

## 1. The idea

A calm professional-network layout (profile summary, one feed of full posts, a side column), made for sharing code: every post is one card, the prompt is the highlighted block, a repo reads as a project, and every card ends with the same large action bar. Violet keeps its one job from the clean pass.

## 2. Shell

- **Top bar from 640 px:** the Ring P mark and wordmark at the inline-start; at the inline-end the **same seven items as the phone tab bar: Feed, People, Messages, Market, Post, Alerts, Profile** (RC-spec §1, MK-spec §6). Each item is a lucide icon (22) over a label (12), at least 60 × 60 px below 768 px (seven items must fit a 640 px bar) and 76 × 60 px from 768 px. Active: `--brand-text`, weight 600, a 2 px `--brand-mark` bar at the bottom. Alerts and Messages carry the unread badge; Profile shows the user's avatar (28). Post opens the composer dialog. No separate New post button. **Profile is a menu button** (owner decision 2026-12-10), not a link, with the same look and active state: **My profile**, **Settings**, **Sign out** (lucide user, settings and log-out icons; the arrow flips in RTL), items at least 44 px high, neutral (no solid violet). It opens downward from the top bar and upward from the phone tab bar, aligned to the item's inline-end and kept inside the screen. No history entry; it closes with the page (Back).
- **1120 px and up:** three columns centred in max 1176 px (24 px padding and gaps): profile summary (232 px), feed (up to 560 px), side column (288 px).
- **640 to 1119 px:** one centred column (max 560 px). The profile summary and the side column are hidden; Live this week shows as the one-line row from the phone, under the composer card.
- **Under 640 px:** a top bar with the mark and wordmark only, and the seven-tab bar (seven equal columns, 44 px targets, 11 px labels: MK-spec §6).

## 3. Home (`/`)

Top to bottom in the feed column:

1. **Composer card** (from 640 px): the user's avatar (48) and a 48 px pill "Share a prompt or a project" (opens the composer), then five equal shortcuts, each a 28 px tinted square with an icon plus a label: **Prompt** (`--brand-soft`, lucide `Terminal` in `--brand-text`) → `type=prompt`; **Repo** (sky tint, GitHub logo in `--on-tint`) → `type=link`; **Video** (blush tint, lucide `Video` in `--on-tint`) → `type=video`; **Image** (mint tint, lucide `Image`) → `type=image`; **Code** (butter tint, lucide `CodeXml`) → `type=code`. The composer's type switcher has six pills (Text, Image, Video, Link, Prompt, Code) in the same tints.
2. **Phone only:** the first row is the tabs and filter, then the **Live this week row** (56 px): a 32 px `--brand-soft` circle with `Play` in `--brand-text`, "N apps went live this week", `ChevronRight`. It opens `filter=projects` and is hidden when there are none.
3. **Tabs and filter:** Everyone and Friends underlined tabs; at the inline-end one text button "All posts" with `ChevronDown` that opens a menu: All posts, Prompts, Projects (the existing `filter` param).
4. **"N new posts" pill:** only when the poll finds new posts. Primary violet pill, `ArrowUp` + "3 new posts", centred above the first post, `--card-shadow`. It scrolls to the top and shows them.
5. **Posts:** one post card each (§4), newest first, 12 px apart (8 px on phones), loading 10 at a time with skeleton cards. `filter=prompts` and `filter=projects` show the same list filtered.

## 4. The post card (one form everywhere)

- **Card:** `--bg`, 1 px `--line`, 16 px radius, `--card-shadow`. On phones the card is full-bleed: no radius, no side borders, 1 px `--line` top and bottom.
- **Header:** avatar 48; name (16/600, link to the profile); meta (14, `--muted`) "Shared a prompt, 5 h ago", by type: a prompt, a project (link post with a GitHub repo), a link, a video, a thought (text). Edited marker as before. The "more" button (`Ellipsis`) for every signed-in viewer: its menu always has **Send in a message** (`Send`), and Edit and Delete where the viewer may.
- **Caption:** 16/400, direction from `textDirection()`.
- **Body by type:**
  - **Prompt:** the prompt block from the clean pass (`--brand-soft`, 1 px `--brand-line`, 12 px radius, 12 by 14 padding). Header row: "Prompt" (12/600, `--brand-text`) and the model (12/500, `--muted`). **Copy moves to the action bar**, so the block has no button. Body DM Mono 13/1.6, LTR. In the feed: clamp 6 lines (4 on phones) with a "Show full prompt" text button that expands in place, shown only when something is hidden. Output, if any: the output block below, clamped to 4 lines with "Show more".
  - **Repo on a prompt post:** a one-line attachment box (1 px `--line`, 12 px radius): the GitHub logo on a 40 px `--surface` square, `owner/name` (DM Mono 13) and the description (14, `--muted`, one line); this part opens the code viewer. At the inline-end a primary pill **Open app** (`Play`) when there is a live URL, otherwise a secondary **View code**.
  - **Project** (link post with a GitHub repo): the project card. A preview band (112 px; 96 on the profile) in the repo's tint from `tintFor`, with the GitHub logo, the short name (24/800) and `owner/name` (DM Mono 13) in `--on-tint`; then the description (14, two lines), the meta row (language with a 10 px colour dot, `Star` + stars, last update; items wrap whole), and **View code** (secondary, `CodeXml`) and **Open live app** (primary, `Play`, only with a live URL).
  - **Code:** a code block on `--bg` with a 1 px `--line` border and a 12 px radius, DM Mono 13/1.6, `dir="ltr"`, never mirrored, no wrapping (sideways scroll), Shiki colours when the language is known; header row with the language. Feed clamp 12 lines (8 on phones) with a "Show all code" text button; the source URL is a one-line attachment like the repo attachment (**Open on GitHub**, secondary).
  - **Market chip (listed posts):** above the body a 32 px pill on `--surface` with lucide `Store` and "In the market" (`--muted`, opens the post page), then the listing's title (16/600, `textDirection`). The author's unlisted post shows "Not in the market" without a link.
  - **Video, link, text:** as in the clean pass (video preview never a black box; link preview card with 12 px radius; text is the caption only).
- **Counts row** (44 px, hidden when there are no reactions and no comments): at the inline-start up to three overlapping 20 px circles (each 6 px over the one before, a 2 px ring in the card colour): the `like` circle is `--brand` with a filled white `Heart`, every other reaction a `--bg` circle with its emoji at 12 px (the one place emoji are allowed, SPEC §7.3); a post with only likes shows the single heart circle as before. Then the likers ("Sofia Alvarez", "Maya Rosen and 1 other", real plurals; accessible name "… like this", or "… reacted to this" when a non-like reaction is present), which opens the likers list. At the inline-end "1 comment" / "N comments", which opens the post page.
- **Action bar:** a 1 px `--line` on top, inset 8 px from the card edges; equal-width 44 px buttons with a 20 px icon and a 14/600 `--muted` label: **Like** (`Heart`; liked: filled, `--brand-text`, `aria-pressed`; holding it, or ArrowUp, opens the reaction picker: a rounded 6-button popover above Like, each button at least 44 px, `--bg` with a 1 px `--line` border and the card shadow; the chosen reaction shows its emoji and name in place of the heart), **Comment** (`MessageCircle`; opens the post page with the comment field focused), and on prompt posts **Copy prompt**, on Code posts **Copy code** (`Copy`, then `Check` + "Copied" for 2 s). On the page of a listed post the market panel's primary button replaces Copy.
- No comments inside feed cards; they live on the post page.

## 5. Side columns (1120 px and up)

- **Profile summary** (inline-start): a 56 px `--brand-soft` band, the avatar (64) with a 3 px `--bg` ring overlapping it, name (18/600, link to the profile), handle (DM Mono 13, `--muted`), bio (14), then under a 1 px `--line` three 40 px rows: Prompts, Projects, Friends, with the count in `--brand-text` 600. Each row opens that part of the user's profile.
- **Live this week** (inline-end, first): up to 3 rows (56 px): a 40 px square in the repo's tint with `Play` in `--on-tint`, the short repo name (DM Mono 13), "by <first name>" (12/500, `--muted`), `ChevronRight`. A row opens the live-app viewer. "All projects" (text link) opens `filter=projects`. Same data rule as before (last 7 days, one per repo). Hidden when empty.
- **Popular in the market** (inline-end, under Live this week): up to 3 rows (56 px): a 40 px tinted square with lucide `Store` in `--on-tint`, the listing title (14/600, one line, `textDirection`), "by <first name>" and a `Star` with the average, or "New · 2 ratings" under 3 ratings (12/500, `--muted`). "See the market" opens `/market?sort=saved`. Hidden when there are no listings.
- **People in your cohort** (inline-end, third): up to 3 members who are not friends and have no pending request: avatar 44, name (14/600), handle (DM Mono 13), and a secondary pill **Add friend** (`UserPlus`, 32 px inside a 44 px hit area). "See everyone" opens People. Hidden when empty.
- Card headings in the side columns are 16/600.

## 5b. Market (`/market`, MK-spec §5)

- One centred column. A search field (48 px, `type=search`), category chips (pills, sideways scroll on phones), a text button with a chevron for the sort (Relevance only while searching, Newest, Most saved, Most used, Top rated), and underlined tabs **All / Saved / My listings**.
- **Listing card** (the post card's shell: 16 px radius, `--card-shadow`; full-bleed on phones): type icon and category, title (16/600, `textDirection`), tag pills (`--surface`, open `/market?tag=`), a 3-line preview in DM Mono 13 (LTR, `--surface` block) or the repo line, the author, then `Star` + average or "New" + count, saves, used, and a secondary **Save** (`Bookmark`, `aria-pressed`). No screenshots.
- **Listing page** (`/p/:postId`): a **market panel** (1 px `--line`, 12 px radius) above the body with title, category, tags, rating, saves, used, a secondary Save and the one primary button (Copy prompt, Copy code, Use this template or Open on GitHub); usage notes under the body; tabs **Comments | Reviews** below (review rows: avatar 32, name, `Star` row, text, "edited"; the rating form on top; five stars in a radio group that stays left to right in Hebrew).
- Empty states use Pit (`wave`, `rest`).

## 6. Profile (`/u/:handle`)

- One centred column (max 760 px of content).
- **Header card:** a 112 px `--brand-soft` band, the avatar (112) with a 4 px `--bg` ring overlapping it, name (24/800), handle (DM Mono 13), bio (16, `textDirection`), counts inline (number 14/600 `--ink` + label 14 `--muted`: prompts, projects, friends; links), and at the inline-end the friend action from §6.8 (Add friend primary; pending and friends states secondary). On the user's own profile: **Edit profile** (secondary, to Settings).
- Underlined tabs **Posts** and **Friends** (48 px) at the bottom of the header card.
- **Posts tab:** a **Projects** card (project cards in a grid, 2 columns from 640 px, hidden when none; this replaces "Live apps"), then the user's posts as post cards.

## 7. Post page, People, Alerts

- **Post page:** a Back link, then one post card up to 720 px: the whole prompt and output (no clamp), and every comment (avatar 32, `--surface` bubble with a 12 px radius, name 14/600, text 16) with the comment field (48 px).
- **People and Alerts:** unchanged in content; their rows and cards follow §4 and §5 (People rows like the cohort rows, wider). A friend's People card, profile header and likers row also have a neutral **Message** button (`MessageCircle`, secondary) beside the friend button; nobody else has one (RC-spec §1).
- **Messages and the dock (SPEC §6.14, RC-spec §2 to §4):** conversation rows are 68 px minimum, avatar (a group shows two overlapped), name 14 (600 unread, 400 read), a one-line preview 14/400 `--muted`, the time at the inline-end; an unread row is bold with a 10 px `--brand-mark` dot (no count), a muted unread row is bold with the muted icon and no dot. A thread has the other person's messages at the inline-start in a `--surface` bubble and your own at the inline-end in `--brand-soft`, both `rounded-panel` (12 px) with no shadow; the name shows in groups; a chat code block is plain monospace on `--bg` with a 1 px `--line` border (12 px radius), LTR, never mirrored, collapsed after 12 lines. The online dot is `--success` with a 2 px ring in the surface colour (12 px by default, 16 px on the 76 and 112 px avatars). The **chat dock** exists from 1120 px only: windows about 328 × 440, `--bg` with a 1 px `--line` border and the card shadow, square at the bottom and 16 px at the top, three side by side at the inline-end of the viewport, older chats as 48 px avatar heads stacked beside them; the Messages item of the top bar opens a 320 px popover of the same rows instead of navigating. The thread header has Minimize, Open full page and Close as ghost icon buttons. The dock's own chrome (heads, header buttons) is neutral; in each window the composer's Send is the one violet action. **The chat bubble** (UX-spec §6, owner request 2026-12-16) is the lowest item of the dock's rail at the inline-end bottom corner: a 56 px circle, `--brand-soft` fill, 1 px `--brand-line` border, the card shadow, holding Pit thinking (head crop, 52 px; owner exception, MASCOT.md §1) with the unread badge (`--brand`, 18 px, "99+") at its top inline-end corner; no motion at rest, hover and press change only the fill. It opens a non-modal 320 px panel above it with the same "Recent chats" rows as the top-bar popover and "See all in Messages"; a row opens a dock window. Heads stack above the bubble and windows stand at its inline-start; from 1120 px, hidden on `/messages*`.

## 8. What goes away

The Shelves home (Live this week tiles, New prompts shelf, Latest posts rows), large tiles, prompt cards, compact rows, the filter chips, the top-bar New post button and the copy button inside the prompt block. Remove the components that only they use once nothing imports them.

## 9. Contrast

No colour token changes, so the checked pairs from `CLEAN-PASS.md` and `COMMUNITY-LOOK.md` hold. New pairs in this layout: white heart on `--brand` 5.70:1; `--on-tint` on every tint at least 8.9:1 in both themes; `--muted` on `--bg` 5.13:1 light, 7.19:1 dark. Language dots are GitHub's language colours (data, like the GitHub logo), always next to the language name.
