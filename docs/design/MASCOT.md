# Pit in the app

| | |
|---|---|
| Status | Owner decision 2026-12-10. Folded into `docs/SPEC.md` §6 and §7. |
| Builds on | `SIGN-IN.md` §5: what Pit is, its geometry and its colour tokens. Everything there applies here. |
| Mockups | `docs/design/pit-in-app.html` (home for a new member, no alerts, no friends, offline light and dark, not found in Hebrew, the expressions, and the loading screen in light, dark and Hebrew with its walk cycle) |
| Files | `docs/design/mascot/`: `pit-<expression>-themed.svg` (token colours, the component source), `pit-<expression>.svg` (light colours), `pit-<expression>-512.png` (transparent, for slides), `pit-walk-themed.svg` (the walk, with its CSS animation inside) and `pit-walk.gif` (a preview) |
| Unchanged | Colour tokens, logos, icons, fonts, the network layout, the post card, every existing string, every behaviour |

## 1. The rule

Pit appears **only where a screen would otherwise be empty, where something went wrong, or while the app starts**, plus one card that welcomes a new member, **and one owner exception (2026-12-16): Pit, thinking, inside the chat bubble button** beside the dock (SPEC §6.14; §2, `thinking`). The bubble's Pit does not count toward "never more than once on a screen", so an empty-state Pit may show on the same page. Pit is never in the feed, post cards, comments, dialogs, sheets, toasts, menus or forms, and never more than once on a screen. While pages, lists and cards load inside the app, skeletons show, not Pit. Once a list has content, Pit is gone. Inside the app Pit moves in one place only: the loading screen when the app starts (§5). It also walks on the sign-in pages (owner decision 2026-12-11, SIGN-IN.md §5).

## 2. Expressions

| Expression | Face and pose | Extra | Used for |
|---|---|---|---|
| `wave-card` | smiling, waving, holding a prompt card | heart and play badges (only 200 px and wider) | sign-in pages, the new-member card |
| `wave` | smiling, waving | none | empty lists |
| `rest` | eyes closed, arms down | "z z" in `--brand-text` | no alerts (all caught up) |
| `offline` | worried, hands out | no-wifi badge (`--tint-blush` circle, lucide `WifiOff` in `--on-tint`) | offline |
| `error` | worried, hands out | none | a screen that failed to load |
| `lost` | eyes to one side, wavy mouth, hands out | "?" in `--brand-text` | page, profile or post not found |
| `thinking` | eyes glancing up, left brow level and right brow raised, a slanted "hmm" mouth, one hand on the chin (in front) and the other arm hanging | a thought cloud with two trail dots up and to the right, cloud filled with `--brand-soft` (the one place `--brand-soft` is used in Pit), outline `--brand-line` | the chat bubble beside the dock (SPEC §6.14, owner exception, §1) |
| `walk` | smiling, walking in place, arms swinging (animated, §5) | dashed ground in `--brand-line` sliding under it | the loading screen when the app starts, and the sign-in pages |

`src/design/Mascot.tsx` (from the sign-in work) takes an `expression` prop with these eight values, plus `size` and, for the still ones, `crop="head"` (a square crop of the head, the chin hand and the thought cloud, viewBox `112 -28 272 272`, so the face stays readable at 52 px; `walk` ignores it). The shapes for each are in `pit-<expression>-themed.svg` (`pit-walk-themed.svg` for `walk`); the body, head, antenna, feet and floor shadow are shared, and only the face, the arms and the extra change. `walk` is the only animated expression. Pit is never mirrored in Hebrew, and it is `aria-hidden` everywhere in the app: the text next to it carries the message.

## 3. Empty and problem states

