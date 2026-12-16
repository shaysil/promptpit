# Clean pass: the Community look with the Shelves home

| | |
|---|---|
| Status | Owner decision 2026-12-08; preview approved the same day. Folded into `docs/SPEC.md`. |
| Layout | Layout superseded by `NETWORK.md`; only the colour, block, type and shape rules remain authoritative. |
| Revises | `COMMUNITY-LOOK.md` (and `docs/archive/SHOW-AND-TELL.md`). Where they differ, this file wins. |
| Mockups | `docs/archive/clean-pass-shelves.html` (home desktop and phone, post page, full post cards) |
| Approved preview | `.verify/feed-preview.html` and screenshots in `.verify/clean-pass/` |
| Unchanged | Routes, query params, data, Rubik and DM Mono, the Ring P logo (`icons/`), violet #7C3AED, five-tab phone bar |

## 1. Colour: violet has one job

- Solid `--brand` fill only for the **one primary action** of a view, card, tile or list row (New post, Post, Open live app, Accept, Save) and for the unread badge. Never two solid violet buttons in one card or row.
- **Secondary buttons are neutral:** `--bg` fill, 1 px `--line-strong`, `--ink` text (View code, Decline, Add friend, Cancel). Text buttons and links stay `--brand-text`.
- The current user's avatar uses their own tint. There is no violet avatar.
- New token `--brand-line`: #DDD6FE light, #453A70 dark (border of the prompt block).
- Dark tints: butter #4A3F1C, sky #1E3550, mint #1D3F30, blush #4D2B24, with `--on-tint` #EDEDF0 in dark (8.9 to 10.7:1). Light tints and `--on-tint` #212121 stay.
- Checked pairs: ink on `--brand-soft` 14.68 light, 12.72 dark; `--brand-text` on `--brand-soft` 5.20 and 5.46; `--muted` on `--brand-soft` 4.68 and 6.30.

## 2. Prompt and output: two labelled blocks

- **Prompt block:** full width of its card, no indent, no tail. `--brand-soft` fill, 1 px `--brand-line`, 12 px radius, 14 px side padding.
  - Header row 44 px: "Prompt" (12/600, `--brand-text`), the model (12/500, `--muted`, one line, ellipsis), and at the inline-end a text button: lucide `Copy` + "Copy" (accessible name "Copy prompt"), changing to `Check` + "Copied" for 2 s.
  - Body: DM Mono 13/1.6, `--ink`, always LTR. A clamp never shows part of a line. A clamped preview drops blank lines.
- **Output block:** same shape on `--surface`, no border, label "Output" (12/600, `--muted`). Sanitized Markdown including tables (a table scrolls sideways inside the block). Never raw Markdown characters.
- No separate "dot + model name" line.

## 3. Shell

- **640 px and up:** one top bar: Ring P mark and wordmark, links Home, People, Alerts (unread badge), then at the inline-end a primary **New post** button and the user's avatar (to Profile). No left nav, icon rail or right rail. Content centred, max 1184 px.
- **Phone:** top bar with mark and wordmark only; the five-tab bar. The Profile tab shows the user's avatar at 28 px. The Post tab opens the composer.
- No composer card at any width. Friend requests and cohort suggestions leave the home screen (they stay on People and in Alerts).
- Tapping Home (or the Feed tab) while on home scrolls to the top.

## 4. Home (`/`)

- First row: Everyone and Friends underlined tabs, and the filter All, Prompts, Projects: three chips from 640 px (current one filled `--ink`), one pill with a menu on phones.
- `filter=all` shows three shelves; an empty shelf is hidden.
  1. **Live this week:** large tiles. Desktop (≥1024): one row of 3. Narrower: a sideways row, up to 10 (tiles 264 px). "View all" → `filter=projects`.
  2. **New prompts:** prompt cards. Desktop: the 3 newest. Narrower: a sideways row of up to 6, 316 px wide. "View all" → `filter=prompts`.
  3. **Latest posts:** compact rows, newest first, excluding the posts shown in New prompts. One card; two columns from 760 px (left to right, then down), one column below. Loads 10 at a time; the "New posts" pill sits above it.
