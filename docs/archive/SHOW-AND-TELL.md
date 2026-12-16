# Show and Tell: PromptPit visual direction

> Superseded by `docs/design/COMMUNITY-LOOK.md`, `CLEAN-PASS.md` and `NETWORK.md` (and SPEC §7); kept as history.

| | |
|---|---|
| Status | Chosen by the owner on 2026-12-07. **Not yet folded into `docs/SPEC.md`.** Until it is, the spec still describes Pit Board. |
| Replaces | Pit Board (direction A in `docs/archive/visual-directions.html`, SPEC §7) |
| Mockups | `docs/archive/show-and-tell.html` (open in a browser): feed, new post, profile, alerts, dark feed, Hebrew feed, desktop feed |
| Why | The owner found the Pit Board build read as "a simple web app". Show and Tell is a consumer-social look: white pages, round avatars, colour from people and projects, and one floating action. |

This file is the written half of the mockups. Where the two disagree, the mockup shows the intent and this file gives the exact values.

## 1. The idea

A prompt post reads like a chat. The **prompt is a vermilion bubble** on the author's side, the **model's output is a grey bubble** under the model's name, and the **project is a tile** with a live-app button. Vermilion is spent on prompts and on the action of posting; every other control is ink or neutral.

## 2. What changes from Pit Board

