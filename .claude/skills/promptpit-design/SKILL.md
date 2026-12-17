---
name: promptpit-design
description: Use for ANY task that adds or changes how PromptPit looks or is laid out: screens, components, styling, colours, spacing, type, icons, the shell, top bar or tab bar, the home feed, the composer card, post cards, prompt and output blocks, repo attachments and project cards, the profile summary and side columns, People, Alerts, Settings, profile editing, onboarding, avatars, buttons, forms, dialogs, copy that affects layout, light/dark themes, and English/Hebrew (RTL) behaviour. Also use before reviewing or verifying UI work. It holds the approved design (the "network layout" on the clean-pass colours) and how to build and check a screen against it.
---

# PromptPit design

The approved design is the **network layout** (owner decision 2026-12-09): a calm professional-network feed (profile summary, one feed of full post cards, a side column) built for sharing code, on the **unchanged colours, logo and icons of the clean pass** (one violet accent on white cards). It replaced the Shelves home of the clean pass, so ignore any trace of it (shelves, large tiles, prompt cards, compact rows, filter chips, a New post button in the top bar, a copy button inside the prompt block; their components are deleted) and of older looks (vermilion, yellow, Archivo, bubbles with tails, floating New post button, icon rail, story circles).

## Where the truth lives (read in this order when a detail matters)

1. `docs/design/NETWORK.md`: layout, post card and side columns (wins over everything below, except that SIGN-IN.md wins for the `/welcome` pages and MASCOT.md for Pit).
2. `docs/design/network.html`: mockups (home desktop light and dark, phone, phone in Hebrew, profile). Open it in a browser to compare.
3. `docs/design/CLEAN-PASS.md`: colour rules, prompt and output blocks, type scale, shape, direction rule (everything NETWORK.md keeps).
4. `docs/design/COMMUNITY-LOOK.md`: the tokens both keep.
5. `docs/SPEC.md` §6.1, §6.2, §6.3, §6.4.3, §6.5.3, §6.9, §7, §9. NETWORK.md wins where they differ.
6. `docs/design/SIGN-IN.md` (with mockups `docs/design/sign-in.html`): the sign-in pages and Pit (owner decision 2026-12-10); it wins for `/welcome` and `/welcome/create`.
7. `docs/design/MASCOT.md` (with mockups `docs/design/pit-in-app.html`): Pit in the app, its expressions, the empty and problem states, the new-member card and the loading screen (owner decision 2026-12-10); it wins for Pit wherever it appears.
8. `src/design/tokens.css`: the real values. Never trust a number in this skill over the file.

If the skill and the docs disagree, the docs win, and the skill should be corrected.

## The look in one paragraph

Light grey page (`--page`), white cards (`--bg`) with a 1 px `--line` border, a 16 px radius and the card shadow. Rubik for UI text (English and Hebrew), DM Mono for prompts, code, handles, repo names and URLs. Ink text, muted grey secondary text. Violet only for the **one primary action** of a view, card or row, and for the prompt block's tint. People and repos get a soft tint from `tintFor` (butter, sky, mint, blush). Round avatars. Pills for buttons and the tab underline for tabs. lucide icons; the Ring P logo.

## Keep these exactly (owner: "keep the colours and logos / icons")

- **Colours:** only the tokens in `src/design/tokens.css`, both themes, as they are. No new colours, no changed values, no hex in `.tsx` outside `src/design/` and `src/app/dev/`. The one documented exception is GitHub's language colours for the 10 px dot beside a language name; keep that map in `src/design/`.
- **Logo:** the Ring P mark (`src/components/LogoMark.tsx`) and the files in `docs/design/icons/` and `public/` (favicon, app icons). Never redraw, recolour or mirror them.
- **Icons:** lucide only, 2 px stroke; brand logos from simple-icons (GitHub through `src/components/GitHubLogo.tsx`; YouTube and Vimeo in the video embed). No emoji, no text arrows. Direction icons (chevrons, back) flip in RTL; the logo, media controls, code and prompts never mirror.
- **Fonts and sizes:** Rubik and DM Mono, the type roles below, the three radii, the existing shadows.

