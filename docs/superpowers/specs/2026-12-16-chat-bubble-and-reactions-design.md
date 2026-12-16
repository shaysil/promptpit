# Chat bubble and reactions: design

Date: 2026-12-16. Status: owner request 2026-12-16 ("do the recommended without waiting"). Cite as "UX-spec §n".

It amends SPEC §6.7, §6.4.3, §6.10, §6.11, §6.14, §7.3, §7.4, §7.6, §8.3 to §8.5 and §13.1, `docs/design/MASCOT.md`, `docs/design/NETWORK.md` and CLAUDE.md. The amendments are written by the last task (PLAN UX.11), not by the builders of the other tasks.

**Order:** it comes after the Code market (MK) UI tasks, because it shares the shell, the i18n files, `ActionBar`, `PostCardView`, `PostMenu` and the alerts code with them. The data tasks (UX.1 to UX.5) share no file with MK.9 to MK.16 and may run in a second worktree beside them. The details are in the PLAN section.

## 1. Owner requests and the decisions made

The owner asked for two updates:

1. **Chat bubble (web and desktop):** "Chat bubble on the web version shows an icon of the mascot thinking, and when you click on it, it opens the chat history."
2. **Reactions:** "When you hold the like button, add the option to select a few emojis."

The owner said to take the recommended choice without waiting. **Every row below is an orchestrator decision (recommended); the owner may change it.** A change to a row changes only the task named in the last column.

| # | Decision | Task |
|---|---|---|
| D1 | The bubble shows from **1120 px**, the same width as the dock, and is hidden on `/messages*`. Below 1120 px nothing changes (the Messages item of the tab bar or top bar stays the way in). | UX.6 |
| D2 | The bubble sits at the **inline-end, bottom** of the viewport, as the lowest item of the dock's rail. Heads stack above it; chat windows stand at its inline-start. Nothing is covered. It follows the language direction (the left in Hebrew). | UX.6 |
| D3 | Clicking it opens a **panel above it with the conversation list** ("Recent chats", the same rows as the top-bar popover and `/messages`, "See all in Messages"). Choosing a row opens that chat as a **dock window**. It is not a new page and not a new kind of window. | UX.6 |
| D4 | The bubble shows the **unread badge**: the same number as the Messages nav item (unread conversations, muted ones not counted, "99+" above 99). | UX.6 |
| D5 | **Owner exception to MASCOT.md §1** ("Pit never appears in buttons, dialogs, ..."): Pit appears **inside the chat bubble button** with the new `thinking` expression. It does not count as "once per screen": an empty-state Pit may show on the same page. | UX.5, UX.6, UX.11 |
| D6 | The bubble Pit is a **head-and-shoulders crop** of the full drawing (`crop="head"`), so the face and the thought cloud stay readable at 52 px. | UX.5 |
| D7 | The bubble has **no ambient animation** (SPEC §7.3). Hover and press change the fill only. The panel fades open (fade only with reduced motion). | UX.6 |
| D8 | The bubble is a floating control: it carries the **card shadow**, like the dock windows, and is neutral (`--brand-soft`, not solid `--brand`). Only its unread badge is violet. | UX.6 |
| D9 | The reaction set has **six** reactions: `like`, `laugh`, `wow`, `fire`, `celebrate`, `insight`. The recommended set was 👍 ❤️ 😂 😮 🔥 🎉. **Changed on purpose:** the Like button today is a violet heart (lucide `Heart`), not a thumbs-up, so `like` **stays the lucide heart** and `love` is dropped (a red heart next to a violet heart would be two hearts). The sixth is 💡 `insight`, which fits a course where people share prompts. | UX.1 |
| D10 | **Owner exception to SPEC §7.3 ("lucide icons only, no emoji")**, for the five emoji reaction glyphs only. They are system emoji (no new font, no image). No other emoji anywhere in the UI. | UX.7, UX.11 |
| D11 | **One reaction per person per post.** Choosing another replaces it; the row keeps its `created_at`. Tapping Like with any reaction set removes it. | UX.2 |
| D12 | **A tap on Like is the `like` reaction**, as today. The picker opens with **press and hold (500 ms)** on touch and mouse, with **hover for 500 ms** on a device that hovers, and from the keyboard with **ArrowUp** on Like (also the Menu key and Shift+F10, which fire `contextmenu`). | UX.7 |
| D13 | Choosing the reaction you already have does nothing (it is idempotent). Taking it back is the Like tap. | UX.7 |
| D14 | The post shows the **top 3 reactions** (most people first, ties in the fixed order of D9) as overlapping circles, then the likers line and the **total count** as today. A post with only `like` reactions looks exactly as it does today. | UX.8 |
| D15 | The likers list shows **each person's reaction** and has **tabs** (All, then one tab per reaction that exists, with its count). | UX.8 |
| D16 | Alerts stay **one `like` type** with the same grouping. The text says "reacted {glyph}" when every actor in the group used one non-`like` reaction, "reacted" with no glyph when they differ, and the old "liked your post" when all are `like`. A changed reaction makes no new alert and does not move the group. | UX.3, UX.8 |
| D17 | Data model: **one column `likes.reaction`** (`text not null default 'like'`, a CHECK list), one migration, backward compatible. Counters (`posts.like_count`) stay the total of all reactions. | UX.2 |
| D18 | API: `PUT /posts/:id/like` takes an **optional JSON body `{ reaction }`** (none means `like`). `DELETE` is unchanged. Responses grow, nothing is removed. | UX.1, UX.2 |
| D19 | **Posts only.** Comments get no reactions for now. | none |
| D20 | Reaction glyphs live in **one file** (`shared/rules/reactions.ts`, as `\u{...}` escapes). Accessible names are i18n keys in en and he. The database stores ids, never emoji. | UX.1 |
| D21 | The Hebrew term for the feature is **"תגובות אימוג'י"** ("תגובה" alone is the comment). | UX.7, UX.8 |
| D22 | The **Alerts preference** `like` keeps its name and now covers reactions; only its label changes ("Likes and reactions on your posts"). | UX.8 |
| D23 | **Production needs `npm run db:migrate -- --remote` by the owner before the new code is deployed** (the column must exist). The old code keeps working against the new column. | UX.12 |