- **Layout:** a centred column: Pit, then a title (18 / 600), a line of explanation (16, `--muted`, max 300 px) and at most one action. Pit is 170 px wide on phones and 200 px from 640 px. Inside a card or a tab panel (the profile's Posts or Friends tab), Pit is 120 px and the column has 32 px padding.
- **One action:** the next step is the primary button (Find people, Back to feed). Retry is a secondary button with lucide `RotateCw`.
- **Where each state shows:**

| Screen | Expression | Title (existing key) | Explanation | Action |
|---|---|---|---|---|
| Alerts, none | `rest` | `alerts.empty` | `alerts.emptyHint` (new) | none |
| Feed, Friends tab, no friends | `wave` | `feed.empty.noFriends` | `feed.empty.noFriendsHint` (new) | Find people (`feed.empty.findPeople`) |
| Feed, Friends tab, friends but no posts | `wave` | `feed.empty.friends` | none | none |
| Feed, a filter with nothing | `wave` | `feed.empty.prompts` / `feed.empty.projects` | none | Clear filter (`feed.clearFilter`), secondary |
| Profile, no posts / no friends | `wave` (120 px) | `profile.noPosts` / `profile.noFriends` | none | none |
| People, nobody else | `wave` | `people.empty` | none | none |
| Any data screen, offline | `offline` | `states.offline` | `states.offlineHint` (new) | Retry, secondary |
| App start with no connection and no session (`OfflineNotice`) | `offline` | `auth.error.offline` | none | none (it clears itself when back online) |
| Any data screen, failed to load | `error` | `states.loadError` | none | Retry, secondary |
| Route not found | `lost` | `notFound.title` | `notFound.body` | Back to feed (`notFound.backToFeed`) |
| Profile or post not found | `lost` | `profile.notFound` / `post.notFound` | none | Back to feed |

- The shared empty and problem components in `src/components/DataStates.tsx` get an optional `mascot` prop, so every screen above uses the same pieces.

## 4. The new-member card (home)

- **When:** the signed-in person has no posts yet. It disappears with their first post; there is no dismiss button and nothing is stored.
- **1120 px and up:** the first card in the side column, above Live this week. A 140 px `--brand-soft` panel (12 px radius) with Pit (`wave-card`, 132 px, no badges) standing at its bottom edge, then the title (16 / 600), the explanation (14, `--muted`) and a full-width primary button "Share a prompt" (lucide `Terminal`) that opens the composer with the prompt type chosen.
- **Under 1120 px:** the same card sits at the top of the feed column, under the composer card (phones: under the tabs). Pit is 88 px at the inline-start of the card, with the text and button beside it.
- On home it is the view's one primary action. The "N new posts" pill, when it shows, keeps its place.

## 5. The loading screen (Pit walks)

- **Where:** only the full-screen loading while the app starts and reads the session (today `ShellSkeleton` in `src/features/auth-ui/states.tsx`, used by `RequireSession`). It is not part of any page: it shows for a moment whenever someone opens or reloads PromptPit at any address, and then the page they asked for appears (the feed, a post, a profile, People, Alerts or Settings), or the sign-in page if they are signed out.
- **Not on:** the feed, the post page, People, profiles, Alerts, Settings, the composer, onboarding, or the sign-in and create-account pages. Moving between pages inside the app shows no Pit: pages, lists and cards keep their skeletons, forms keep `FormSkeleton`, and the sign-in pages keep the waving Pit and the Sign in button's own busy state.
- **No flash:** for the first 400 ms only the empty page background shows. If the session arrives by then, nothing else appears. After 400 ms Pit walks until loading ends, and the app then replaces the screen at once (no exit animation).
- **Layout:** `--brand-soft` page, full height. The Ring P mark and wordmark in a 44 px row at the top inline-start (padding 28 px by 40 px; 12 px by 16 px under 640 px). Centred in the rest: Pit (`walk`, 260 px wide from 640 px, 200 px below), a 20 px gap, then "Loading" (`auth.loading`, 16 / 500, `--muted`). The container keeps `role="status"` named "Loading"; Pit is `aria-hidden`.
- **Motion:** plain CSS transforms on the SVG's parts, no JavaScript timers and no library. One step pair takes 0.8 s:

| Part | Motion |
|---|---|
| Ground | dashes (24 by 4, every 48 units, `--brand-line`) slide 48 units to the left per 0.8 s, linear, so Pit seems to walk forward while staying in place |
| Feet | each foot steps back 8, lifts 18 at 30% while moving forward, lands 10 ahead at 55%, then slides back; the second foot runs half a cycle later |
| Body, head and arms | bob down 3 and up 5 twice per cycle (0.4 s), and tilt 2.5° each way around the feet once per cycle |
| Arms | each swings between out (20°) and almost down (-6°) around its shoulder, the right arm half a cycle later, so both always stay outside the body |
| Antenna | wobbles 10° each way every 0.4 s, 0.1 s behind the body |
| Eyes | blink once every 3.2 s |

  The keyframes and classes are in `docs/design/mascot/pit-walk-themed.svg`; move them into the component's stylesheet.
- **Reduced motion:** with `prefers-reduced-motion: reduce` every part stops and Pit stands still next to the text.
- **Direction:** Pit walks to the right in both languages and is never mirrored, like the logo. The wordmark row moves to the right in Hebrew.
- **Spec:** this is the one exception to SPEC §7.3 ("motion only in response to the user"), approved by the owner on 2026-12-10 for this screen only.

## 6. New strings (en / he)

| Key | English | Hebrew |
|---|---|---|
| `feed.start.title` | Share your first prompt | שיתוף הפרומפט הראשון |
| `feed.start.body` | Your cohort sees it on their feed. Start with a prompt you used this week. | המחזור יראה אותו בפיד. אפשר להתחיל מפרומפט מהשבוע האחרון. |
| `feed.start.action` | Share a prompt | שיתוף פרומפט |
| `alerts.emptyHint` | Likes, comments and friend requests show up here. | לייקים, תגובות ובקשות חברות יופיעו כאן. |
| `feed.empty.noFriendsHint` | Add people from your cohort to see their posts here. | אחרי הוספת אנשים מהמחזור, הפוסטים שלהם יופיעו כאן. |
| `states.offlineHint` | Your feed comes back when you're online again. | הפיד יחזור כשיהיה חיבור לרשת. |

## 7. Add to the promptpit-design skill

Add a section like this to `.claude/skills/promptpit-design/SKILL.md`, next to the sign-in one:

```
## Pit in the app

- Rules: docs/design/MASCOT.md; mockups: docs/design/pit-in-app.html.
- Pit only where a screen would otherwise be empty or something went wrong, plus the new-member card on
  home. Never in the feed, post cards, dialogs, toasts or forms; never twice on a screen; skeletons while
  pages and lists load.
- <Mascot expression="wave-card|wave|rest|offline|error|lost|thinking|walk" size={...} crop="head"? />, aria-hidden, never mirrored.
- Pit walks on the app-start loading screen (MASCOT.md §5, after 400 ms) and on the sign-in pages, stands still
  with reduced motion, and moves nowhere else. One exception to the rule above: the chat bubble button holds
  <Mascot expression="thinking" crop="head" size={52} /> (owner decision 2026-12-16).
- Empty and problem states use DataStates with the mascot prop: Pit, title 18/600, one muted line, at most
  one action (next step primary, Retry secondary).
```
