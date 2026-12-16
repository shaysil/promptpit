# Community look: PromptPit visual direction (revision of Show and Tell)

| | |
|---|---|
| Status | Chosen by the owner on 2026-12-07 ("update the design of the system to look more like" the Figma file below). Folded into `docs/SPEC.md` §7 the same day. |
| Layout | Layout superseded by `NETWORK.md`; only the colour, block, type and shape rules remain authoritative. |
| Revises | Show and Tell (`docs/archive/SHOW-AND-TELL.md`, built in milestone MR). Everything in Show and Tell still applies **except what this file changes.** |
| Reference | Figma "Community App (Community)": `https://www.figma.com/design/oKH4g1xRYIi4anQsge9GFL/Community-App--Community-` (five phone screens: feed, my communities, community about, challenges, sessions). Colours were read from the file's selection colours on 2026-12-07. |
| Preview | `.verify/feed-preview-community.html` (static page with the real seed data; not app code) |

## 1. The idea

A friendly community app: white cards with a soft shadow on a light page, one **violet** accent for every action and active state, underlined tabs, a composer card at the top of the feed, and a story-style row of circles. The chat idea from Show and Tell stays: a prompt post still reads as a coloured prompt bubble and a grey output bubble, now in violet.

## 2. What changes from Show and Tell