## Colour rules

- **Solid `--brand` fill: the one primary action** of a view/card/row (Post, Open live app, Open app, Accept, Save, the "N new posts" pill) **and the unread badge.** Never two solid violet buttons in one card or row.
- **Secondary buttons are neutral:** `--bg` fill, 1 px `--line-strong`, `--ink` text (View code, Add friend, Decline, Edit profile, Cancel).
- Violet as **text or icon** is `--brand-text` (links, text buttons, active tab and nav, liked heart, counts in the profile summary). Violet for **non-text marks** (tab and nav underline, switch, unread dot in Alerts) is `--brand-mark`.
- **Prompt block:** `--brand-soft` fill, 1 px `--brand-line`. **Output block:** `--surface`, no border. **Profile bands:** `--brand-soft`.
- Composer shortcuts: Prompt on `--brand-soft` with a `--brand-text` icon; Repo on the sky tint, Video on the blush tint, Image on mint and Code on butter with `--on-tint` icons.
- The current user's avatar uses their own tint like everyone else (no violet avatar).
- Destructive: `--danger` as text or outline, never filled, behind the confirm dialog.
- Every text/background pair keeps WCAG AA (4.5:1 text, 3:1 marks). Contrast tests live in `scripts/design-tokens.test.ts`; add pairs there.
- No gradients, no pure black, no ALL-CAPS labels, no "→" in buttons.

## Type scale (the only sizes)

| Role (class) | Size / weight | Used for |
|---|---|---|
| `text-title` | 24 / 800, -0.025em | wordmark, page titles, profile name, project card name |
| `text-heading` | 18 / 600 | profile summary name, bar screen title |
| `text-body` | 16 / 400, line-height 1.5 | captions, comments, bios, inputs, composer pill |
| `text-name` | 16 / 600 | names in a post header, side-column card headings |
| `text-label` | 14 / 600 (inactive 500) | buttons, action bar, tabs, names in rows |
| `text-meta` | 14 / 400 | post meta, counts row, repo meta, descriptions |
| `text-small` | 12 / 500 or 600 | block labels, model name, top-bar item labels, badges, "by <name>" |
| `text-tab` | 11 / 500 | the phone tab bar's labels only (seven tabs in 390 px) |
| `text-code` | DM Mono 13 / 400, 1.6 | prompts, code, handles, repo names |

Inputs are 16 px (no iOS zoom). Avatars under 28 px show no initials. Never use `text-[Npx]`.

## Shape, depth, targets

- **Three radii only:** pill (buttons, the composer pill, badges), 16 px (`rounded-card`: cards, dialogs, sheets), 12 px (`rounded-panel`: everything inside a card: prompt, output, attachment, project card, tint squares, inputs, comment bubbles). Avatars are round. On phones post cards are full-bleed (no radius).
- Shadows only on white cards (`--card-shadow`; not on full-bleed phone cards), the "N new posts" pill, the phone tab bar and dialogs.
- **Every button and link has a hit area of at least 44 × 44 px** (small pills use the shared `hit-area` utility).

## Layout