- `filter=prompts`: grid of prompt cards. `filter=projects`: grid of large tiles. Columns: 1 below 640, 2 from 640, 3 from 1024. Newest first, loading on scroll.
- On a 390 × 844 phone the first shelf heading starts no lower than 120 px.
- 640–1023 px follows the approved preview (the brief names only desktop and phone).

## 5. Three forms of a post, and the post page

- **Large tile** (a project): the repo's tint (`tintFor`), `--on-tint` text, 16 px radius, no shadow. GitHub logo + `owner/name` (DM Mono 13), short name (24/800), description (14, two lines), "by <first name>", primary **Open live app**; with no live URL, a secondary **View code**.
- **Prompt card:** white card with the prompt block (5 lines on desktop, 3 in the phone shelf, no "Show full prompt"), caption (two lines), footer under a 1 px line: avatar 28, name, relative time, like and comment buttons with counts. Copy works in place; the card opens the post page.
- **Compact row:** avatar 36; name (14/600) with a short time at the end (12); caption on one line; one DM Mono line (start of the prompt, repo name, or link host); type chip (Prompt on `--brand-soft`; Project, Note, Link, Video neutral) and small like and comment counts. The row opens the post page.
- **Post page** (`/p/:postId`): a Back link, then the full card, max 720 px: header, caption, the whole prompt (no clamp), output, repo card, video, actions row, every comment, comment field. (Where the mockup's fourth figure shows a clamp or "View all", this text wins.)
  - "More" menu only when the viewer has an action in it.
  - Repo card: the cover is the GitHub logo, not initials; meta items wrap whole (the star never splits from its number); View code (secondary), Open live app (primary).
  - Video before play: the stored preview image when there is one, the title when there is one (else "<Provider> video"), the provider logo and a play button. Never a bare black box.
  - Actions row: lucide `Heart` and `MessageCircle`; no stacked liker avatars; likers line "X likes this" / "X and N others like this" with real plural forms in both languages; it may wrap to two lines and never cuts a name.
- Everywhere: hide a count of 0. Projects never look like people (no circles, no initials).
- **Profile:** Live apps use large tiles; the posts list uses compact rows.

## 6. Type scale (the only sizes)

| Role | Size / weight |
|---|---|
| Wordmark, page titles, profile name, tile title | 24 / 800, -0.025em |
| Shelf headings, screen title in a bar | 18 / 600 |
| Body, captions, comments, inputs | 16 / 400, line-height 1.5 |
| Names in a post header | 16 / 600 |
| Buttons, tabs, chips, names in rows and card footers | 14 / 600 (inactive 500) |
| Meta: time, repo meta, likers line, row captions | 14 / 400 |
| Small: block labels, type chips, tab-bar labels, badges | 12 / 500 or 600 |
| Prompt and code | DM Mono 13 / 400, 1.6 |

Avatars smaller than 28 px show no initials.

## 7. Shape, icons, interaction, direction

- Three radii: **pill** (buttons, tabs, chips), **16 px** (cards, tiles, dialogs, sheets), **12 px** (everything inside a card, inputs). Avatars round.
- lucide icons only (brand logos from simple-icons). No emoji, no text arrows.
- Every button and link has a hit area of at least 44 × 44 px (a Playwright check on home at 390 px measures it).
- **Direction of user text:** a pure rule in `shared/rules/`: count Hebrew and Latin letters in the first 200 characters; more Hebrew → `rtl`, more Latin → `ltr`, tie or none → the UI direction. Rendered captions, comments, bios and outputs set `dir` from it. Inputs keep `dir="auto"` while typing. Test case: `"No date" במקום לנחש, זה השינוי הכי חכם פה` → `rtl`.