## 2. Goals
- A round launcher at the corner of the desktop screen that shows Pit thinking, opens the list of chats and starts a chat window, with the unread count on it.
- Six reactions on a post, chosen by holding Like, with a keyboard path and a screen-reader path.
- The same offline, optimistic and live behaviour as likes have today.

## 3. Non-goals
- The bubble below 1120 px, a bubble on `/messages*`, a draggable or dismissible bubble, a bubble setting.
- A new chat window type, a second conversation list, sounds, a pulsing or bouncing bubble.
- Reactions on comments, on chat messages or on market listings. Custom or more than six reactions, skin tones, a reaction picker with search.
- Per-reaction alert preferences, push alerts.
- A new emoji font, emoji images, or emoji in any string other than the five reaction glyphs.

## 4. Anti-goals (a failure even if it "works")
- A bubble that covers a dock window, a head, a toast, the install banner or the page's last row of content.
- A bubble that is only a mouse target: it must be a real button with a name, a count, a focus ring and Escape.
- A reaction picker that only opens with a long press or hover: a keyboard or screen-reader person must be able to react with a non-`like` reaction.
- A long press that also likes the post, or selects text, or opens the browser's context menu on a phone.
- Two reactions from one person on one post, or a count that differs from the rows.
- A changed reaction that sends a second alert, or moves a read alert back to the top.
- Emoji used as decoration or in labels, or a glyph the screen reader reads as "face with tears of joy" in the middle of a sentence.
- A change to the look of a post that only has plain likes.

## 5. Constraints
- The data-layer boundary, i18n, tokens, logical CSS, the `dir` rules, `promptpit-design` and one violet action per view all apply (CLAUDE.md).
- Reactions are accessible names in both languages; Hebrew plurals use `_one` / `_two` / `_other`; Hebrew copy is impersonal.
- Targets are at least 44 x 44 px, WCAG 2.2 AA, `prefers-reduced-motion` respected.
- Pit is never mirrored and is `aria-hidden`; the bubble's text name carries the meaning.
- No new dependency. The picker uses the Base UI popover that is already in `src/components/ui/popover.tsx`.

## 6. Feature A: the chat bubble

### 6.1 Where and when
- **Width:** from 1120 px (`useThreeColumns()`), exactly where the dock exists. It is part of `ChatDock`, so it is hidden on `/messages*`, when nobody is signed in, and below 1120 px. It is lazy-loaded with the dock (SPEC §10.2).
- **Below 1120 px:** nothing changes. Phones keep the Messages tab; 640 to 1119 px keeps the Messages item of the top bar (a link to `/messages`).
- **Top-bar Messages item at 1120 px and up:** unchanged (it opens the same list in a popover). The bubble is a second way in, in reach of the thumb and the pointer.