| | Pit Board (built in M1) | Show and Tell |
|---|---|---|
| Accent | Pit blue #2340D8 plus signal yellow #FFD21F | One accent: vermilion #CC3D18 |
| Page | White posts on a grey background | White page, tinted surfaces (#F3F5F9), no card borders |
| Fonts | Archivo (width axis) + Heebo + Red Hat Mono | Rubik (Latin and Hebrew in one family) + DM Mono |
| Avatars | Square graphite plates | Round, initials on a tint (or the GitHub avatar) |
| Prompt post | Blue board, yellow copy tab | Vermilion bubble, white "Copy prompt" pill inside it |
| Output | Label plus text | Grey bubble under the model's name |
| Repo card | Bordered card | Tinted card with a square initials cover |
| Radii | 4 / 6 / 8 px | Pills for buttons, tabs and chips; 20 px bubbles and cards; 14 px inputs |
| Primary button | Pit blue | Ink (near-black) pill |
| Phone navigation | Five tabs, Post in the middle | Four tabs (Feed, People, Alerts, Profile) plus a floating New post button |
| Phone feed top | Tabs, three filter chips, composer row | "Live this week" row, pill tabs, one filter control; no composer row |
| Shadows | None (one on dialogs) | One on the floating button, one on dialogs |

## 3. Colour tokens

Existing token names are kept where the role is the same, so most components only need new values. New tokens are marked.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | #FFFFFF | #111318 | Page background |
| `--panel` | #FFFFFF | #111318 | Bars, the tab bar, sheets. In dark, dialogs and sheets may use `--surface` to lift off the page. |
| `--surface` (new) | #F3F5F9 | #1B1E26 | Output bubble, repo card, right-rail cards, inactive chips, filter control |
| `--ink` | #15171C | #F1F2F5 | Text, primary buttons, active tab pill, active nav item |
| `--muted` | #5F6675 | #A2A9B8 | Secondary text, inactive nav and icons |
| `--line` | #E6E9EF | #2A2E39 | Dividers, tab-bar top border |
| `--line-strong` (new) | #D5DAE3 | #3A3F4C | Input borders, secondary-button borders |
| `--brand` | #CC3D18 | #CC3D18 | Fills only: prompt bubble, Post button, floating New post button, unread badge and dot |
| `--brand-foreground` (new) | #FFFFFF | #FFFFFF | Text and icons on `--brand` |
| `--brand-text` (new) | #CC3D18 | #FF7A52 | The accent used as text or an icon on the page: liked heart, text buttons such as "Mark all as read", links |
| `--like` | = `--brand-text` | = `--brand-text` | Liked state |
| `--nav-on` | = `--ink` | = `--ink` | Active nav item (ink, not the accent) |
| `--unread` (new) | #FEF4F0 | builder picks, with a contrast check | Background of unread alert rows |
| `--success` (new) | #1E7B4A | builder picks, with a contrast check | "Live site found" in the composer |
| `--focus` | #15171C | #F1F2F5 | 2 px focus ring with 2 px offset |
| `--danger` | see §9 | see §9 | Destructive actions and errors |

Removed: `--signal`, `--signal-foreground`, `--plate`, `--plate-foreground`.

**Tints** (new, same in both themes; text on a tint is always #15171C): `--tint-butter` #FBEDC4, `--tint-sky` #DCEBFB, `--tint-mint` #D9F2E3, `--tint-blush` #FADFD8. Each person and each repo gets one tint, chosen deterministically from the handle or repo name (extend `shared/rules/avatar.ts`), so the same person is always the same colour.

**Contrast, computed for the pairs in the mockups:** white on `--brand` 4.94:1; `--muted` on `--bg` 5.76, on `--surface` 5.28, on `--unread` 5.33, light `--brand-text` on `--unread` 4.57; `--brand-text` on white 4.94; dark `--muted` on dark `--bg` 7.88, on dark `--surface` 7.06; dark `--brand-text` on dark `--bg` 7.22; ink on every tint above 14. The two 4.94 pairs pass AA with little room, so do not lighten `--brand`. Check any new pair.

Still banned: gradients, glass effects, pure black, ALL-CAPS labels, "→" in buttons.

## 4. Typography

- **Rubik** (variable weight) for all UI text in English and Hebrew. One family covers both scripts, so the separate Hebrew companion font goes away. There is no width axis: remove the `wdth-*` utilities and the Hebrew heading-weight override.
- **DM Mono** (400, 500) for prompts, code, repo names, handles, file paths and URLs. It has no Hebrew glyphs; the mono stack falls back to Rubik for Hebrew.
- Self-hosted, Latin and Hebrew subsets only, as today. These are new dependencies: confirm the package names with the docs-researcher and take them through the dependency-check process. Remove the Archivo, Heebo and Red Hat Mono packages when nothing uses them.

| Role | Size / weight |
|---|---|
| Wordmark | 23 / 800, letter-spacing -0.025em |
| Page title (Alerts, People) | 26 / 800, letter-spacing -0.025em |
| Profile name | 23 / 700 |
| Screen title in a bar (New post) | 17 / 600 |
| Names | 15.5 / 600 |
| Body | 15 / 400 on phones, 16 on desktop, line-height 1.45 |
| Buttons, tabs, chips | 14 to 14.5 / 600 (inactive chips 500) |
| Small and meta | 13.5 and 12.5 / 400 |
| Tab-bar labels | 11.5 / 500 (active 600) |
| Prompt and code | DM Mono 13 / 400, line-height 1.6 |

Sentence case everywhere, as before.

## 5. Shape, depth, motion

- **Pill** (999 px): buttons, tabs, chips, the Copy prompt control.
- **Round**: avatars at every size.
- **20 px**: bubbles and cards. A bubble has one 6 px "tail" corner: the prompt bubble at block-end / inline-end, the output bubble at block-end / inline-start. Use logical corner properties so the tails mirror in Hebrew.
- **18 px**: tiles in the Live row. **14 px**: inputs. **12 to 16 px**: square initials covers.
- **Depth**: the page is flat. Only the floating New post button (0 8px 20px, accent at 35% in light, black at 50% in dark) and dialogs cast a shadow.
- Hit areas stay at 44 px or more; the shared hit-area utility from M1.5 still applies (pills are 34 px tall inside a 44 px target).
- Motion rules are unchanged (SPEC §7.3).

## 6. Components

| Component | Rule |
|---|---|
| Avatar | Round. Initials (weight 600) on the person's tint, or the GitHub avatar. Sizes: 20 in tiles, 38 to 44 in rows, 76 on a profile. The current user in the top bar is an ink circle. |
| Buttons | **Primary**: ink fill, white text, 44 px pill. **Secondary**: white fill, 1 px `--line-strong`, ink text. **Accent**: `--brand` fill, used only for Post and New post. **Text button**: `--brand-text`, weight 600. |
| Tabs | Pill tabs. Active: ink fill with `--bg` text. Inactive: `--muted` text, no fill. |
| Feed filter | Phone: one pill control showing the current filter, opening a menu with All, Prompts, Projects. Desktop: three pills (active one on `--surface`). |
| Post | No card container. Header (avatar, name, "Shared a prompt, 2 h ago", ⋯ menu), caption, then the type-specific body, then actions. Posts are separated by space and a 1 px `--line`. |
| Prompt bubble | `--brand` fill, white DM Mono text, always LTR. Indented 28 px from the inline-start edge on phones (56 px on desktop). Top row: "Prompt" label and the white "Copy prompt" pill, which changes to "Copied" for 2 s. "Show full prompt" is an underlined white link inside the bubble. |
| Output bubble | The model's name with a small ink dot above it, then a `--surface` bubble indented 28 px from the inline-end edge. Sanitized Markdown, as before. |
| Repo card | `--surface` card: square initials cover on the repo's tint, repo name in DM Mono (LTR), description, then language, stars and last update in `--muted`. Buttons: View code (secondary) and Open live app (primary, only when a live URL exists). On desktop the buttons sit on the same row as the text. |
| Actions row | Like (filled heart in `--brand-text` when liked) and Comment with counts, then up to three small avatars and the likers text. Keep the inline-end 90 px clear on phones for the floating button. |
| Live this week row | See §7. Tiles are 136 by 68 px on the repo's tint: repo name, author's mini avatar and first name, a small play glyph. The row scrolls sideways. |
| Tab bar (phone) | White, 64 px, 1 px top line, four items with labels. Active item: ink, weight 600, filled icon. Alerts carries the unread badge on `--brand`. |
| Floating New post | 56 px `--brand` circle with a white plus, 16 px from the inline-end edge, above the tab bar. On every main screen; not inside the composer or viewers. |
| Desktop shell | Left nav: wordmark, pill nav rows (active on `--surface`), an accent New post button, then the current user. Centre column max 640 px. Right rail: Friend requests and People in your cohort as `--surface` cards. |
| Alerts rows | Unread rows on `--unread` with a `--brand` dot at the inline-end. Grouped likes show two overlapping avatars. A friend request has Accept (primary) and Decline (secondary) in the row. A comment alert quotes the comment in a small white bubble with `dir="auto"`. Section labels "New" and "Earlier". |
| Composer | Type switcher as pills. Caption beside the user's avatar. The prompt field is a bubble-shaped textarea with a 2 px `--brand` border and a character count. The output field is a `--surface` bubble. Model and repo are 48 px inputs with 14 px radius. A detected repo shows a small tile with "Live site found". "Draft saved on this device" at the foot. |
| Inputs | 48 px tall, 14 px radius, 1 px `--line-strong`, white fill. |

## 7. "Live this week" (new feature, needs the owner's yes)

A row at the top of the feed that shortcuts to recent posts with a live app. It is not in the spec. Proposed rule: posts from the last 7 days whose repo has a live URL, newest first, one tile per repo, at most 10; a tile opens the live-app viewer; the row is hidden when empty. It uses data the feed already has. If the owner drops it, the feed starts at the tabs.

## 8. Spec sections to amend

- **§3.3** Anti-goals: keep them; the shadow rule becomes "the floating button and dialogs only".
- **§6.1** Phone: four tabs plus the floating New post button. Tablet rail and desktop nav get a New post button. Routes are unchanged.
- **§6.3** Feed: remove the composer row; phone filters become one control; add §7 above if confirmed.
- **§6.4.3** Post card: the bubble layout in §6 of this file.
- **§6.8, §6.9, §6.10** Friend button, profile and alerts: styling only, behaviour unchanged.
- **§6.13** Manifest `theme_color`, `background_color` and the icon (it was a pit-blue plate with a yellow tab).
- **§7** Replace in full with §3 to §6 of this file.
- **§13.1** Add a dated entry: "2026-12-07: visual direction changed from Pit Board to Show and Tell."
- **§9** is unchanged: logical CSS, `dir="auto"` for user text, LTR for prompts and code. The Hebrew mockup shows the mirrored result.

## 9. Open points

1. **Live this week**: keep or drop (§7).
2. **Prompt clamp**: the spec says 8 lines; the phone mockups show 4 so a whole post fits one screen. Suggested: 5 on phones, 8 on desktop.
3. **Danger colour**: the current `--danger` (#C8372D) is almost the same hue as the accent. Suggested: destructive buttons are never filled (text or outline in `--danger`, behind the existing confirm dialog), and `--danger` moves to a deeper red such as #B3261E (6.54:1 on white).
4. **PWA icon and theme colour** for the manifest.
5. **Dark values** for `--unread` and `--success`, and whether dark dialogs sit on `--surface`.

## 10. Code this touches

Everything below was built in M1 for Pit Board. M2's database and server work is not affected.

- `src/design/tokens.css`, `src/design/fonts.css`, the font packages in `package.json`
- `src/components/ui/*` (restyle), `src/components/AvatarPlate.tsx` (square plate to round avatar)
- `src/app/layouts/`: `BottomNav`, `IconRail`, `SideNav`, `RightRail`, `NavItem`, `Wordmark`, `CurrentUserLink`, `nav-config.ts`, plus the new floating button
- `src/app/dev/` gallery, and the unit and e2e tests that assert Pit Board specifics (tokens, hit areas, nav items, contrast pairs)
- `public/theme-boot.js` and the PWA theme colours, if they hard-code Pit Board values
- `CLAUDE.md` ("Tokens only" rule and the visual-reference line), `PROMPT.md` (visual reference), `.claude/agents/ui-verifier.md` (it checks for Archivo, square plates and the yellow copy tab)
