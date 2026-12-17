# Real-time updates and chat: design

Date: 2026-12-11. Status: **built; amended 2026-12-14 to match the code** (PLAN RC.24: each amendment is marked *As built*; `docs/SPEC.md` §6.14, §8.5 and the §13.1 entry of 2026-12-14 are the authority where they differ). This is Spec 2 of 3. Spec 1 is `2026-12-11-images-and-mentions-design.md`, and Spec 3 is the code marketplace.

It amended SPEC §3.2 (removed "realtime sockets" and "chat or messaging" from the non-goals), §6.1, §6.3, §6.4.3, §6.7, §6.8, §6.10, §6.11, §8.3, §8.4, §8.5, §12 and §13.1. The SPEC now carries the result: chat is §6.14. **Order (owner decision 2026-12-11):** the Render deploy shipped first, then Spec 1, then this. It reuses Spec 1's image pipeline, mention token, mention input and `mention` alert.

## Why
Polling every 30 s makes the app feel like a noticeboard, not a place where the cohort is present together. Students want to talk directly, one to one and in small project groups, about prompts and code they are building. And they want likes, comments, alerts and new posts to show up as they happen.

## Goals
- **Live updates** of chat (messages, typing, read receipts, presence), **alerts and the unread badge**, the feed's **"N new posts" pill**, and **like and comment counts and new comments** on screen.
- **1-to-1 chat between friends** and **group chats** of up to 20 members.
- Messages with text and @mentions, up to 4 images, a code or prompt block, and a shared post.
- Read receipts, a typing indicator, online presence (friends only, with an off switch), and editing or deleting your own messages.
- On desktop, a **floating chat dock**. Everywhere, a **Messages** item in the navigation with its own unread badge.
- When the socket is down (the Render free instance asleep, a phone offline), the app falls back to polling, and messages sent in the meantime are **queued and retried**.

## Non-goals
- Push notifications to the OS (still Phase 2), email digests.
- Searching messages (later), reactions on messages, replies in threads, voice and video, sending files other than images, message forwarding (apart from sharing a post).
- End-to-end encryption. Messages are private to the members, but the admin's database access can read them, as with posts.
- More than one server instance or a cross-instance message bus (see Constraints).
- Chat with people outside the cohort. A DM request flow for non-friends.

## Anti-goals (a failure even if it "works")
- A message, typing state, receipt or presence update reaching someone who is not a member of that conversation (or, for presence, not a friend who has it on).
- A message delivered twice, or lost without a visible "Not sent · Retry".
- A socket that stays open after sign-out, a password change or a block.
- The feed list jumping by itself when new posts arrive (§6.3 rule 4 stays).
- Live updates that stop working silently when the socket drops, without falling back to polling.
- A Hebrew chat that reads in the wrong direction, or code blocks that mirror.

## Constraints
- **One Node process on Render's free plan** (512 MB). An in-process hub can fan events out. Neon's pooler blocks `LISTEN/NOTIFY`, so there is no database-driven fan-out, and none is needed with one instance. Running more than one instance would need a bus (out of scope).
- The free instance **sleeps after about 15 min** without inbound traffic and takes up to about 1 min to wake. Every socket drops when it sleeps. Whether open WebSocket traffic keeps the instance awake is an owner check (PLAN RC.23, not yet recorded). Either way, 744 h a month for one instance is within the 750 free hours.
- Node has no built-in WebSocket *server*, so the **`ws`** package becomes a direct dependency. It must be vetted (`dependency-check` skill), added to `scripts/deps-policy.json`, and its optional native add-ons (`bufferutil`, `utf-8-validate`) stay uninstalled, because of `ignore-scripts=true`. *As built (RC.1):* `ws` and `@types/ws` are exact-pinned and reviewed; only `server/realtime.ts` (and tests) import `ws`, only `src/data/realtime.ts` uses the browser `WebSocket`, and `src/architecture.test.ts` enforces both.
- The data-layer boundary: the socket client lives in `src/data/` and only updates the TanStack Query cache. Components never touch the socket.
- Storage: chat images go to the same S3 bucket as Spec 1 (`media/<id>`, `kind='message'`), with the same 40 MB per person quota, the 4 GB total cap and 400-uploads-a-month cap (chat uploads count), and the lifecycle rule. Neon stores only message rows and media metadata.

