---
name: promptpit-design
description: Use for ANY task that adds or changes how PromptPit looks or is laid out: screens, components, styling, colours, spacing, type, icons, the shell or top bar, the home shelves, post cards, prompt and output blocks, tiles, avatars, buttons, forms, dialogs, copy that affects layout, light/dark themes, and English/Hebrew (RTL) behaviour. Also use before reviewing or verifying UI work. It holds the approved design (the "clean pass" on the Community look) and how to build and check a screen against it.
---

# PromptPit design

The approved design is the **clean pass** (owner decision 2026-12-08) on top of the **Community look**: a calm, white, card-based community app with **one violet accent**. It replaced the earlier Pit Board and Show and Tell looks, so ignore any trace of those (vermilion, yellow, Archivo, bubbles with tails, floating New post button, side nav, right rail, composer card, story circles).

## Where the truth lives (read in this order when a detail matters)

1. `docs/design/CLEAN-PASS.md`: exact rules and sizes (wins over everything below).
2. `docs/design/clean-pass-shelves.html`: mockups (home desktop and phone, post page, full cards). Open it in a browser to compare.
3. `docs/design/COMMUNITY-LOOK.md`: tokens and components the clean pass keeps.
4. `docs/SPEC.md` §6.1, §6.3, §6.4.3, §6.5.3, §7, §9: the same rules as spec.
5. `src/design/tokens.css`: the real values. Never trust a number in this skill over the file.
6. `.verify/feed-preview.html` and `.verify/clean-pass/`: approved static preview and screenshots.

If the skill and the docs disagree, the docs win, and the skill should be corrected.

## The look in one paragraph

Light grey page (`--page`), white cards (`--bg`) with a 1 px `--line` border and a soft shadow, Rubik for UI text (English and Hebrew), DM Mono for prompts, code, repo names and URLs. Ink text, muted grey secondary text. Violet only for the **one primary action** of a view, card, tile or row. People and repos get a soft tint chosen by `tintFor` (butter, sky, mint, blush). Round avatars. Pills for buttons, tabs and chips. lucide icons.

## Colour rules

- **Solid `--brand` fill: the one primary action** of a view/card/tile/row (New post, Post, Open live app, Accept, Save) **and the unread badge.** Never two solid violet buttons in one card or row.
- **Secondary buttons are neutral:** `--bg` fill, 1 px `--line-strong`, `--ink` text (View code, Decline, Add friend, Cancel).
- Violet as **text or icon** is `--brand-text` (links, text buttons, active tab and nav). Violet for **non-text marks** (tab underline, switch, unread dot) is `--brand-mark` (dark mode uses a lighter violet to keep 3:1).
- **Prompt block:** `--brand-soft` fill, 1 px `--brand-line`. **Output block:** `--surface`, no border.
- The current user's avatar uses their own tint like everyone else (no violet avatar).
- Tints come only from `tintFor(handle or repo name)` in `shared/rules/avatar.ts`; text on a tint is `--on-tint`.
- Destructive: `--danger` as text or outline, never a filled button, behind the confirm dialog.
- Every text/background pair must keep WCAG AA (4.5:1 text, 3:1 marks). Contrast tests live in `scripts/design-tokens.test.ts`; add pairs there.
- No hex literals in `.tsx` outside `src/design/` and `src/app/dev/`. No gradients, no pure black, no ALL-CAPS labels, no "→" in buttons, no emoji, no text arrows.

## Type scale (the only sizes)

| Role (class) | Size / weight |
|---|---|
| `text-title`: wordmark, page titles, profile name, tile title | 24 / 800, -0.025em |
| `text-heading`: shelf headings, bar screen title | 18 / 600 |
| `text-body`: body, captions, comments, inputs | 16 / 400, line-height 1.5 |
| `text-name`: names in a post header | 16 / 600 |
| `text-label`: buttons, tabs, chips, names in rows | 14 / 600 (inactive 500) |
| `text-meta`: time, repo meta, likers line, row captions | 14 / 400 |
| `text-small`: block labels, type chips, tab-bar labels, badges | 12 / 500 or 600 |
| `text-code`: prompt and code (DM Mono) | 13 / 400, 1.6 |

Inputs are 16 px (no iOS zoom). Avatars under 28 px show no initials. Never use `text-[Npx]`.

## Shape, depth, icons

- **Three radii only:** pill (buttons, tabs, chips), 16 px (`rounded-card`: cards, tiles, dialogs, sheets), 12 px (`rounded-panel`: inside a card, inputs). Avatars are round. No tail corners.
- Shadows only on white cards, the phone tab bar and dialogs.
- **Every button and link has a hit area of at least 44 × 44 px** (small pills use the shared `hit-area` utility).
- lucide icons only (brand logos from simple-icons: GitHub, YouTube, Vimeo). Direction icons flip in RTL.
- The Ring P logo (`src/components/LogoMark.tsx`, files in `docs/design/icons/`) never mirrors.

## Layout

