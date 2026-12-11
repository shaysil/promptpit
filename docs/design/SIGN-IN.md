# Sign in, create account and Pit

| | |
|---|---|
| Status | Owner decision 2026-12-10. To be folded into `docs/SPEC.md` §6.2 and §7; until then this file wins over them for `/welcome` and `/welcome/create`. |
| Reference | Figma "Login Page Design (Community)", the owner's copy: `https://www.figma.com/design/HAQtQYtDmQJXRHoZ3jPwOy/Login-Page-Design--Community-?node-id=112-2`. Used for layout only. |
| Mockups | `docs/design/sign-in.html` (sign in desktop light and dark, create account, phone, phone in Hebrew, Pit) |
| Mascot files | `docs/design/mascot/` (Pit as SVG and PNG; `pit-themed.svg` is the source for the component) |
| Unchanged | All colour tokens, the Ring P logo and app icon, the GitHub and Google logos, Rubik and DM Mono, every existing string, and all behaviour in SPEC §6.2: the invite code, provider rules, errors, loading and retry states, rate limits, redirects, Forgot password note, language toggle |

## 1. The idea

The Figma pattern in PromptPit's colours. A tinted page, a frosted card holding the form on one side, and a large friendly character on the other with confetti around it. The character is **Pit**, the new mascot, drawn from the Ring P mark.

## 2. Layout

- **Page:** `--brand-soft` background (both themes), full height. The language toggle is a text button in the top inline-end corner of the page (16 px from the top, 28 px from the side).
- **1024 px and up:** content centred in max 1200 px, 40 px by 64 px padding, two sides spaced apart and vertically centred. Inline-start: the card, 480 px wide. Inline-end: the art area (Pit at 500 px wide, with confetti around it).
- **640 to 1023 px:** one centred column. Pit at 200 px wide without extras, standing on the card's top edge (30 px overlap), then the card (max 480 px).
- **Under 640 px:** Pit at 150 px without extras, overlapping the card's top edge by 30 px; the card fills the width with 16 px side margins. A few confetti pieces behind Pit.
- **Hebrew:** the layout mirrors (card on the right, Pit on the left). Pit, the logos and the app icon never mirror. Email and password inputs stay LTR.

## 3. The card

- **Frosted:** `--bg` at 72% opacity, `backdrop-filter: blur(24px)`, 1 px border (white at 90% in light, white at 8% in dark), 16 px radius, `--card-shadow`. Padding 36 px 40 px 24 px (22 px 20 px 8 px under 640 px). Contrast on the frosted card was checked: ink 15.7, muted 5.0, `--brand-text` 5.6 (light); 14.0, 7.0, 6.0 (dark).
- **Behind the card** (1024 px and up), so they show through the blur: a 150 px ring in `--brand-line`, a mint pill and a butter circle. `aria-hidden`, no pointer events.
- **Sign in, top to bottom:** app icon (44 px violet rounded square with the white Ring P, accessible name "PromptPit"); title "Welcome to PromptPit"; tagline (16, `--muted`); Email; Password with a show/hide button; "Forgot password?" (text link, inline-end); **Sign in** (primary, full width, 48 px); the "or" divider; GitHub and Google side by side; "No account yet? Create account".
- **Create account, top to bottom:** app icon; title "Create account"; Invite code with its hint; Name; Email; Password with its hint and the show/hide button; **Create account** (primary); the "or" divider; GitHub and Google side by side; "Already have an account? Sign in instead". The provider buttons still need only the invite code (SPEC §6.2); only their position moves.
- **Provider buttons:** equal width in one row, 48 px, secondary (`--bg`, 1 px `--line-strong`), the logo (18 px) and the brand name ("GitHub", "Google") as the visible label, with the accessible name from the existing strings ("Continue with GitHub"). Loading placeholder, retry button and "no providers, no buttons" behave as today. This is the existing `SocialButtons` component in its `below` position, with a new side-by-side layout. A provider's message (a rate limit, "No account yet", a message from the address) sits just above the "or" divider, next to the buttons. On Create account a message about the invite code stays on the code field, and a refused press scrolls that field into view (the focus stays on the pressed button).
- **Show/hide password:** a 44 × 44 button inside the input at its end, which is the right in both languages because the input is LTR (the box around them is LTR too, so the button and the input's padding are on the same side). Lucide `Eye` / `EyeOff`; accessible name "Show password" / "Hide password", saying what a press does next, and no `aria-pressed` (owner decision 2026-12-10, WAI-ARIA APG: a toggle's label must not change with its state). The input gets padding at that end so text never runs under it.
- Inputs are the existing ones (48 px, 12 px radius, 1 px `--line-strong`, solid `--bg`).