- **Shell** (`src/app/layouts/`: `AppLayout`, `TopBar`, `BottomNav`, `NavItem`, `nav-config.ts`, `PostButton`, `ProfileMenu`): from 640 px a 60 px top bar with the logo at the inline-start and the **same seven items as the phone tab bar** at the inline-end (Feed, People, Messages with badge, Market, Post, Alerts with badge, Profile with avatar 28): icon 22 over label 12, at least 60 × 60 below 768 px and 76 × 60 from 768 px, active `--brand-text` + 2 px `--brand-mark` bar. `NAV_ITEMS` in `nav-config.ts` is the one list for both bars. Post is a button that opens the composer dialog (`PostButton`); on phones it links to `/compose`. **Profile is a menu button** (My profile, Settings, Sign out; owner decision 2026-12-10): same look and active state, opens downward from the top bar and upward from the tab bar, items 44 px, `ProfileMenu.tsx`. No New post button. Under 640 px: a 52 px logo-only top bar and the 64 px seven-tab bar (active tab `--nav-on`, 11 px `text-tab` labels).
- **Nav badge:** the Alerts badge (brand fill, 18 px) shows the real count up to 99 and then "99+"; the accessible name keeps the real number. (The code, `src/app/layouts/NavItem.tsx`, caps at "99+".)
- **Widths:** `AppLayout` and `useBreakpoint`. Home, ≥ 1120 px: three columns in max 1176 (profile summary 232, feed up to 560, side column 288, 24 px gaps; the route's `handle.columns/start/end` fills the sides). Home, 640–1119 px: one centred column (max 560), side columns hidden, Live this week as the one-line row. Other pages: one centred column, 760 px (People, Alerts, Profile), 560 px (Settings), 720 px (post page). Under 640 px the phone layout: 10 px page gutter, and cards go full-bleed past it (`BLEED` in `src/features/profile/styles.ts`: no radius, no side borders, no shadow).
- **Home feed column** (`src/features/feed/`: `HomePage`, `ComposerCard`, `FeedControls`, `LiveRow`, `NewMemberCard`, `PostFeed`, `FeedParts`): from 640 px, composer card (avatar, "Share a prompt or a project" pill, five shortcuts: Prompt, Repo, Video, Image, Code) → new-member card (only with no posts, only below 1120 px; from 1120 px it is in the side column) → Live this week row (below 1120 px) → Everyone/Friends tabs with the "All posts" menu (All posts, Prompts, Projects; `FeedControls`) → "N new posts" pill when there are new posts → post cards, 10 at a time. On phones there is no composer card: tabs, Live this week row, new-member card, then the cards (Post is in the tab bar).
- **Post card (the only form**, `src/features/post-card/PostCardView.tsx`, data in `PostCard.tsx`**):** header (avatar 48, name, "Shared a prompt, 5 h ago", "more" for every signed-in viewer: Send in a message always, Edit and Delete where allowed), caption, body by type (prompt block, clamped 6 lines / 4 on phones with "Show full prompt" only when clamped; repo attachment box (`github/RepoAttachment`); project card with tint preview band (`github/RepoCard`); code block (`CodeBlock`, LTR, clamp 12 / 8 lines, "Show all code"); video; link; text), a `MarketChip` ("In the market" and the title) above the body of a listed post, counts row (up to 3 overlapping reaction circles, `ReactionStack` (the `like` circle is the violet heart, others carry their emoji), then the likers line and "N comments"; hidden when both are zero), action bar (`ActionBar.tsx`: Like, Comment, and Copy prompt on prompt posts or Copy code on Code posts; equal width, 44 px). No comments inside feed cards.
- **Side columns** (`ProfileSummary`, `SideColumn`, `NewMemberCard`): profile summary (56 px band, avatar 64, name, handle, bio, Prompts / Projects / Friends rows with counts); the side column holds the new-member card (no posts yet), Live this week (up to 3 rows, "All projects"), Popular in the market (`PopularMarket`, up to 3 rows, "New · 2 ratings" under 3 ratings, "See the market" → `/market?sort=saved`) and People in your cohort (up to 3, Add friend, "See everyone"). Each card hidden when empty, and so is the column. **The profile summary shows 0 counts** (a 0 is a real answer there); it only waits for the number to be known.
- **Reactions** (SPEC §6.7): Like is a heart; a tap likes, a 500 ms hold or hover, or ArrowUp, opens `ReactionPicker` (six `menuitemradio` buttons, 44 px each; glyphs only through `ReactionGlyph` and `shared/rules/reactions.ts`, never an emoji literal; the emoji exception is the five glyphs only). The likers dialog has tabs only when 2 or more kinds exist.
- **Messages and the dock** (`src/features/messages/`, `src/features/chat-dock/`; SPEC §6.14, `docs/design/NETWORK.md` §7): the **chat bubble** (`ChatBubble`, 56 px, `--brand-soft`, Pit thinking head crop, unread badge, from 1120 px) is the lowest item of the dock rail and opens the shared `DockListPanel`; conversation rows with a 10 px `--brand-mark` unread dot (muted: bold, no dot) and a `PresenceDot` (`--success`, ringed) on direct rows; bubbles are `rounded-panel`, own at the inline-end on `--brand-soft`, others on `--surface`, with `dir` from `textDirection`; code blocks are LTR monospace and never mirror (no Shiki in chat). The dock (`ChatDock`, from 1120 px via `useThreeColumns()`, hidden on `/messages*`) shows up to 3 windows (about 328 × 440, `role="dialog"`, `aria-modal="false"`) and heads; the Messages item opens `MessagesPopover` there. A Message button is neutral and opens a window through `useOpenChat()`, never `navigate` directly. Read-only footers replace the composer; the info screen is a child route of the thread.
- **Profile** (`src/features/profile/`: `ProfileHeader`, `ProfilePosts`, `ProfileFriends`): one column, 760 px. Header card (112 px band, avatar 112, name, handle, bio, GitHub and website links, inline counts, friend action, or Edit profile and Settings on your own, Posts/Friends tabs with `--brand-mark` underline), then on Posts the Projects card (`RepoCard compact`, 2 columns from 640 px) and the post cards; on Friends a grid of `PersonCard`s (2 columns from 640 px). **The header's counts hide a 0.**
- **Post page** (`post-detail/`): Back link, one post card up to 720 px, nothing clamped, every comment, comment field. A listed post adds the market panel above the body (its primary button replaces Copy; one `--brand` per view), usage notes, and tabs Comments | Reviews.
- **Market** (`src/features/market/`, `/market`; NETWORK.md §5b): search, `CategoryChips`, `SortMenu`, tabs All / Saved / My listings, `ListingCard` (secondary Save, tag pills, 3-line LTR preview, no images), Pit empty states; `RatingStars` / `StarInput` (a radio group that never mirrors; Right and Up add a star in Hebrew too); `ListingDialog` (`?view=listing&post=<id>`). Market strings are lazy (`market.en.json`).
- **People** (`src/features/people/`): 760 px column. Requests waiting for an answer first (`RequestsList`), then a search field and the cohort, each person a `PersonCard` (avatar 44, name, handle, bio, `FriendButton quiet` at the inline-end, or under the text when narrow, with a neutral `MessageButton` beside it for a friend (also on the profile header and the likers row); the whole card opens the profile).
- **Alerts** (`src/features/alerts/`): 760 px column. "Mark all as read" text button beside the title; sections New and Earlier; each row an `AlertItem` card: one avatar, or two overlapping for a group, the sentence (the whole card is its link), time, an optional quoted comment, and Accept/Decline on a pending request. Unread rows use the `--unread` fill and a 10 px dot in `--brand-mark` (never `--brand`: dark `--brand` is under 3:1 there).
- Projects never look like people: no circles or initials for repos. Hide a count of 0 except in the profile summary (above). Tapping Feed on `/` scrolls to the top.

## Settings, profile editing, onboarding, composer

- **Settings** (`src/features/settings/`; NETWORK.md §2, SPEC §6.11): one column of white cards, 560 px, each a `SettingsSection` (`sections/`: name 16/600, optional hint, then the content). Sections are anchors (`#profile #language #theme #alerts #install #account #accounts`); `useSectionAnchor` scrolls to the hash and moves focus to the section's heading, and keeps it in view while the cards above load. The Alerts switches update optimistically (the switch turns at once, a failure shows a toast and the cache rolls back). Admin-only card is mounted by role.
- **Profile editing:** `src/features/profile/ProfileFields.tsx` is the one set of fields (name, handle, bio, GitHub username, website); `ProfileEditForm` (Settings, `#profile`) and the onboarding page both use it and own their values and submit. Do not copy a field into a screen.
- **Onboarding** (`/onboarding`, `OnboardingPage`): sits in `AuthLayout`: a solid card (`--bg`, 1 px `--line`; not the frosted one) on the `--brand-soft` page (480 px at most), with `SignInHeader` (app icon, ordinary `text-title`; the display title is for the sign-in pages only) and `ProfileFields` (handle, bio, GitHub; no name or website) and a language choice. **No Pit** (MASCOT.md). `/welcome` pages use `SignInLayout` instead.
- **Composer** (`src/features/composer/`): `TypeSwitcher` is a row of six pills (Text, Image, Video, Link, Prompt, Code), each a 28 px tinted icon square (Prompt `--brand-soft`, Link sky, Video blush, Image mint, Code butter, Text `--bg` with a `--line-strong` border) plus the name; the current one has an ink border with a 1 px inner ink ring and `--surface` fill, so Post stays the one violet button. On phones `/compose` (`ComposerPage`) is a full-bleed white page with its own Close and Post pinned to the bottom, no top bar or tab bar; from 640 px `ComposerDialog` (a dialog, 560 px) opens over the current page, and a direct load of `/compose` redirects to home with the dialog open. Both render the same `Composer` form.

## Sign-in pages and Pit

- Rules: docs/design/SIGN-IN.md; mockups: docs/design/sign-in.html.
- /welcome and /welcome/create only: --brand-soft page, frosted card (--bg at 72% with a 24 px blur),
  display title 36/800 (30 under 640 px; the only size outside the scale), Pit walking on the other side with confetti.
- Provider buttons sit below the submit, side by side: logo + brand name, accessible name "Continue with ...".
- Pit (src/design/Mascot.tsx, source docs/design/mascot/pit-themed.svg): token colours, never mirrored,
  decorative (aria-hidden) on these pages, no extras under 200 px.

## Pit in the app

- Rules: docs/design/MASCOT.md; mockups: docs/design/pit-in-app.html.
- Pit only where a screen would otherwise be empty or something went wrong, plus the new-member card on
  home. Never in the feed, post cards, dialogs, toasts or forms; never twice on a screen; skeletons while
  pages and lists load. **One owner exception (2026-12-16):** Pit thinking inside the chat bubble button
  (`src/features/chat-dock/ChatBubble.tsx`), which does not count toward "never twice".
- <Mascot expression="wave-card|wave|rest|offline|error|lost|thinking|walk" size={...} crop="head"? />, aria-hidden, never mirrored (`crop="head"` is the bubble's square head crop).
- Pit walks on the app-start loading screen (MASCOT.md section 5, after 400 ms) and on the sign-in pages (owner
  decision 2026-12-11, `walk` at 150/200/500 px), stands still with reduced motion, and moves nowhere else.
- Empty and problem states use DataStates with the mascot prop: Pit, title 18/600, one muted line, at most
  one action (next step primary, Retry secondary).

## Text direction and Hebrew

- UI strings only via i18next, keys in both `src/i18n/en.json` and `he.json`; Hebrew plurals `_one/_two/_other`; Hebrew copy is impersonal (no gendered imperatives).
- Logical CSS only (`ms/me`, `ps/pe`, `start/end`, `text-start`); never `ml/mr/pl/pr/left/right/text-left`.
- **Rendered user text** (captions, comments, bios, outputs) takes `dir` from `textDirection()` in `shared/rules/direction.ts`, never `dir="auto"`. Inputs keep `dir="auto"` while typing. Prompts, code, handles, paths, repo names and URLs are always `dir="ltr"`.

## Reuse, don't rebuild

| Need | Use |
|---|---|
| Prompt / output block | `src/features/post-card/PromptBlock.tsx` (no copy button; Copy prompt is in the action bar), `OutputBlock.tsx`, `OutputMarkdown.tsx` |
| Post header, body, caption, video | `PostHeader.tsx`, `PostBody.tsx`, `Caption.tsx`, `VideoEmbed.tsx` |
| Likers line, actions | `LikersLine.tsx` (counts row), `ActionBar.tsx` (Like, Comment, Copy prompt) |
| Repo | `src/features/github/RepoCard.tsx` (the project card), `RepoAttachment.tsx` (the one-line form on a prompt post) |
| Buttons, tabs, inputs, dialogs, menus | `src/components/ui/*` (shadcn, restyled), `FeedControls` (tabs and the "All posts" menu), `ConfirmDialog` |
| Person in a list or grid | `src/features/people/PersonCard.tsx` with `FriendButton` |
| Profile fields | `src/features/profile/ProfileFields.tsx` |
| Settings card | `src/features/settings/sections/SettingsSection.tsx` |
| Full-bleed phone card | `BLEED` from `src/features/profile/styles.ts` |
| Page title | `src/components/PageHeader.tsx` (the one h1) |
| Avatar, logo, GitHub logo, Pit | `src/components/Avatar.tsx`, `LogoMark.tsx`, `GitHubLogo.tsx`, `src/design/Mascot.tsx` |
| GitHub language dot colours | `src/design/languageColors.ts` |
| Loading/empty/error/offline | `src/components/DataStates.tsx` |
| Class merging | `cn` **only** from `@/lib/utils` (its type, radius and shadow lists must match `tokens.css`) |

The dev gallery at `/dev/ui` shows each piece in light/dark and LTR/RTL; extend it when you add a shared component.

## How to build or change a screen

1. Read the relevant part of `docs/design/NETWORK.md` and look at that screen in `docs/design/network.html`.
2. Reuse an existing component; if one is almost right, extend it rather than copying it.
3. Write the test first for behaviour (states: loading, empty, error, offline, plus the happy path); class and contrast tests for tokens.
4. Build with tokens, the type roles and the three radii; logical CSS; i18n keys in both languages.
5. Check it at 390, 640, 820, 1120 and 1280 px, light and dark, English and Hebrew (`npm run dev` on :5173, or `npm run dev:e2e` on :5174 with the e2e database and fixture GitHub data).
6. Run `npm run check`, then the e2e specs for the area with `npx playwright test <spec> --workers=1` (the machine is short of memory).
7. For a milestone, run `npm run verify`, then the `ui-verifier` agent (`.claude/agents/ui-verifier.md`) against the mockups; screenshots for the network layout go under `.verify/network/`.

## Checklist before saying "done"

- [ ] Colours, logo and icons unchanged: tokens only, Ring P untouched, lucide and simple-icons only.
- [ ] One solid violet action per view/card/row; secondary buttons neutral.
- [ ] Only the type roles above; only pill / 16 / 12 radii; no hex in `.tsx`.
- [ ] Every target at least 44 × 44 px; visible focus ring (violet, 2 px, offset 2).
- [ ] Contrast AA in light and dark; marks use `--brand-mark`.
- [ ] Post cards: one form everywhere; counts row hidden at zero; Copy prompt only on prompt posts and Copy code only on Code posts; emoji only as the five reaction glyphs; "Show full prompt" only when clamped.
- [ ] Side columns only from 1120 px; each hidden when empty. Cards are full-bleed on phones (`BLEED`).
- [ ] No horizontal page scroll at 390 px; nothing clipped in Hebrew.
- [ ] RTL mirrors layout and direction icons; prompts, code, handles and URLs stay LTR; user text uses `textDirection`.
- [ ] Empty, loading, error and offline states exist.
- [ ] en and he keys match; Hebrew impersonal; plurals handled.
- [ ] Gallery updated if a shared component changed.

## When the design changes

The owner decides design changes. Record each one in `docs/SPEC.md` §13.1 and the relevant `docs/design/*.md`, update `src/design/tokens.css` and its tests if a value changes, then **update this skill** so it stays a faithful summary.