- **Shell:** from 640 px one top bar (logo, Home, People, Alerts with unread badge, primary New post, own avatar); no side nav, icon rail or right rail; content centred, max 1184 px. Phone: logo-only top bar plus five tabs (Feed, People, Post, Alerts, Profile with a 28 px avatar). No composer card at any width.
- **Home `/` ("Shelves"):** first row = Everyone/Friends underlined tabs + filter (chips from 640 px, one pill menu on phones). `filter=all` shows shelves, each hidden when empty: **Live this week** (large tiles; last 7 days, one per repo, max 10), **New prompts** (prompt cards; 3 on desktop, up to 6 sideways below 1024 px), **Latest posts** (compact rows, excluding the prompts above; two columns from 760 px; loads 10 at a time). `filter=prompts` is a grid of prompt cards, `filter=projects` a grid of large tiles. On 390 × 844 the first shelf heading starts within 120 px of the top.
- **Three forms of a post:** *large tile* (repo tint, one primary Open live app), *prompt card* (prompt block clamped 5/3 lines, caption, footer), *compact row* (avatar 36, name + short time, one caption line, one mono line, type chip, small counts). Projects never look like people: no circles or initials for repos.
- **Post page `/p/:postId`:** Back link, one card up to 720 px, whole prompt (no clamp), output as sanitized Markdown with tables, repo card (GitHub logo cover), video (preview, title, provider logo, play button; never a black box), actions row (lucide Heart and MessageCircle, no stacked liker avatars, likers line with real plurals), every comment, comment field.
- Hide a count of 0 everywhere. Tapping Home/Feed on `/` scrolls to top.

## Text direction and Hebrew

- UI strings only via i18next, keys in both `src/i18n/en.json` and `he.json`; Hebrew plurals `_one/_two/_other`; Hebrew copy is impersonal (no gendered imperatives).
- Logical CSS only (`ms/me`, `ps/pe`, `start/end`, `text-start`); never `ml/mr/pl/pr/left/right/text-left`.
- **Rendered user text** (captions, comments, bios, outputs) takes `dir` from `textDirection()` in `shared/rules/direction.ts` (counts Hebrew vs Latin letters in the first 200 characters, ignoring web addresses), never `dir="auto"`. Inputs keep `dir="auto"` while typing. Prompts, code, paths, repo names and URLs are always `dir="ltr"`.

## Reuse, don't rebuild

| Need | Use |
|---|---|
| Prompt / output block | `src/features/post-card/PromptBlock.tsx`, `OutputBlock.tsx`, `OutputMarkdown.tsx` |
| The three post forms | `PromptCard.tsx`, `PostRow.tsx`, `src/features/live/LargeTile.tsx`, `src/features/github/RepoCard.tsx` |
| Likers line, actions, caption | `LikersLine.tsx`, `PostActions.tsx`, `Caption.tsx` |
| Cards, buttons, tabs, inputs, dialogs | `src/components/ui/*` (shadcn, restyled), `Card`, `FilterPill`, `ConfirmDialog` |
| Avatar, logo | `src/components/Avatar.tsx`, `LogoMark.tsx` |
| Loading/empty/error/offline | `src/components/DataStates.tsx` |
| Class merging | `cn` **only** from `@/lib/utils` (its type, radius and shadow lists must match `tokens.css`) |

The dev gallery at `/dev/ui` shows each piece in light/dark and LTR/RTL; extend it when you add a shared component.

## How to build or change a screen

1. Read the relevant part of `docs/design/CLEAN-PASS.md` and look at the mockup for that screen.
2. Reuse an existing component; if one is almost right, extend it rather than copying it.
3. Write the test first for behaviour (states: loading, empty, error, offline, plus the happy path); class and contrast tests for tokens.
4. Build with tokens, the type roles and the three radii; logical CSS; i18n keys in both languages.
5. Check it at 390, 640, 820 and 1280 px, light and dark, English and Hebrew.
6. Run `npm run check`, then the e2e specs for the area with `npx playwright test <spec> --workers=1` (the machine is short of memory).
7. For a milestone, run the `ui-verifier` agent against the mockups and keep screenshots under `.verify/<milestone>/`.

## Checklist before saying "done"

- [ ] One solid violet action per view/card/row; secondary buttons neutral.
- [ ] Only the type roles above; only pill / 16 / 12 radii; no hex in `.tsx`.
- [ ] Every target at least 44 × 44 px; visible focus ring (violet, 2 px, offset 2).
- [ ] Contrast AA in light and dark; marks use `--brand-mark`.
- [ ] No horizontal page scroll at 390 px; nothing clipped in Hebrew.
- [ ] RTL mirrors layout and direction icons; prompts, code and URLs stay LTR; user text uses `textDirection`.
- [ ] Counts of 0 hidden; empty, loading, error and offline states exist.
- [ ] en and he keys match; Hebrew impersonal; plurals handled.
- [ ] Gallery updated if a shared component changed.

## When the design changes

The owner decides design changes. Record each one in `docs/SPEC.md` §13.1 and the relevant `docs/design/*.md`, update `src/design/tokens.css` and its tests, then **update this skill** so it stays a faithful summary.
