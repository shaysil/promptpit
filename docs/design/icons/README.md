# PromptPit logo and icons (Ring P)

The chosen logo is concept C, **Ring P**: a rounded stem and a ring that together read as the letter P, with a dot in the middle of the ring. `preview.png` shows every file at a glance.

These are design source files. The app does not use them until they are copied into `public/` and wired up (see "Using them in the app").

## Files

| File | What it is for |
|---|---|
| `promptpit-mark.svg` | The mark alone, on light backgrounds (ink P, violet dot) |
| `promptpit-mark-on-dark.svg` | The mark alone, on dark backgrounds (white P, light violet dot) |
| `promptpit-logo.svg` | Mark plus the name, on light backgrounds |
| `promptpit-logo-on-dark.svg` | Mark plus the name, on dark backgrounds |
| `app-icon.svg` | Main app icon: violet rounded square, white mark. Source for the PWA icons |
| `app-icon-maskable.svg` | Same icon as a full square with no rounded corners. The mark stays inside the safe zone, so Android and iOS can cut it to a circle or squircle |
| `app-icon-512.png`, `app-icon-192.png`, `app-icon-64.png` | The app icon as PNG, for the web manifest |
| `app-icon-maskable-512.png` | Manifest icon with `"purpose": "maskable"` |
| `apple-touch-icon.png` | 180 px, iOS home screen (full square, iOS rounds it) |
| `favicon.svg` | Browser tab icon. Simplified: no dot and a slightly thinner ring, so it stays clear at 16 px |
| `favicon-32.png`, `favicon-16.png`, `favicon.ico` | Fallbacks for browsers without SVG favicons (`.ico` holds 16, 32 and 48 px) |
| `preview.png` | Overview sheet, for people only |

The name in the two logo files is Rubik 800 with letter-spacing -0.025em, converted to outlines, so the files need no font.

Each file carries an embedded content-credentials metadata block (about 6 to 8 KB) that was added automatically on export. It does not change how the files render.

## Colours

| Role | Value | Token (`docs/design/COMMUNITY-LOOK.md`) |
|---|---|---|
| Icon background, dot on light | #7C3AED | `--brand` |
| Mark and name on light | #212121 | `--ink` |
| Dot on dark | #A78BFA | `--brand-text` (dark) |
| Mark and name on dark, mark on violet | #FFFFFF | `--brand-foreground` |

## Geometry

The mark is drawn on a 96 × 96 grid and centred in it:

- Stem: 18 wide, 74 tall, fully rounded ends.
- Ring: centre (55, 37), outer radius 26, inner radius 10 (stroke 16 on radius 18).
- Dot: same centre, radius 5.5.

In the app icon the mark is scaled 3.5× and centred on the 512 square. Its farthest point is about 174 px from the centre; the maskable safe zone is a circle of radius 205 px.

## Rules

- Never mirror the logo in Hebrew (RTL). The stem is always on the left, and the logo with the name is always left-to-right.
- Keep clear space of one stem width around the mark.
- Below 24 px use the favicon version without the dot.
- Do not recolour the parts, add a shadow or a gradient, or put the ink mark on violet.

## Using them in the app

- `favicon.svg`, `favicon.ico` and `apple-touch-icon.png` go to `public/`. `favicon.svg` replaces the current `public/favicon.svg`.
- `app-icon.svg` is the single source for `@vite-pwa/assets-generator` (PLAN M9.2, `public/pwa-icon.svg`). The maskable and Apple icons need a full-bleed #7C3AED background; `app-icon-maskable.svg` and the PNGs here show the target result.
- In the header the mark sits before the text wordmark (`src/app/layouts/Wordmark.tsx`). Build it as an inline SVG component that takes its colours from tokens (`currentColor` for the P, `--brand-text` for the dot), not from hex values, so it follows light and dark themes and the tokens-only rule.
- SPEC §6.13 still describes the icon as a "P" with a bubble tail. It needs a short amendment to Ring P.
