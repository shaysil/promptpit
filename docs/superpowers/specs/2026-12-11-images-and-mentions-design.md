# Images and @mentions: design

Date: 2026-12-11. Status: draft, waiting for the owner's approval. This is Spec 1 of 3. Spec 2 covers real-time and chat, and Spec 3 the code marketplace.

It amends SPEC §3.2 (non-goals), §6.1, §6.4, §6.9, §6.10, §6.11, §8.3, §8.4, §8.5 and §13.1, all of which still say "no uploads" and "no @mentions". Once this is approved, those sections are rewritten to match and a §13.1 entry records the decision (2026-12-11). **Order (owner decision 2026-12-11): the Render deploy (`2026-12-11-render-deploy-design.md`) ships first.** This spec assumes it: one long-lived Node server on the same origin, the Neon free plan, security headers set in one place by that server, and in-memory caches, rate limits and sweep markers allowed.

## Why
The cohort wants to show what they made, not only describe it. That means screenshots of a model's output, screenshots of the app they built, everyday photos, and their own face as an avatar. Students also want to pull a classmate into a conversation by name. Both were left out of Phase 1 on purpose (§13.1 #4, §3.2). The owner has now brought them in.

## Goals
- Any post can carry **1 to 4 images**: a new **Image** post type, plus optional images on Prompt posts (output screenshots) and Link posts (app screenshots).
- **Avatar upload**, with the fallback order: uploaded photo, then GitHub avatar, then initials.
- **@mentions** in post captions and comments, each creating a `mention` alert. Chat mentions are specified in Spec 2, using the same token and rules.
- Everything fits Neon's free plan (1 GB storage and 5 GB data transfer a month per project), with room left for the rest of the data.
- Routing stays in the SPA's single router (§6.1). Every new screen state is reachable by Back and by a direct link where it has a URL.

## Non-goals
- Uploaded videos, file attachments other than images, image editing (filters, drawing), cropping anything other than avatars.
- A separate file store (Supabase, R2, Blob). The owner chose Neon only.
- Server-side image re-encoding (it would need `sharp`, whose install scripts are blocked by `ignore-scripts=true`).
- Mentions inside prompt or output text (code-like text where `@` means other things), in bios, or of people outside the cohort.
- Grouping mention alerts.
- Push notifications (still Phase 2).

## Anti-goals (a failure even if it "works")
- A photo published with its GPS location or other EXIF data.
- An image URL that works for someone who isn't signed in, or that a shared CDN could cache.
- The database filling up so that Neon blocks **all** writes. Likes, comments and sign-in would all stop.
- Serving uploaded bytes in a way that lets an "image" run script (stored XSS through SVG or HTML disguised as an image).
- A mention that silently points to the wrong person after someone changes their handle.
- The images using up the 5 GB monthly transfer, because each image is downloaded again on every feed refresh.

## Constraints
- Neon free plan: **1 GB storage** per project (writes fail above it) and **5 GB/month** public data transfer (compute is suspended when it runs out). Every image view that reaches the server is read from Neon.
- No new npm package with install scripts. Image work happens in the browser with platform APIs (`createImageBitmap`, `OffscreenCanvas`/`<canvas>`, `canvas.toBlob('image/webp')`).
- The data-layer boundary (§8.3): uploads go through `src/data/` (a new `MediaRepo`), never through `fetch` in components.
- The i18n, RTL, tokens, accessibility (§10.1) and route rules in CLAUDE.md all apply.
- Under the Neon pooler, the app avoids session-level SQL features (CLAUDE.md).

## Approaches considered
| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | **Supabase Storage**: direct browser uploads with signed upload URLs, private bucket | Plenty of space, CDN, no load on our server; a second provider and keys | Proposed first; **replaced by the owner** (Neon only) |
| **B** | **Images in Neon** (`bytea` table), uploaded through our Render server, served by `/api/data/media/:id` behind the session check | One provider, same privacy and backup as the rest of the data, trivial cascades; uses the 1 GB and the 5 GB transfer, so it needs tight limits and long browser caching | **Chosen by the owner**, "with tighter limits" |
| C | Neon for data + a free file bucket (Cloudflare R2, 10 GB) | Scales much further; adds a provider, keys and signed-URL plumbing | Not chosen; the upgrade path if B's quotas bite |