### 6.2 Position
- The dock root already stands `fixed inset-x-0 bottom-0`, `justify-end`, `pe-4`, with the windows side by side and a rail of heads at the inline-end. The bubble is the **lowest item of the rail**: the rail is `flex-col-reverse`, so the bubble is its first child, 56 px wide, with 16 px under it (the rail's `pb-4`). Heads stack **above** the bubble.
- Chat windows stand at the inline-start of the rail, bottom-aligned as today. The bubble is in the rail, so it never overlaps a window or a head. The dock always has a rail, so the windows move 68 px (56 plus the 12 px gap) toward the inline-start compared with today.
- **Direction:** logical CSS only. In Hebrew the bubble is at the left corner. Pit inside is never mirrored.
- **Page clearance:** `--dock-clearance` (set by `Dock`) becomes the larger of 440 px (when a window is open) and 88 px (the bubble and its 16 px) plus 56 px for each head (so one head 144 px, two heads 200 px). The page's bottom padding, the toasts and the install banner already read it.
- **Layers:** the dock stays at `z-40`. Modal dialogs, sheets and viewers are above it and make the page inert, so the bubble is inert under them. Toasts keep their place via `--dock-clearance`.

### 6.3 Look
- A 56 px circle button. Fill `--brand-soft`, 1 px border `--brand-line`, `--card-shadow` (D8). Hover and press: the fill moves one step (`--surface-hover` if the token exists, else `--brand-line` at 40%). Focus: the 2 px `--ring` outline with a 2 px offset. Never solid `--brand`.
- Inside: `<Mascot expression="thinking" crop="head" size={52} />`, clipped by the circle (`overflow-hidden rounded-pill`). Until the drawing has loaded, the circle stays empty (the `PitBox` placeholder of `Mascot`), so the button never jumps.
- **Badge:** the shared `Badge variant="brand"` at the top inline-end corner (`-top-1 -end-1`), 18 px high, "99+" above 99, hidden at 0. It is the one violet item of the bubble (the unread badge is on the allowed list).
- **Light and dark:** only tokens, so both themes follow. Pit's fixed white face stays white in dark mode, as everywhere.
- **No motion at rest** (D7). Pit does not blink, bob or wave. The press has no transform.

### 6.4 What it opens
- A **panel** (Base UI popover, non-modal), `side="top"`, `align="end"`, `sideOffset` 8 px, 320 px wide, max height `min(360px, 100dvh - 200px)` plus the title row and the footer link. It lists the conversations exactly as the top-bar popover does (title "Recent chats", rows of avatar, name, one-line preview, unread dot, presence dot, "See all in Messages" link). The list code is **extracted once** (`DockListPanel`) and used by both popovers, so rows, states (loading, offline, error, empty) and a11y stay identical.
- **Choosing a row:** closes the panel and opens that chat as a dock window (`dockStore.open(id)`); the focus moves into the window's message box (as the dock already does for a new window). "See all in Messages" goes to `/messages`.
- **Closing:** Escape, a click outside, or the bubble again. Escape returns the focus to the bubble. The panel may overlap the lowest part of the windows while it is open (it is a transient layer).
- **Live:** the list is the same query as the page (`useConversations()`), so new messages, reads and presence update it while it is open. It reads the list only while it is open.
- **Offline:** the panel shows "You're offline" as the popover does. The bubble stays.

### 6.5 Accessibility
- A real `<button type="button">`. Accessible name: "Open chats" (`dock.bubble.open`); with unread, "Open chats, 3 unread conversations" (`dock.bubble.openUnread_*`). The badge text is `aria-hidden`; the name carries the count. `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls` the panel.
- The panel is `role="dialog"`, non-modal, labelled by its title. Tab goes from the bubble into the panel's rows and on; Shift+Tab goes back. The focus is not trapped.
- Pit is `aria-hidden`; the button is 56 px (above 44 px). The focus ring and the badge contrast follow the existing tokens (no new pair).
- Keyboard order: the dock is the last landmark in the DOM, as today, so the bubble is the last stop of the page.
- Reduced motion: no transition at all on the bubble; the panel opens without a scale (fade only).

## 7. The new expression: Pit thinking

Files (the pattern of `docs/design/mascot/`): `pit-thinking-themed.svg` (the source of the component, token colours), `pit-thinking.svg` (light colours), `pit-thinking-512.png` (transparent, 512 px), and a new card in `docs/design/pit-in-app.html` (light and dark). The drawing is added to `src/design/MascotStill.tsx` as `thinking` (one more entry of `EXPRESSIONS`, and `'thinking'` in `PIT_EXPRESSIONS` after `lost`, before `walk`).

It uses the shared parts unchanged (floor shadow, feet, body, antenna with its violet tip, head ring with the white face; viewBox `0 0 360 370`) and changes only the face, the arms and the extra. Coordinates are in that viewBox; fills and strokes are the same as the other expressions (`FIXED.feature` for the features, `FIXED.cheek` for the cheeks, `FIXED.white` for highlights, `var(--ink)` for arms and hands).

**Face** (the head's white disc is centred at (214, 140), inner radius 63):
- **Eyes** glance up toward the thought cloud: two ellipses `rx=9 ry=12` at **(194, 129)** and **(244, 129)** (the smiling eyes are at (190, 134) and (240, 134), so they move 4 right and 5 up). Highlights: circles `r=3.2` at **(197, 124)** and **(247, 124)**.
- **Brows:** the left one level, `M176 110 L 198 108`; the right one raised in an arc, `M232 102 Q 244 94 258 102`. Stroke `FIXED.feature`, width 5.5, round caps, no fill.
- **Cheeks:** the same as `smilingFace`: ellipses `rx=12 ry=7` at (170, 160) and (260, 160).
- **Mouth:** a small slanted "hmm" line rising toward the cloud, `M203 169 Q 214 166 227 160`, stroke `FIXED.feature`, width 6, round caps.

**Arms:**
- **Behind** (the arm at the viewer's left, hanging): the `rest` arm, path `M104 238 C 90 256, 84 276, 84 298`, hand circle `r=12` at (84, 304).
- **In front, hand on the chin:** path `M168 250 C 186 252, 196 240, 200 226`, hand circle `r=12` at **(201, 221)**. The hand is drawn last, over the lower edge of the head ring, as a chin rest. (Pit keeps its right-hand arm in front, like `wave` and `rest`.)

**Extra (the thought cloud, up and to the inline-end of the head, always at the right of the drawing):**
- Two trail dots: a circle `r=4` at **(286, 78)** and a circle `r=6` at **(292, 66)**, fill `var(--brand-line)`.
- The cloud: a rounded rectangle **x=286 y=10 width=64 height=40 rx=20**, fill `var(--brand-soft)`, stroke `var(--brand-line)`, width 3.
- Three dots inside it: circles `r=4` at **(304, 30), (318, 30), (332, 30)**, fill `var(--brand-text)`.
- Nothing in the extra moves.

**`Mascot` changes:** `expression="thinking"`; a new prop `crop?: 'head'` that changes the viewBox to **`112 -28 272 272`** (a square: the head ring, the antenna, the hand on the chin and the cloud; the body shows only as a stem at the bottom-left) and makes the height equal the width (`pitHeight(size, crop)`). `crop` applies to still expressions only. `data-expression="thinking"` stays on the `<svg>`. The expression is documented for the bubble only (MASCOT.md §2), but any screen may use it with the rules of MASCOT.md.

## 8. Feature B: reactions

### 8.1 The set (D9, D10, D20)

| Id | Glyph (code point) | Name en | Name he | Shown as |
|---|---|---|---|---|
| `like` | none | Like | לייק | lucide `Heart`, violet, as today |
| `laugh` | U+1F602 | Haha | מצחיק | system emoji |
| `wow` | U+1F62E | Wow | וואו | system emoji |
| `fire` | U+1F525 | Fire | אש | system emoji |
| `celebrate` | U+1F389 | Celebrate | חגיגה | system emoji |
| `insight` | U+1F4A1 | Insightful | תובנה | system emoji |

The order is the order of the picker, left to right in LTR and right to left in RTL (it follows the reading direction), and it is the tie order of the top 3. Emoji use the system emoji font through one class (`font-emoji`: `Apple Color Emoji`, `Segoe UI Emoji`, `Noto Color Emoji`, then `sans-serif`, defined once in `src/design/`), never an image. The five code points are the oldest Unicode emoji (6.0 and 6.1), so every supported browser has them.

### 8.2 The Like button
- Without a reaction: today's button (heart outline, "Like", muted). A **tap or click** sets `like` and plays the pop.
- With a reaction: `aria-pressed="true"`; the icon is the reaction's glyph (the filled heart for `like`, the emoji for the others, 20 px) and the visible label is the reaction's name ("Like", "Haha", ...); the text turns `--brand-text`. **The accessible name equals the visible label** (WCAG 2.5.3).
- A **tap on a button that is pressed** removes the reaction, whatever it is.
- The same button is used on the feed card and on the post page.

### 8.3 Opening the picker (D12)
All paths open the same picker. The picker never opens from a plain tap or click.
- **Touch and pen, and a mouse button held:** `pointerdown` starts a 500 ms timer; `pointerup`, `pointercancel` or a move of more than 10 px before it ends cancels it (so scrolling the feed never opens it). When it fires, the picker opens, and the click that ends the press is swallowed once (it must not like or unlike). On touch the browser's own long-press behaviour is off for the button (`contextmenu` is prevented for touch, `-webkit-touch-callout: none`, `user-select: none`).
- **Slide to choose (touch and mouse):** while the finger or button is still down after the picker opened, releasing over a reaction chooses it; releasing anywhere else leaves the picker open for a tap.
- **Hover (only where `(hover: hover) and (pointer: fine)` matches):** resting the pointer on Like for 500 ms opens it. It stays open while the pointer is over the button or the picker, and closes 300 ms after the pointer leaves both.
- **Keyboard:** with focus on Like, **ArrowUp** opens the picker and moves the focus to the current reaction (or to `like`). The **Menu key and Shift+F10** (the `contextmenu` event of a keyboard) do the same. Like has `aria-keyshortcuts="ArrowUp"` and a visually hidden description "Hold, or press the up arrow, for more reactions" (`reactions.hint`).
- **Screen readers on touch:** the screen reader's own "double-tap and hold" sends a long press, which opens the picker and moves the focus into it.
- Constants live in `REACTIONS_UI` (`holdMs: 500`, `hoverOpenMs: 500`, `hoverCloseMs: 300`, `moveCancelPx: 10`).

### 8.4 The picker
- A **pill** (radius pill, `--card` surface, 1 px `--line`, the popover shadow), six buttons in a row, 8 px padding, no gaps beyond the buttons' own hit area. Each button is **44 x 44 px**, the glyph 28 px (the `like` heart 24 px, violet `fill-current`). The current reaction has a `--brand-soft` ring.
- **Placement:** above the Like button (`side="top"`), its inline-start edge aligned with the button's inline-start edge (`align="start"`, 8 px collision padding), so on a 390 px phone it never leaves the screen. In Hebrew it opens toward the left. If there is no room above, it flips below.
- **Roles:** `role="menu"` named "Choose a reaction" (`reactions.pickerLabel`); each option is a `role="menuitemradio"` with `aria-checked`, named by the reaction ("Haha"). The rest of the page stays operable; the picker is not modal.
- **Keys inside:** Left and Right arrows move by **visual direction** (so in Hebrew Right moves toward the inline-start); Home and End; Enter or Space chooses; **Escape closes and returns the focus to Like**; Tab closes (the focus continues from Like). With a pointer the focus is not stolen from the page.
- **Tooltip:** the hovered or focused option shows its name above it (14 px, `--ink` on `--bg`, `aria-hidden`; the name is the button's accessible name).
- **Choosing:** chooses that reaction (D11, D13), closes the picker, plays the pop on the new glyph (fade only with reduced motion), and returns the focus to Like when the choice was made by keyboard.
- **Motion:** the picker fades and scales from 95% in 120 ms; with reduced motion, an instant appearance or a plain fade. No staggered entrance.

### 8.5 What the post shows (D14)
- **Counts row:** where today's single 20 px violet heart circle stands, a post with at least one non-`like` reaction shows up to **3 circles** of 20 px, overlapping by 6 px toward the inline-end, each with a 2 px ring in the card colour, in order of count then the set's order: `like` is the violet circle with the white heart (as today); an emoji is a `--bg` circle with the glyph at 12 px. A post with only `like` reactions shows the single violet circle exactly as today (the server sends no `topReactions` for it). The circles are `aria-hidden`.
- **Likers line and count:** unchanged in layout. The accessible name changes from "... like this" to "... reacted to this" when any non-`like` reaction exists (`postCard.reactors.*`). The fallback with no name (not loaded yet) says "N reactions" in that case (`postCard.reactions_*`) and "N likes" otherwise.
- Tapping the counts row's likers line opens the likers list (8.6) as today.

### 8.6 The likers list (D15)
- `?view=likers&post=<id>` as today. Title "Reactions". The list gets a **tab row** under the title: "All" and one tab per reaction that has people, each with its glyph and count (for example "Fire 3"), in the set's order. The tab list is `role="tablist"`, arrow keys move, the panel is the list. It scrolls sideways on a phone; targets stay 44 px. With only `like` reactions there is one tab, so the row is hidden and the dialog looks as today.
- Each row gets the person's **reaction badge** at the end of the avatar (a 20 px circle as in 8.5, `aria-hidden`) and, for screen readers, "Reacted: Haha" as part of the row's description. The friend and Message buttons are unchanged.
- The server sends every row (up to `LIST_MAX` 500) and the per-reaction counts; the client filters by tab. The tab counts come from the server, so they are right past 500.

### 8.7 Alerts (D16, D22)
- One `like` alert per post (grouping, the unread merge, the unlike removal and the alert preference are unchanged). When the list is built the server adds `reaction` to each `like` alert: the one reaction all current actors of the group used, or `'mixed'`. The text:

| Group | Text (single actor) |
|---|---|
| all `like`, or no data | "Omar liked your post" (today's `alerts.like.*`) |
| everyone used `fire` | "Omar reacted 🔥 to your post" (`alerts.reaction.*`, glyph passed as `{{glyph}}`) |
| different reactions | "Omar reacted to your post" (`alerts.reactionMixed.*`) |

  Pairs and "and N others" follow the same pattern as `alerts.like.*`. The glyph is wrapped in the bidi isolate helper so it stays in place in Hebrew.
- A person who changes their reaction creates **no new alert** and does not move or unread the group (D16). The Alerts list shows the new glyph the next time it loads. Un-reacting still removes the person from an unread group.
- The Settings toggle is the same `like` preference; its label is "Likes and reactions on your posts".

### 8.8 Live, offline and optimistic (the rules of likes today)
- **Optimistic:** a reaction shows at once on the button and in the count (one more when you had none, no change when you replace one). The top-3 circles change when the server answers (it sends the new `topReactions` in the result), not before.
- **One request at a time per post; the last choice wins** (the channel logic of `src/data/http/likes.ts`, generalised from a boolean to `Reaction | null`). Rapid taps and choices send at most one request in flight, then one more with the last wish. Failures roll back to the confirmed reaction and show one toast; offline shows "You're offline", as now.
- **Live:** `post.counts` carries the new top reactions; other tabs and people see the circles and counts change; the person's own event is ignored (as today); the likers list refreshes when it is next opened.
- A reaction is a like for **counts and alerts**: `posts.like_count` is the number of rows.

## 9. Technical design

### 9.1 Shared rules, types and wire (D9, D17, D18, D20)
- `shared/rules/reactions.ts`: `REACTIONS = ['like', 'laugh', 'wow', 'fire', 'celebrate', 'insight'] as const`, `type Reaction`, `DEFAULT_REACTION = 'like'`, `REACTION_GLYPH` (the five code points, as `\u{...}`; no entry for `like`), `isReaction`, `topReactions(counts: Partial<Record<Reaction, number>>, max = 3): Reaction[]` (count descending, ties by set order, zero counts dropped), `nextAfterTap(current: Reaction | null): Reaction | null` (null gives `like`, anything gives null), `reactionSummary(alertReactions: Reaction[]): Reaction | 'mixed' | null`, `REACTIONS_UI`.
- `shared/domain/schemas.ts` and `types.ts`: `reactionSchema = z.enum(REACTIONS)`; `Post.topReactions?: Reaction[]` (at most 3; **absent when the post has only `like` reactions or none**); `Like.reaction: Reaction`.
- `shared/data-api.ts`: `likeBodySchema = z.strictObject({ reaction: reactionSchema.optional() })` (an empty body and no body both mean `like`); `LikeResult { liked; likeCount; reaction?: Reaction; topReactions?: Reaction[] }` (`reaction` only when `liked`); `GET /posts/:id/like` answers `{ liked: boolean; reaction?: Reaction }`; `FeedPageWire.reactionOf: Record<string, Reaction>` (only the posts the caller reacted to with something **other than** `like`; `likedIds` is unchanged and still lists every reacted post, so absence in `reactionOf` for a liked id means `like`); `LikerWire { user: User; reaction: Reaction }`; `LikersWire { items: LikerWire[]; counts: Partial<Record<Reaction, number>> }`; `PostWire` carries `reactionOf` for the one post; `NotificationWire.reaction?: Reaction | 'mixed'` (only on `like` alerts).
- `shared/realtime/events.ts`: `post.counts` gains `reactions: z.array(reactionSchema).max(3).optional()` (absent means no non-`like` reaction).

### 9.2 Data model (D11, D17)
- `likes.reaction text not null default 'like'` with `CHECK (reaction in ('like','laugh','wow','fire','celebrate','insight'))` named `likes_reaction_valid`. No new index: counts per reaction read the `(post_id, user_id)` primary key range. One migration (`drizzle/NNNN_reactions.sql`, generated with `db:generate -- --name reactions`, reviewed). Adding a column with a constant default is a metadata change in Postgres 18 and the old server code ignores it, so the order of deploy is: **migrate, then deploy**.
- `posts.like_count` stays the number of rows (`recountLikes`), so every counter test still holds.

### 9.3 Server (D11, D16, D18)
- `createLikesServer.like(me, postId, reaction = 'like')`, inside the post-row lock: no row, insert it (alert, `post.counts`, as today); a row with another reaction, update the reaction only (`created_at` kept; **no alert, no `alert.changed`**, `post.counts` with the new top reactions; the counter does not change); the same reaction, nothing. It returns `{ likeCount, reaction, topReactions }`.
- `unlike` is unchanged.
- `topReactions(db, postIds)`: one grouped query for the ids of a page (`select post_id, reaction, count(*) ... group by 1, 2`), then `topReactions()` from the rules. `postCounts` for the event uses the same query for one post.
- Feeds, `GET /posts/:id`, user post lists: fill `Post.topReactions` (only when a non-`like` reaction exists) and `reactionOf` (the caller's non-`like` reactions among the ids).
- `likers(postId)` returns `LikersWire` (newest first, at most 500) with `counts` from one grouped query.
- Notifications list: for `like` rows, `reaction` is computed in the same query that builds the list: if every current actor still has a `likes` row, `case when count(distinct reaction) = 1 then min(reaction) else 'mixed' end`, else the remaining actors' value.
- Seed: about a quarter of the seeded likes get a non-`like` reaction (fixed by index, so the seed stays deterministic); "Simulate activity" picks reactions the same way.

### 9.4 Client (D12, 8.8)
- `LikesRepo`: `toggle(actorId, postId)` keeps its meaning (a tap, `nextAfterTap`); new `react(actorId, postId, reaction)` sets or replaces; `hasLiked` stays; new `myReaction(userId, postId): Promise<Reaction | null>`; `likers(postId)` returns `LikersWire`. Both `toggle` and `react` use the same per-post channel (8.8): `Channel.confirmed`, `desired` and `shown` become `Reaction | null`, and the loop sends `PUT { reaction }` or `DELETE`.
- Cache: `keys.hasLiked(postId)` is replaced by a key whose data is `Reaction | null`; the hooks `useHasLiked(postId)` (boolean, unchanged for callers) and new `useMyReaction(postId)` read it. `patchPost` also writes `topReactions`. The feed and post page seed this cache from `likedIds` and `reactionOf`.
- Hooks: `useReact(postId): (reaction: Reaction) => void` beside `useToggleLike(postId)`, with the same one-toast failure rule.
- `realtime.ts`: `post.counts` also patches `topReactions` (own events ignored).

### 9.5 UI parts
- `src/features/post-card/ReactionPicker.tsx` (the popover and its keys), `useReactionTrigger.ts` (press, hold, hover and keyboard to "open", pure of data), `ReactionGlyph.tsx` (the heart or the emoji, one place), `ReactionStack.tsx` (the counts row's circles), `ActionBar.tsx` (the Like button), `LikersLine.tsx`, `src/features/engagement/LikersDialog.tsx` (+ tabs), `src/features/alerts/describe.ts` and `AlertItem.tsx`.
- Bubble: `src/features/chat-dock/ChatBubble.tsx`, `DockListPanel.tsx` (extracted from `DockListPopup.tsx`), `Dock.tsx` (the rail, the clearance), `src/design/Mascot.tsx` and `MascotStill.tsx`.

## 10. New strings (en / he)

Hebrew copy is impersonal and uses "תגובות אימוג'י" (D21).

| Key | English | Hebrew |
|---|---|---|
| `dock.bubble.open` | Open chats | פתיחת הצ'אטים |
| `dock.bubble.openUnread_one` | Open chats, {{count}} unread conversation | פתיחת הצ'אטים, שיחה אחת עם הודעות שלא נקראו |
| `dock.bubble.openUnread_two` (he only) | | פתיחת הצ'אטים, שתי שיחות עם הודעות שלא נקראו |
| `dock.bubble.openUnread_other` | Open chats, {{count}} unread conversations | פתיחת הצ'אטים, {{count}} שיחות עם הודעות שלא נקראו |
| `reactions.pickerLabel` | Choose a reaction | בחירת תגובת אימוג'י |
| `reactions.hint` | Hold, or press the up arrow, for more reactions | לחיצה ארוכה או חץ למעלה לתגובות אימוג'י נוספות |
| `reactions.name.like` | Like | לייק |
| `reactions.name.laugh` | Haha | מצחיק |
| `reactions.name.wow` | Wow | וואו |
| `reactions.name.fire` | Fire | אש |
| `reactions.name.celebrate` | Celebrate | חגיגה |
| `reactions.name.insight` | Insightful | תובנה |
| `postCard.reactions_one` | {{count}} reaction | תגובת אימוג'י אחת |
| `postCard.reactions_two` (he only) | | שתי תגובות אימוג'י |
| `postCard.reactions_other` | {{count}} reactions | {{count}} תגובות אימוג'י |
| `postCard.reactors.solo` | {{name}} reacted to this | תגובת אימוג'י מאת {{name}} |
| `postCard.reactors.others_one` | {{name}} and {{count}} other reacted to this | תגובות אימוג'י מאת {{name}} ועוד אחד |
| `postCard.reactors.others_two` (he only) | | תגובות אימוג'י מאת {{name}} ועוד שניים |
| `postCard.reactors.others_other` | {{name}} and {{count}} others reacted to this | תגובות אימוג'י מאת {{name}} ועוד {{count}} |
| `likers.title` | Reactions | תגובות אימוג'י |
| `likers.description` | People who reacted to this post, newest first | מי שהגיבו לפוסט, מהחדש לישן |
| `likers.empty` | No reactions yet | עדיין אין תגובות אימוג'י |
| `likers.loading` | Loading the reactions | תגובות האימוג'י בטעינה |
| `likers.tabs` | Filter by reaction | סינון לפי תגובה |
| `likers.all` | All | הכול |
| `likers.tab_one` | {{name}}, {{count}} person | {{name}}, אדם אחד |
| `likers.tab_two` (he only) | | {{name}}, שני אנשים |
| `likers.tab_other` | {{name}}, {{count}} people | {{name}}, {{count}} אנשים |
| `likers.reactedWith` | Reacted: {{name}} | תגובה: {{name}} |
| `alerts.reaction.single` | {{a}} reacted {{glyph}} to your post | תגובת {{glyph}} מאת {{a}} על הפוסט שלך |
| `alerts.reaction.pair` | {{a}} and {{b}} reacted {{glyph}} to your post | תגובות {{glyph}} מאת {{a}} ומאת {{b}} על הפוסט שלך |
| `alerts.reaction.many_one` | {{a}} and {{count}} other reacted {{glyph}} to your post | תגובות {{glyph}} מאת {{a}} ועוד אחד על הפוסט שלך |
| `alerts.reaction.many_two` (he only) | | תגובות {{glyph}} מאת {{a}} ועוד שניים על הפוסט שלך |
| `alerts.reaction.many_other` | {{a}} and {{count}} others reacted {{glyph}} to your post | תגובות {{glyph}} מאת {{a}} ועוד {{count}} על הפוסט שלך |
| `alerts.reactionMixed.single` | {{a}} reacted to your post | תגובת אימוג'י מאת {{a}} על הפוסט שלך |
| `alerts.reactionMixed.pair` | {{a}} and {{b}} reacted to your post | תגובות אימוג'י מאת {{a}} ומאת {{b}} על הפוסט שלך |
| `alerts.reactionMixed.many_one` | {{a}} and {{count}} other reacted to your post | תגובות אימוג'י מאת {{a}} ועוד אחד על הפוסט שלך |
| `alerts.reactionMixed.many_two` (he only) | | תגובות אימוג'י מאת {{a}} ועוד שניים על הפוסט שלך |
| `alerts.reactionMixed.many_other` | {{a}} and {{count}} others reacted to your post | תגובות אימוג'י מאת {{a}} ועוד {{count}} על הפוסט שלך |
| `settings.alerts.like` (changed) | Likes and reactions on your posts | לייקים ותגובות אימוג'י על הפוסטים |

The old keys `likers.title`, `likers.description`, `likers.empty` and `likers.loading` change their text; every other existing key stays. `alerts.like.*` stays for all-`like` groups.

## 11. Testing (SPEC §10.3)
Each task in the PLAN lists its own tests. In short:
- **Unit:** `reactions.ts` (set, order, `topReactions` ties and zeros, `nextAfterTap`, `reactionSummary`, the source has no emoji literal), the zod bodies and wires, the event schema, `describeNotification` for every group shape.
- **Route (`*.db.test.ts`):** like with a body and without, a bad reaction `invalid_input`, replace keeps `created_at` and the counter, no second alert, no `alert.changed` on replace, `post.counts` carries `reactions`, concurrent reactions from two devices end with one row, the likers `counts`, the alert `reaction`, the migration (default `like`, the CHECK).
- **Component:** the picker (roles, arrows in LTR and RTL, Escape, Tab, focus return), the hold and hover timings with fake timers, the swallowed click, the Like button states, the counts-row stack, the likers tabs, the bubble (badge, name, panel, Escape, hidden below 1120 px and on `/messages`), Pit `thinking`.
- **E2E (desktop for the bubble; phone and desktop for reactions; en and he):** UX.10.

## 12. Review focus (UX)
1. **A hold is not a tap:** a 500 ms press opens the picker and never likes; a 499 ms press is a normal tap; a scroll that starts on Like never opens it; the swallowed click is swallowed once. UX.7.
2. **One reaction per person:** two devices react at once, replace races, double-tap and picker choice in the same second end with one row and the right count; replace sends no second alert and does not move a read alert. UX.2, UX.4.
3. **Keyboard and screen-reader path:** every non-`like` reaction can be chosen without a pointer; focus goes in and returns; the Like name equals its visible label; the hint is read. UX.7, UX.9.
4. **RTL:** the picker aligns to the button's inline-start edge, arrows move by visual direction, the glyph in an alert stays in place, Pit and the bubble are not mirrored beyond the corner they stand in. UX.6 to UX.9.
5. **Old data and old posts:** a post with only plain likes looks and reads as before (no stack, "like this", the single heart); an existing like row reads as `like` after the migration. UX.2, UX.8.
6. **The bubble covers nothing:** a window, three heads, a toast and the install banner show together at 1280 x 800 and 1120 x 700 without overlap, and the page's last card is reachable (clearance). UX.6.
7. **Emoji stay in their lane:** no emoji literal in `src/`, `shared/` other than the one file; emoji appear only in the stack, the picker, the Like button, the likers badge and alert text. UX.1, UX.11.

## 13. Left to the builder
- The exact hover fill token for the bubble (use an existing token; do not add one).
- The picker's open and close animation curve within the 120 ms and the reduced-motion rule.
- Whether the press and hover timers live in one hook or two, and how the tooltip is drawn, within 8.3 and 8.4.
- The names of cache keys, as long as the hooks in 9.4 exist with the given signatures.
- The `pit-in-app.html` layout of the new card, the PNG export tool (Playwright is installed), and fine-tuning of the thinking drawing's coordinates if a stroke collides at small sizes (keep the described composition).