## 4. Type

- **Display title, sign-in pages only:** 36 / 800, letter-spacing -0.025em, line-height 1.15; 30 / 800 under 640 px. This is the one size outside the type scale, approved for these two pages.
- Everything else uses the existing roles (tagline `text-body` muted, labels `text-label`, links 14 / 600).

## 5. Pit, the mascot

- **What it is:** the Ring P mark as a character. The stem is the body, the ring is the head (white face, thick outline), and the violet dot is the antenna tip. Pit waves with one arm and holds a prompt card with the other. Optional extras: a violet heart badge and a mint play badge.
- **Source:** `docs/design/mascot/pit-themed.svg` (viewBox 0 0 360 370). Build it as `src/design/Mascot.tsx`, an inline SVG taking `size` and `extras` props.
- **Colours** (from tokens, so it follows the theme like the logo): body, outline, arms and feet `--ink`; antenna tip and the card's label bar `--brand-text`; floor shadow and card border `--brand-line`; heart badge `--brand`; play badge `--tint-mint` with `--on-tint`. Fixed on purpose: the white face and card, the eyes and smile #212121, the cheeks #FADFD8 and the card lines #D9DEE3, because they sit on Pit's own white shapes. The fixed values live in `src/design/` with the component.
- **Walking (owner decision 2026-12-11):** these pages show the `walk` expression (MASCOT.md §5) at every size instead of the waving Pit with its card and badges; it walks in place and stands still with reduced motion.
- **Rules:** never mirrored, never recoloured beyond the tokens above, no other animation. Decorative on the sign-in pages (`aria-hidden`), because the app icon names the app. No extras under 200 px wide. Keep clear space of at least 16 px.
- **Files:** `pit.svg` and `pit-dark.svg` (fixed colours for each theme), `pit-plain.svg` (no extras), PNGs with transparent backgrounds (`pit-1024.png`, `pit-dark-1024.png`, `pit-plain-512.png`) for slides and documents. Each SVG carries an embedded content-credentials metadata block added on export; when building the component, copy only the shapes.

## 6. Confetti

Static decoration around Pit: small rings (outline in `--brand-text` or `--brand-line`), rounded pills and dots in the four tints. About 10 pieces on desktop and 5 on phones. `aria-hidden`, no pointer events, no motion. Keep them clear of the language toggle and the form.

## 7. New strings (en / he)

| Key | English | Hebrew |
|---|---|---|
| `auth.welcome.noAccount` | No account yet? | אין עדיין חשבון? |
| `auth.create.haveAccount` | Already have an account? | כבר יש חשבון? |
| `auth.showPassword` | Show password | הצגת הסיסמה |
| `auth.hidePassword` | Hide password | הסתרת הסיסמה |

The provider names "GitHub" and "Google" are brand names and are not translated.

## 8. Add to the promptpit-design skill

Add a section like this to `.claude/skills/promptpit-design/SKILL.md`:

```
## Sign-in pages and Pit

- Rules: docs/design/SIGN-IN.md; mockups: docs/design/sign-in.html.
- /welcome and /welcome/create only: --brand-soft page, frosted card (--bg at 72% with a 24 px blur),
  display title 36/800 (30 under 640 px; the only size outside the scale), Pit on the other side with confetti.
- Provider buttons sit below the submit, side by side: logo + brand name, accessible name "Continue with ...".
- Pit (src/design/Mascot.tsx, source docs/design/mascot/pit-themed.svg): token colours, never mirrored,
  decorative (aria-hidden) on these pages, no extras under 200 px.
```