Mentions storage (spec author's call):
| | Approach | Decision |
|---|---|---|
| **M1** | Store a **token** `<@USER_ID>` in the text, render it as the person's *current* `@handle` | **Chosen**: survives handle changes (owner: "store user id, show current"), no offsets to repair on edit |
| M2 | Store plain `@handle` text | Rejected by the owner (dead links after a handle change) |
| M3 | Plain text + a side table of character offsets | Rejected: offsets break on every edit |

## Product spec

### 1. Images on posts (amends §6.4)

**Post types** (§6.4.1 table gains a row and a column):

| Type | Required | Optional |
|---|---|---|
| **Image** (new) | 1–4 images | caption |
| Prompt | prompt | model, output, repo, **1–4 images** ("Screenshots") |
| Link | URL | **1–4 images** ("Screenshots") |
| Text, Video | as today | no images |

- A text post with images *is* an Image post. The composer switches the type to Image when images are added to a Text post, and back to Text when the last one is removed (caption kept). Video posts take no images, because the video already has its preview.
- Card header verb: "Shared a photo" / "Shared N photos" (plural keys `_one/_two/_other` in Hebrew).

**Composer:**
- An **Image** shortcut joins Prompt, Repo and Video on the composer card (§6.3), and `/compose?type=image` preselects it. On Image, Prompt and Link posts an **Add images** button (lucide `ImagePlus`) opens the device picker (`accept="image/jpeg,image/png,image/webp,image/gif"`, `multiple`). On phones the picker also offers the camera.
- Paste (Ctrl/Cmd+V) and drag-and-drop of images also work in the composer (desktop).
- Each picked image shows as a thumbnail with a progress ring while it is processed and uploaded. Each thumbnail has **Remove**, **Move earlier/later** (buttons, not drag only, for keyboard and screen-reader users) and **Add description** (alt text, ≤ 500 characters, optional).
- **Processing on the device** (before upload):
  - **Formats** (spec author's call): JPEG, PNG, WebP and GIF only. HEIC/HEIF and every other format is refused with "This format isn't supported. Use JPEG, PNG, WebP or GIF." No HEIC decoder is added. iOS Safari usually hands the page a JPEG anyway, because the picker's `accept` doesn't list HEIC. A file that `createImageBitmap` can't decode gets the same message.
  - Input up to **15 MB** per file. A larger file gets "This image is too large (max 15 MB)".
  - Still images (JPEG, PNG, WebP, a GIF with one frame): decode with `createImageBitmap(file, { imageOrientation: 'from-image' })`, scale so the longest side is at most **1600 px** (never upscale), encode **WebP** at quality about 0.82. Re-encoding removes all EXIF and location data.
  - **Animated GIFs** are kept as they are when ≤ **2 MB**, and refused above that ("Animated GIFs can be up to 2 MB"). GIFs carry no EXIF. The server still checks that what arrives is a real GIF.
  - The result must be ≤ **1.5 MB** (WebP) or it is re-encoded once at a lower quality, then refused.
  - Upload starts as soon as an image is processed, so **Post** is enabled only when every image has uploaded. A failed upload shows **Retry** on the thumbnail.
- **Drafts:** a draft keeps the uploaded media **ids**, not the bytes (§6.13 still keeps device storage to prefs and drafts). Ids that the server has swept (see §3) are dropped from the draft when it reopens, with a toast "Some images in your draft expired".
- **Discard** with uploaded images deletes them on the server at once.

**Showing images (card and post page):**
- Grid, full card width, 12 px radius, 2 px gaps: 1 image keeps its ratio, clamped between 4:5 (tall) and 16:9 (wide), with the rest letterboxed on `--surface`. 2 images sit side by side (each 1:1). With 3, one large image is at the inline-start with two stacked at the inline-end. 4 make a 2×2 grid. The grid follows the UI direction (images are content order, not physical order).
- Where it sits: on an Image post after the caption. On a Prompt post after the output block, labelled "Screenshots". On a Link post above the project card or link card.
- Every `<img>` has `width`/`height` from the stored dimensions, `loading="lazy"` (except the first card), `decoding="async"` and `alt` from the description. Without one, the alt is "Image 2 of 3, by Omar Haddad" (i18n).
- Animated GIFs **don't autoplay** when `prefers-reduced-motion: reduce` is set. They show their first frame with a play button (WCAG 2.2.2).
- Tapping an image opens the **image viewer**.

**Image viewer** (a full-screen overlay, like the code viewer):
- It pushes a history entry, so Back or Escape closes it (§6.1 overlay rule). It has no URL of its own. A direct link to the post (`/p/:postId`) is the shareable form.
- Swipe and arrow keys (left/right follow the reading direction in Hebrew), pinch and double-tap zoom, an "2 / 4" counter, the description as a caption under the image, and a close button. The image itself never mirrors.
- Focus is trapped inside and returns to the tapped image on close.

**Editing (amends §6.4.4):** authors can add, remove, reorder and re-describe images. An Image post must keep at least one. Removed images are deleted on save. The post shows "edited".

**Deleting:** deleting a post deletes its images in the same transaction (they're rows). The admin's delete does the same.

### 2. Avatars (amends §6.9, §6.11)
- Settings → Profile gets **Change photo** and, when a photo is set, **Remove photo**.
- Change photo opens the picker, then a **square crop** step: the image fills a circle preview with drag-to-move and a zoom slider (keyboard: arrow keys move, +/- zoom). The output is **256 × 256 WebP**, processed on the device like post images.
- Order: uploaded photo, then GitHub avatar (`github.com/<username>.png`), then initials on the person's tint. Remove photo falls back to the next one.
- Changing the photo replaces the old media row (deleted in the same request). The avatar URL changes with the media id, so caches never show a stale face.

### 3. Storage, quotas and sweeping
- **Per person quota: 40 MB** of stored media (posts and avatar). Above it, uploads are refused with "You've used your 40 MB of images. Delete some older image posts to add new ones." Settings → Profile shows "Images: 12.4 MB of 40 MB".
- **Whole database guard:** before accepting an upload, the server checks `pg_database_size()` (cached for 60 s). Above **850 MB** it refuses every upload with "Image uploads are paused: the shared storage is full. Tell the course admin." Text features keep working, which is the point of the guard. The admin sees the database size in Settings → Accounts.
- **Unattached uploads** (uploaded but never posted, or dropped from a draft) are deleted after **24 h**. Render's free plan has no scheduler, so the sweep runs opportunistically: on every upload, the server deletes that person's unattached media older than 24 h. Once a day at most, on any upload, it also sweeps everyone's.
- Seed images count toward no quota and are removed by `db:unseed` (`is_seed`).

### 4. @mentions
- **Where:** post captions and comments. Chat uses the same token and picker (Spec 2). Not in prompt, output or bio.
- **Typing:** in a caption or comment field, `@` at the start or after a space or punctuation opens a **people picker**. It does not open after a letter or digit (so `name@mail.com` doesn't). The text after `@` filters cohort members by display name and handle, in Hebrew and English, case- and niqqud-insensitive. It shows up to 6, friends first and then alphabetical, with avatar, name and `@handle`. It follows the ARIA **combobox** pattern: Up/Down, Enter or Tab picks, Escape closes. On phones it sits above the keyboard.
- Picking inserts `@handle` text, which is shown highlighted. Backspace or Delete inside or at the edge of a mention removes the whole mention. Up to **10 mentions** per text.
- **Input build** (spec author's call): no rich-text package. Each field stays a native `<textarea>` (`dir="auto"`), with a mirrored highlight layer behind it and a list of mention ranges (`{ start, end, userId }`) that the editing helpers keep updated as the text changes. The same input is reused for comments and chat (Spec 2). Editing text *inside* a mention turns it back into plain text, so it is never half a mention. IME composition (Hebrew keyboards, mobile autocorrect) is respected: ranges update on `input`, not on `keydown`.
- **Who:** every cohort member, including seeded people on the shared database, who receive alerts like anyone else. Mentioning yourself is allowed and creates no alert.
- **Stored form:** the text holds `<@USER_ID>` tokens. The server validates every token (an existing member's id, a limit of 10) and drops invalid ones as plain text. Character limits count a mention as its displayed `@handle`.
- **Rendering:** a token renders as a link `@handle` to `/u/:handle`, using that person's **current** handle, wrapped in `<bdi dir="ltr">` so a Latin handle inside Hebrew text keeps its order. The letter-counting direction rule (§9) ignores mention tokens, as it already ignores URLs. A blocked member still renders. An unknown id renders as plain "@unknown" text.
- **Copy and preview text** (Copy prompt, alert previews) turn tokens into `@handle`.

### 5. Alerts (amends §6.10, §6.11)
- New type **`mention`**: "Omar mentioned you in a post" / "… in a comment". Tapping it goes to the post (comment mentions scroll to the comment, `/p/:postId#c-<commentId>`).
- Mention alerts are **not grouped**. A mention alert and a `comment` alert for the same comment both appear (they're different reasons). Mentioning the post's own author in a comment creates only the `mention` alert.
- **Edits** (captions and comments, both editable today): only mentions *added* by an edit create alerts. Removing a mention deletes its unread alert. Deleting the post or comment deletes its mention alerts (the existing cascade).
- A new **Mentions** toggle in Settings → Alerts, on by default. When it is off, mention alerts are not created.
- Existing rule kept: no alert for your own actions.

### 6. Routes (amends §6.1)
No new pages. Additions:

| Route | Change |
|---|---|
| `/compose?type=image` | Preselects the Image type (also from the new composer-card shortcut) |
| `/p/:postId#c-<commentId>` | Scrolls to and briefly highlights a comment (mention alerts) |
| Image viewer, avatar crop | Overlays that push a history entry. Back closes them, with no URL of their own (as with the likers list and code viewer) |

The SPA fallback on Render already serves `index.html` for every non-API path.

## Technical design

### Data model (amends §8.4)
```ts
interface Media {                      // one stored image
  id: ID; ownerId: ID; kind: 'post' | 'avatar'
  mime: 'image/webp' | 'image/gif'; width: number; height: number; bytes: number
  sha256: string; createdAt: string; attachedAt?: string    // null = unattached (swept after 24 h)
}
interface PostImage { mediaId: ID; alt?: string }            // ordered, 1–4
type PostBody =
  | { type: 'text' }
  | { type: 'image'; images: PostImage[] }                   // new
  | { type: 'video'; ... }                                   // unchanged
  | { type: 'link'; url: string; ...; images?: PostImage[] }
  | { type: 'prompt'; prompt: string; ...; images?: PostImage[] }
interface User { ...; avatarMediaId?: ID }
Notification.type  += 'mention'      // + commentId?: ID
AlertPrefs         += mention: boolean
```
Tables:
- `media`: the columns above, plus `data bytea NOT NULL` and `is_seed`, with an index on `(owner_id, attached_at)` for the quota and the sweep. The bytes live **only** here, so list queries never select `data`.
- `post_images (post_id, media_id, position, alt)` with `ON DELETE CASCADE` from posts, and media deleted in the same transaction.
- `mentions (source_type 'post'|'comment', source_id, user_id)`: lets edits work out what was added or removed, and lets the cascade find alerts.
- Migration through `npm run db:generate` as usual.

### Routes (amends §8.5)
| Route | What it does |
|---|---|
| `POST /api/data/media?kind=post\|avatar` | Raw body (`Content-Type: image/webp` or `image/gif`), ≤ 1.5 MB WebP / 2 MB GIF (checked by `Content-Length` and while streaming). It checks the **magic bytes** and that the type matches, reads the dimensions from the header (≤ 1600 px for post images, exactly 256×256 for avatars), then applies the quota and the database guard. Returns `{ data: Media }` without the bytes. Origin check and rate limit (30 uploads / 10 min per person) |
| `GET /api/data/media/:id` | Session required. Bytes with the stored `Content-Type`, `Cache-Control: private, max-age=31536000, immutable`, `ETag: "<sha256>"` (304 on match), `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, `Content-Security-Policy: default-src 'none'; sandbox`. Unattached media is served only to its owner |
| `DELETE /api/data/media/:id` | The owner, while unattached (discard, removed thumbnail) |
| Post create/edit | Accept `images` (ids owned by the author, unattached or already on this post). Server sets `attachedAt` |
| Profile update | `avatarMediaId` (owned, kind avatar) or `null` |

- `<img src>` points to `/api/data/media/:id` directly. It is same-origin, so the session cookie is sent and no blob URLs are needed. The app shell CSP keeps `img-src 'self' https: data: blob:`.
- **Why the 5 GB transfer is safe:** ids never change content (`immutable`), so each browser downloads an image once. 30 people each viewing about 400 new images a month at about 250 KB comes to about 3 GB. This is a rough estimate. The admin size display and the §3 guard are the safety net, and Approach C is the way out.

### Client (amends §8.3)
- New **`MediaRepo`** in `src/data/`: `process(file, kind)` (the device pipeline, in a Web Worker where `OffscreenCanvas` exists, falling back to the main thread), `upload(blob, kind, onProgress)` (XHR for upload progress), `remove(id)` and `urlFor(id)`.
- Pure rules in `shared/rules/`: `mentions.ts` (parse and serialize tokens, trigger detection, diffing for edits, display text), `media.ts` (limits, magic-byte sniffing and header dimension parsing shared with the server), the grid layout choice, and alt fallback text.
- The server applies mention and alert rules in the same transaction as the post or comment write (§8.3).

### Seed (amends §8.4 seed)
About 6 seeded posts with images: 2 output screenshots on prompt posts, 2 app screenshots on project posts, 1 photo post with 3 images, and 1 animated GIF. Plus 3 seeded people with uploaded avatars. The files are small WebP/GIF images made for the repo (no third-party photos, no real faces) in `api/_db/seed/media/`, inserted as `media` rows with `is_seed`. A few seeded captions and comments mention other seeded people and the local demo student.

## Testing (§10.3)
- **Unit (`shared/rules`):** token parse and serialize round trips, trigger rules (`a@b` vs `@b`), edit diffs, limits, magic-byte sniffing (WebP, GIF, PNG pretending to be WebP, SVG, HTML), header dimension parsing, alt fallback, grid choice.
- **Route (`*.db.test.ts`):** upload validation (type mismatch, too large, too many pixels, wrong avatar size), quota and database guard (stub the size), owner-only access to unattached media, 401 without a session, ETag/304, attach and cascade on post delete, sweep, mention alerts on create and edit and delete, the preference off, no self-alert.
- **Component:** composer image states (processing, uploading, failed with retry, too large, GIF too large, quota), the grid for 1–4, the viewer (keyboard, Back closes, focus return, reduced motion), the picker's combobox behaviour, chips, the avatar crop.
- **E2E (phone and desktop, en and he):** post an image post with alt text, see it in the feed, open the viewer, Back closes it. Mention someone in a comment, switch to them with Act as, the alert opens the comment. Change and remove an avatar.
- The device pipeline is tested with real small fixtures in jsdom where possible, and in Playwright for `createImageBitmap`/WebP encoding.

## Left to the builder
- The exact WebP quality steps, the worker setup, how to stream the size check, the picker ranking beyond "friends first".
- The visual details within the design system (thumbnail size, viewer chrome), using the `promptpit-design` skill and tokens.
- Whether the daily global sweep records its last run in a table or in memory.
- Migration naming and splitting.