## Approaches considered
| | Approach | Trade-off | Decision |
|---|---|---|---|
| **A** | **WebSockets on the Render server** (`ws`), an in-process hub, polling kept as a fallback | Two-way and instant, carries typing and presence well; one new dependency; works with one instance only | **Chosen by the owner** |
| B | Server-Sent Events for push, plain POSTs for sends | No dependency, plain HTTP; one-way, a second stream per tab, typing has to go over POSTs | Not chosen |
| C | Faster polling (3–5 s in open chats) | No new infrastructure; not real time, and it uses up Neon compute and transfer | Not chosen |

Within A (spec author's call): **writes go over HTTP, the socket only pushes.** Sending, editing and deleting messages, marking as read and creating groups are normal `/api/data/*` requests, with zod validation, the Origin check, rate limits and transactions. The server then publishes an event to the hub. The socket carries server-to-client events, plus three small client-to-server messages: `typing`, `presence` heartbeats and `ping`. This keeps every existing route rule in one place, makes retries idempotent, and lets the app work with polling alone.

## Product spec

### 1. Navigation and routes (amends §6.1)
- **Messages** becomes a sixth navigation item (lucide `MessageCircle`), placed after People: Feed, People, Messages, **Post**, Alerts, Profile. It is in the phone tab bar and the 640+ top bar, with its own unread badge on `--brand`. The badge counts conversations with unread messages, not counting muted ones. The phone tab bar gets 6 equal columns with 44 px targets. *As built:* top-bar items are at least 64 px wide below 768 px and 76 × 60 px from 768 px, because six items do not fit a 640 px bar otherwise; the badge reads "99+" above 99.
- **Floating chat dock** (≥ 1120 px only): see §3.

| Route | Screen |
|---|---|
| `/messages` | The conversation list. At ≥ 1120 px the list and the open thread sit side by side (the thread pane shows "Pick a conversation" when none is open) |
| `/messages/:conversationId` | A thread. Phones and tablets show the thread full screen, with Back going to `/messages` |
| `/messages/:conversationId#m-<messageId>` | Scrolls to and highlights a message (mention alerts) |
| `/messages/to/:handle` | An unsent 1-to-1 thread with a friend (no conversation yet). After the first send it is replaced by `/messages/:id` |
| `/messages/new` | New group: name it, pick friends. 1-to-1 chats are started from a person instead (below) |
| `/messages/:conversationId/info` | Members, rename, add, remove, leave and mute. *As built:* a **child route** of the thread, so the thread stays mounted (scroll position, draft and uploads survive): a dialog at ≥ 640 px that pushes a history entry, the info page alone on phones |

- **Starting a 1-to-1 chat:** a **Message** button (secondary) on a friend's profile, on their People card and in the likers list. If a conversation already exists, it opens that one. If not, it opens an **unsent thread** at `/messages/to/:handle` (spec author's call; *as built* it is `UnsentThread` inside `ThreadPage`, and the Message button hides for a friend whose account the admin blocked). That thread has no conversation id yet, and its draft is keyed by the other person's id. The conversation row is created **inside the first send**, in the same transaction as the message. Then the URL is replaced (not pushed) with `/messages/:id`. Nobody ever sees an empty conversation. There is never more than one 1-to-1 conversation per pair. At ≥ 1120 px it opens a dock window, and below that it goes to `/messages/:id`.
- The sign-in redirect and the SPA fallback apply as for every route. A conversation you are not a member of shows the not-found page.