| | Show and Tell (built in MR) | Community look |
|---|---|---|
| Accent | Vermilion #CC3D18, fills only | Violet **#7C3AED**, for fills **and** accent text |
| Primary button | Ink pill | **Violet pill**, white text (Figma "Publish Post", "Enroll Now") |
| Secondary button | White, grey border, ink text | White, **1 px violet border, violet text** (Figma "View Community") |
| Page and posts | White page, posts without containers, separated by lines | **Light grey page (#F7F8FA)**, posts in **white cards**: 16 px radius, 1 px `--line`, soft shadow, 12 px apart |
| Tabs | Ink-filled pills | **Underlined**: active tab violet text, weight 600, 3 px violet bar; inactive `--muted`; a 1 px `--line` under the row |
| Feed top | Live row, pill tabs, one filter control, **no composer row** | Live row, **composer card** (avatar, "Share a prompt, a project or a thought", type menu, violet **Post** button), underlined tabs, filter pill |
| Live this week | 136 × 68 tiles on tints | **Story circles**: 64 px circle on the repo's tint with initials, a 2 px violet ring, the repo name under it; "View all" at the end of the heading |
| Phone navigation | Four tabs + floating New post button | **Five tabs: Feed, People, Post, Alerts, Profile** (as in the Figma's five-tab bar); active item violet icon and label; **no floating button**; a soft upward shadow on the tab bar |
| Desktop nav | Pill rows, active on `--surface` | Pill rows, active on **`--brand-soft`** with violet text; violet **New post** button |
| Right rail | Cards on `--surface` | **White cards with the card shadow** |
| Current user avatar | Ink circle | **Violet circle**, white initials |
| Shadows | Floating button and dialogs only | **Cards** (`--card-shadow`), the tab bar, and dialogs |
| Repo card | Tinted card | `--surface` card with a 1 px `--line` inside the post card; buttons View code (secondary, violet outline) and Open live app (primary, violet) |
| Font | Rubik + DM Mono | **Unchanged.** The Figma uses an Inter-like face; Rubik stays because Inter has no Hebrew and "Inter everywhere" is a SPEC §3.3 anti-goal. |

Unchanged from Show and Tell: round avatars on the four tints, DM Mono for prompts and code, the prompt bubble shape and tails, the output bubble, the type scale, logical CSS and the RTL rules, 44 px targets, motion rules, no gradients, no ALL-CAPS labels.

## 3. Colour tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--page` (new) | #F7F8FA | #121216 | Page background behind the cards |
| `--bg` | #FFFFFF | #1C1C22 | Cards, bars, the tab bar, sheets, inputs |
| `--panel` | #FFFFFF | #1C1C22 | Bars and the tab bar |
| `--surface` | #F7F8FA | #24242C | Output bubble, repo card, inactive chips, inside cards |
| `--ink` | #212121 | #EDEDF0 | Text |
| `--muted` | #5B7083 | #A2A9B8 | Secondary text, inactive tabs and icons |
| `--line` | #EBEEF0 | #2E2E38 | Card borders, dividers, the tab-row line |
| `--line-strong` | #D9DEE3 | #3A3A46 | Input borders |
| `--brand` | #7C3AED | #7C3AED | Fills that carry white text: primary buttons, Post, prompt bubble, unread badge (non-text marks use `--brand-mark`) |
| `--brand-foreground` | #FFFFFF | #FFFFFF | Text on `--brand` |
| `--brand-text` | #7C3AED | #A78BFA | Violet as text or an icon: active tab, active nav, secondary-button text, liked heart, links |
| `--brand-soft` (new) | #F5F3FF | #2A2340 | Active desktop nav row, unread alert rows |
| `--brand-mark` (new, review decision 2026-12-07) | #7C3AED | = `--brand-text` (#A78BFA) | Violet for non-text marks (3:1): active tab underline, ring of Live circles, checked switch, unread dot. Dark `--brand` is 2.98:1 on `--bg` and 2.61:1 on the unread row, and white on #A78BFA is 2.72, so fills stay `--brand` and marks use this |
| `--unread` | = `--brand-soft` | = `--brand-soft` | Unread alert rows |
| `--like` | = `--brand-text` | = `--brand-text` | Liked state |
| `--nav-on` | = `--brand-text` | = `--brand-text` | Active nav item |
| `--card-shadow` (new) | 0 2px 12px rgb(113 128 150 / 0.10) | 0 2px 12px rgb(0 0 0 / 0.35) | Cards, the composer card, right-rail cards; the tab bar uses 0 -2px 12px of the same colour |
| `--focus` | #7C3AED | #A78BFA | 2 px focus ring, 2 px offset |
| `--success`, `--danger`, tints, `--on-tint` | as Show and Tell (`--on-tint` becomes #212121) | | |

Removed: `--fab-shadow` and the floating-button geometry tokens.

**Contrast (computed 2026-12-07):** white on `--brand` 5.70; `--brand-text` on white 5.70, on `--brand-soft` 5.20; ink on white 16.1, on `--brand-soft` 14.68; `--muted` on white 5.13, on `--surface` 4.83, on `--brand-soft` 4.68; dark: `--brand-text` #A78BFA on #121216 6.87, on #1C1C22 6.23; dark `--muted` on #121216 7.92, on #1C1C22 7.19; dark ink on #121216 15.99. Check any new pair.

## 4. Components that change

| Component | Rule |
|---|---|
| Buttons | **Primary:** `--brand` fill, white text, pill, 44 px (34 px `sm` inside the 44 px hit area). **Secondary:** `--bg` fill, 1 px `--brand`, `--brand-text`. **Accent** merges into primary. **Text:** `--brand-text`. **Destructive:** unchanged (danger text or outline, never filled). |
| Tabs | Underlined, as in §2. 42 px tall, 15 px, inactive 500, active 600. |
| Post card | White `--bg` card, 16 px radius, 1 px `--line`, `--card-shadow`, 16 px padding, 12 px apart, 12 px from the screen edge on phones. The actions row sits under a 1 px `--line`. |
| Prompt bubble | Violet frame, "Prompt" label and white Copy prompt pill as before; the prompt text sits on an inner `--bg` panel with `--ink` text, 12 px radius (`--radius-panel`), 10 px by 12 px padding. Dark: the panel is `--bg` #1C1C22 (a pure white box would glare). "Show full prompt" stays a white underlined link under the panel. |
| Composer card | Same card. Row 1: the user's avatar and the placeholder (opens the composer). Divider. Row 2: post-type menu (text, inline-start) and the primary **Post** button (inline-end). Feed only. |
| Live circles | §2. Up to 10, sideways scroll on every width. |
| Tab bar (phone) | 64 px, `--panel`, 1 px top `--line` plus the upward shadow, five items with labels; Post in the middle opens the composer (`/compose`). |
| Alerts rows | Unread rows on `--brand-soft` with a `--brand` dot. |
| Avatar | Current user: violet circle with white initials (`ink` variant becomes `brand`). |

## 5. Spec sections amended

§3.3 (shadows: cards, tab bar, dialogs; a solid violet accent is the chosen brand colour, gradients still banned), §6.1 (five phone tabs, no floating button), §6.3 (composer card back; Live as circles), §6.4.3 (cards; violet bubble), §6.13 (theme colour #FFFFFF / dark #121216; icon violet), §7 (tokens and components per this file), §13.1 (dated entry).