### 2. The conversation list
- Each row: avatar (for a group, the first two members' avatars overlapped), name (the person or the group name), the last message's preview (mentions as `@handle`, "Photo", "Code", "Shared a post", "Message deleted"), a relative time, unread bold with a dot, a muted icon, and a presence dot for 1-to-1 rows. *As built:* unread is a 10 px `--brand-mark` dot, not a count (the count is in the row's accessible description); a muted unread row is bold with the muted icon and no dot; the row menu has Mute and Unmute; a neutral "New group" link heads the list.
- Ordered by last activity. Loads 20 at a time.
- Empty state with Pit (`wave`): "No messages yet", and a **Find friends** link to People.

### 3. The floating chat dock (≥ 1120 px)
- It sits along the bottom at the inline-end. The **Messages** nav item (the top-bar item, off the chat pages) opens a compact conversation list popover ("Recent chats", with "See all in Messages"). Choosing a row opens a **chat window** (about 328 × 440, white card, shadow) docked at the bottom. Up to **3 open windows** fit side by side. Opening a fourth collapses the oldest into a **chat head** (avatar bubble with an unread badge and a presence dot) stacked beside them; the dock keeps at most 8 chats. Each window has minimize, "Open full page" (`/messages/:id`; it closes the window) and close (the focus moves to the next window, else the next head, else the Messages item). *As built:* a dock entry is a conversation id or `to:<handle>` (a friend's unsent thread, replaced by the conversation after the first send, taking the draft with it); a window uses the same thread body as the page (`ThreadBody`), so edits, images, code, typing and queued sends work in it; an image opened in a window carries its conversation in the overlay (`?view=image&msg=<id>&conv=<id>`).
- The dock persists across page changes. It adds no history entries (it isn't modal) and is hidden on `/messages*` (the page is already showing chats). Its open windows are UI preferences, kept in device storage (`pp.ui`, `dock`) **per account** (another account sees an empty dock; sign-out clears it), and other tabs follow through the storage event.
- **Chat bubble:** a round launcher in the dock's rail (from 1120 px) that opens the list of chats; specified in UX-spec §6 (`2026-12-16-chat-bubble-and-reactions-design.md`).
- Keyboard: windows are `role="dialog"`, `aria-modal="false"`, labelled by the conversation name. Focus moves into a window when it opens (to the message box), and Escape minimizes it and focuses its head. They are not focus traps. A window asked for while the dock was hidden does not take the focus when the dock returns. "Read" in a dock window needs the focus inside that window.
- An incoming message in a conversation that isn't open does **not** pop a window. It updates the badge and the head.

### 4. The thread
- Messages are grouped by sender and by day ("Today", "Yesterday", a date). Your own messages are bubbles at the inline-end on `--brand-soft`, and others' are at the inline-start on `--surface`, with names shown in groups. Direction per message comes from the §9 letter-counting rule, and code blocks are always LTR. Time is shown on hover or focus (desktop) and tap (phones).
- **Infinite scroll upward** for history (30 per page), keeping the scroll position. The view stays pinned to the bottom when you're at the bottom. Otherwise a "New messages ↓" pill appears (lucide `ArrowDown`) and the list never jumps.
- **Composer:** the Spec 1 mention input (textarea, `dir="auto"`, mention picker limited to the conversation's members), with **Add images** (1–4, the Spec 1 pipeline), **Code block** and Send. Enter sends and Shift+Enter adds a new line (*as built:* from 640 px, and never during IME composition). Below 640 px Enter adds a new line and the Send button sends. Images can also be pasted or dropped on desktop. A draft is kept per conversation on the device (DraftsRepo).
- **Message contents** (one message may combine them; *as built* the messages with pending sends show "Sending…" and "Not sent · Retry" inside their bubble, with no separate component):
  - text up to **4,000** characters, links auto-linked, mentions rendered as in Spec 1;
  - 1–4 images, a grid as in Spec 1 that opens the image viewer;
  - **one code block** (*as built: plain monospace, no syntax highlighting*): monospace, `dir="ltr"`, never mirrored, up to 20,000 characters, an optional label ("Prompt", "TypeScript", free text, ≤ 30), a **Copy** button, and collapsed after 12 lines with **Show more**;
  - **a shared post**: a compact card (author, kind, the first line of the caption or prompt, the first image) linking to `/p/:postId`. If the post is later deleted, it shows "This post is no longer available". Sharing starts from a new **Send in a message** item in the post card's more menu, which opens a picker of your conversations.
- **Edit** your own text or code within **15 minutes** (it shows "edited"). Images can't be edited. **Delete** your own message while you are a member: it is replaced for everyone by "Message deleted", and its images are removed. *As built (orchestrator ruling):* a person who left or was removed cannot send, edit or delete, even their own messages (`forbidden`, reason `not_member`); §5 "read-only access" wins. **The admin has no access to chats they are not a member of** (owner decision 2026-12-11). There is no admin read path and no admin delete of other people's messages. Inside chats they belong to, the admin is an ordinary member. Settings states that chats are private between their members.
- **Read receipts:** in a 1-to-1, "Seen" under the newest of your messages the other person has read. In a group, "Seen by N" under your newest message, which opens the list of readers. A message counts as read when it has been visible in an open thread whose document is visible and focused (in a dock window, with the focus inside it). *As built:* opening a `#m-` link does not mark the thread read.
- **Typing indicator:** "Omar is typing…" or "Omar and Maya are typing…" ("Several people are typing…" for 3 or more) above the composer. It is sent at most every 3 s while you type, expires after 6 s, and stops on send (*as built:* the server ignores one that comes less than 2 s after the last for that person and conversation).
- **Presence:** a green dot on the avatars of **friends who are online** and have "Show when I'm online" on. *As built:* "online" means at least one open socket (there is no presence heartbeat; the server's protocol ping is the liveness check). It shows in the list, dock heads and windows, thread header, People and profiles. Turning it off hides your status from others **and** theirs from you (reciprocal, like many chat apps).
- **Unfriended 1-to-1:** the history stays readable for both people, and the composer is replaced by "You're no longer friends", with **Add friend** (*as built:* `ConversationRowWire.readOnly` = `not_friends`, `blocked` or `left` marks every chat the caller cannot write to; the share picker leaves those out). Group chats you share are not affected.

### 5. Groups
- Any member creates a group from `/messages/new`: a name (required, ≤ 60) and **at least 2 friends**. The creator is the **owner**.
- Up to **20 members**. Any member can add **their own friends**. The owner renames and removes members. Anyone can leave. If the owner leaves, ownership passes to the member who joined earliest. A group whose last member leaves is deleted with its messages and images.
- System lines in the thread: "Omar created the group", "Omar added Maya", "Maya left", "Omar renamed the group to …" (i18n, never user-generated HTML).
- **History for new members** (spec author's call): new members see messages from **when they joined**. Removed or departed members keep read-only access to the messages from their membership period, and receive nothing after it.
- **Rejoining** (spec author's call): each membership period is its own row. A person who leaves and is added back sees the messages of every period they were in, never the gaps between them.
- **Blocked members** (§6.12, spec author's call): their sockets close. A 1-to-1 with them becomes read-only for the other person, showing "This account is blocked". In groups they stay listed as "Blocked", receive nothing, can't be mentioned, and don't count toward the 20. Unblocking restores all of this. *As built (2026-12-14):* "blocked" is the admin block (`user.banned`). A blocked account also leaves friend lists, People suggestions, incoming requests and every picker (no row is deleted); a request to or from it is 403 `blocked`; the profile shows "This account is blocked" in place of Add friend and no Message button.

### 6. Notifications
- **Messages badge** on the Messages nav item and the dock: the number of unread, unmuted conversations. Not in Alerts.
- **@mentions in group chats** (and 1-to-1s) create the Spec 1 `mention` alert ("Omar mentioned you in Project X"), linking to `/messages/:id#m-<messageId>`. They respect the Mentions preference, and are created **even when the conversation is muted**, and only for a member whose period covers the message.
- **Mute** per conversation (in the info screen and the list row's menu): removes it from the badge count. It stays bold in the list.
- No sounds and no tab-title counter (not chosen).

### 7. Live updates elsewhere (amends §6.3, §6.4.3, §6.7, §6.10)
While the socket is connected, the 30 s polling of these queries stops. It resumes when the socket is down.
- **Alerts and badge:** a new or changed alert updates the Alerts list and badge instantly.
- **Feed:** a new post by someone else shows the "N new posts" pill instantly. The list still never shifts on its own.
- **Counts:** like and comment counts update live on any post card or post page on screen. The likers line refreshes when its list is next opened.
- **Comments:** a new, edited or deleted comment appears live on the open post page, without moving the comment field or what you are typing.
- Your own changes still show at once (optimistic), and the echo of your own event is ignored.

### 8. Connection states and offline (amends §6.13)
- *As built:* the queue lives in each data layer (`createChatQueue`), not a module-level map; a send stores its session epoch, so a sign-out or account switch drops it without a request; a transient `conflict` is retried only for first direct sends. A slim status line at the top of the thread or dock window: **"Connecting…"** (the first 2 s are hidden) and **"Reconnecting…"** while down. It is not shown at all when connected. Reconnect uses exponential backoff (1 s, doubling to 30 s, with jitter) and a 10 s connect timeout, and reconnects at once when the tab becomes visible again or the browser reports `online`; a hidden tab does not reconnect and keeps its socket.
- After a reconnect the client **catches up**: it refetches the open conversation since its newest message id, the conversation list, alerts and the feed head.
- **Queued sends (a small exception to "no offline writes", owner decision 2026-12-11):** a message sent while offline or disconnected shows **"Sending…"** and is retried with the same client id on reconnect, kept in memory for the open tab only. After **2 minutes** it shows **"Not sent · Retry"** with Delete. Closing the tab loses unsent messages (the composer warns with `beforeunload` while any are pending; *as built:* on any page, `useWarnWhilePending` in `AppLayout`). Edits, deletes, group changes and every non-chat action are still refused offline, with the usual "You're offline".
- Images in a queued message must already be uploaded. While offline the image button is disabled.

## Technical design

### Data model (amends §8.4)
```ts
interface Conversation {
  id: ID; kind: 'direct' | 'group'; name?: string           // name for groups only, ≤ 60
  directKey?: string                                       // `${minId}:${maxId}`, unique, for direct only
  createdBy: ID; createdAt: string; lastMessageAt?: string
}
interface ConversationMember {                             // one row per membership period
  id: ID; conversationId: ID; userId: ID; role: 'owner' | 'member'
  joinedAt: string; leftAt?: string; lastReadMessageId?: ID; muted: boolean
}
interface Message {
  id: ID                                                   // ULID: time-ordered, used as the cursor
  conversationId: ID; authorId?: ID                        // null for system lines
  clientId: string                                         // unique per author: retry is idempotent
  body?: string                                            // ≤ 4,000, mention tokens as in Spec 1
  code?: { text: string; label?: string }                  // ≤ 20,000 / ≤ 30
  images?: PostImage[]                                     // Spec 1 media, kind 'message'
  sharedPostId?: ID
  system?: { kind: 'created' | 'added' | 'removed' | 'left' | 'renamed'; actorId: ID; targetIds?: ID[]; name?: string }
  createdAt: string; editedAt?: string; deletedAt?: string
}
interface PresencePrefs { userId: ID; showOnline: boolean }   // or a column on the profile
Notification: mention gains  conversationId?, messageId?
```
*As built:* `Conversation.createdBy` is nullable (`SET NULL`); `ConversationRowWire` and `ConversationWire` (`shared/chat-api.ts`) carry `unread`, `muted`, `online?`, `readOnly?` and `members` with `role`, `active`, `blocked`; times are stamped from one JS clock per write. Tables, constraints and migrations `0004_chat` and `0005_chat_no_time_defaults`: `docs/DB-ARCHITECTURE.md` §4.6.
- Indexes: `messages (conversation_id, id DESC)`, `conversation_members (user_id, left_at)`, a unique `(author_id, client_id)` and a unique `direct_key`.
- `is_seed` on all new tables. The seed adds three 1-to-1 chats and one group of five ("Cohort study group") among seeded people and the local demo student (Dana), with unread messages, one code block, one shared post and a mention of the demo student; seed message ids are `00SEED…` so they sort before real ULIDs.
- Media access (Spec 1's `GET /api/data/media/:id`): for `kind='message'` the viewer must have been a member when the message was sent.

### HTTP routes (`/api/data/*`, amends §8.5)
| Route | Notes |
|---|---|
| `GET conversations?cursor` | List with unread flags, the last message preview and the other person for directs |
| `GET conversations/unread` | `{ count }`: conversations with unread messages, muted not counted (*as built*) |
| `GET conversations/:id` | The conversation with members, `myRole` and `readOnly?` (*as built*) |
| `GET conversations/direct?userId=` | The existing direct conversation, or `null`. It never creates one |
| `POST conversations/direct/messages { userId, clientId, ... }` | The first send: creates the conversation and the message in one transaction (friends only, otherwise `forbidden`). It is idempotent on `clientId` |
| `POST conversations { name, memberIds }` | Group (each id must be your friend, size ≤ 20) |
| `PATCH conversations/:id` | Rename (owner) |
| `POST/DELETE conversations/:id/members[/:userId]` | Add (your friends), remove (owner) or leave (yourself) |
| `PUT conversations/:id/mute` / `DELETE` | Mute and unmute |
| `GET conversations/:id/messages?before=&after=` | Pages of 30. `after` is used to catch up |
| `POST conversations/:id/messages` | `{ clientId, body?, code?, images?, sharedPostId? }`. Idempotent on `clientId` (returns the existing message). Rate limit 60/min per person. Direct + not friends → `forbidden` |
| `PATCH / DELETE messages/:id` | Edit (author, ≤ 15 min, text and code only) and delete (author only; the admin has no special rights in chat) |
| `PUT conversations/:id/read { messageId }` | Moves `lastReadMessageId` forward only |
| `GET presence` | Online friends (for the polling fallback) |
| `GET` / `PUT prefs/privacy` | `{ showOnline }` (*as built*; Settings → Privacy) |

Membership is checked on every route. A conversation you can't see returns `not_found`, not `forbidden`, so no one learns that it exists.

### WebSocket (`/api/ws`)
- **Upgrade:** same origin, so the session cookie comes along. The server verifies the session with the auth library and checks `Origin` equals the app origin, otherwise it rejects with 401 or 403 before upgrading. Blocked accounts are refused. Multiple tabs and devices per person are fine.
- **Server to client events** (JSON `{ t, ... }`, zod schemas in `shared/realtime/`):
  - `message.new | message.edited | message.deleted` (to the conversation's current members);
  - `conversation.changed` (members, name, your mute or read state, to members);
  - `read` (`{ conversationId, userId, messageId }`, to members);
  - `typing` (to members except the typist);
  - `presence` (`{ userId, online }`, to friends who have presence on, only when both people have it on);
  - `alert.changed` (`{ unread }` plus a hint to refetch, to the recipient);
  - `feed.posted` (`{ authorId }`, to everyone else);
  - `post.counts` (`{ postId, likeCount, commentCount }`, to everyone: the cohort is small, and clients ignore posts they don't hold);
  - `comment.changed` (`{ postId }`, to everyone).
- **Client to server:** `typing { conversationId }` (membership checked, throttled), `ping` every 25 s (the server answers `pong`). *As built:* there is no `presence` frame. The server pings at the protocol level every 25 s and terminates a socket silent for 60 s, which also marks presence offline; the client recycles a socket whose JSON `pong` does not arrive within 10 s. Frames are JSON text only, at most 1,024 bytes (1009), binary closes with 1003, no compression; a person has at most 10 sockets (the 11th closes with 1008). Close codes: 4001 session ended (sign-out of that session, password change, admin reset, expiry), 4003 blocked; the client stops reconnecting on either and re-reads its session.
- **Hub:** an in-memory map `userId → Set<socket>` (a `globalThis` singleton) plus a membership cache per conversation, invalidated by membership writes (*as built:* before the events of the same flush are published). The socket reads the database only at the upgrade and on cache misses; events go to the author's other tabs too and the client de-duplicates by `id`/`clientId`. Repositories publish **after the transaction commits**. Sign-out, password change and block **close** that user's sockets (all, or that session's).
- **Dev:** the Vite API bridge (`vite/api-dev-plugin.ts`) attaches the same upgrade handler to Vite's HTTP server on `/api/ws` (loaded with `ssrLoadModule`; Vite's HMR socket is untouched). **Production:** `server/index.ts` attaches it to the `http.Server`; CSP `connect-src` names the `wss://` origin. **e2e** (spec author's call): the specs that use two browser contexts run against the **real** `/api/ws` from the bridge and the real local e2e database. A socket mocked separately in each context can't carry events between two contexts. *Planned (RC.22, not written yet):* single-context states (connection lines, "Not sent · Retry") use Playwright's `page.routeWebSocket`, not MSW. One spec blocks `/api/ws` to prove the polling fallback.

### Client (amends §8.3)
- `src/data/realtime.ts`: one socket per tab with the connection state machine (connecting, open, reconnecting, closed), backoff, heartbeat and catch-up. It applies events to the Query cache (`setQueryData` for messages, counts and badges, `invalidateQueries` for hints). It exposes `useConnectionState()`, and turns the existing `POLL` intervals on or off per query.
- `ChatRepo` (conversations, messages, groups, mute, read, typing, the send queue) and `PresenceRepo` (online friends, the privacy setting). The send queue is in memory, keyed by `clientId` (ULID made on the client). Cache keys, events and their handling: `src/data/http/keys.ts`, `src/data/realtime.ts`.
- Pure rules in `shared/rules/`: `chat.ts` (who may message whom, group rules, the edit window, visibility by membership period, the unread count, preview text) and `realtime.ts` (event routing: which users receive which event), both unit-tested.
- Settings → Alerts gains nothing new. Settings → **Privacy** (new small section) has **Show when I'm online**.

## Testing (§10.3)
*As built:* the WebSocket tests are `server/realtime.db.test.ts` (Vitest `db` project); the E2E list below is RC.22, not written yet.
- **Unit:** chat rules (friends-only directs, adding friends only, the owner handing over, the 15-minute edit, membership-period visibility, unread counts with mute), event routing (who receives what, presence reciprocity), the backoff schedule.
- **Route (`*.db.test.ts`):** every route's membership and permission checks, idempotent send on `clientId`, `not_found` for strangers, a direct with a non-friend is forbidden, unfriended means read-only, group size 20, cascades (leaving as last member, deleted message images), mention alerts from chat including when muted.
- **WebSocket (server project, a real `ws` client against an in-process server with a test DB):** upgrade refused without a session or with a wrong Origin, events reach members only, closing on sign-out and block, heartbeat timeout.
- **Component:** list states, thread (pinned bottom, "New messages" pill, day separators, receipts, typing, deleted, edited), composer (Enter vs Shift+Enter, code block, queued, "Not sent · Retry"), dock (3 windows plus heads, minimize, Escape), connection line.
- **E2E (phone and desktop, en and he):** two browser contexts as two seeded friends: send and receive live, typing, Seen, edit and delete. A group: create, add, mention gives an alert in the other context. Offline: go offline, send, see "Sending…", come back, it delivers once. Socket refused: the badge and feed pill still update by polling. Live like count across two contexts.

## Left to the builder
- Exact dock and bubble visuals within the design system (`promptpit-design`), the dock's animation (respecting reduced motion).
- Hub data structures, the zod event schemas' exact shape, the throttling details.
- Whether presence is stored only in memory (expected) or also mirrored for the polling `GET presence` (an in-memory read is fine on one instance).
- How the send queue survives reconnects inside one tab (expected: a module-level map in `src/data/`). *As built:* per data layer (`createChatQueue`).
- Migration naming and splitting.
