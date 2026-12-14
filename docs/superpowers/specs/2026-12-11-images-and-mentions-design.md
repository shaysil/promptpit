# Images and @mentions: design

Date: 2026-12-11. Status: approved by the owner and built (plan milestone IM). **Amended 2026-12-14 (IM.26) to match the build:** the controller's rulings replaced the draft's method names, daily signing, URL-less overlays and "R2 or Neon" second store (changes are marked or stated inline). This is Spec 1 of 3. Spec 2 covers real-time and chat, and Spec 3 the code marketplace.

It amends SPEC §3.2 (non-goals), §6.1, §6.4, §6.9, §6.10, §6.11, §8.3, §8.4, §8.5 and §13.1, all of which still say "no uploads" and "no @mentions". Those sections were rewritten to match as built, and a §13.1 entry records the decisions (IM.26, 2026-12-14). **Order (owner decision 2026-12-11): the Render deploy (`2026-12-11-render-deploy-design.md`) ships first.** This spec assumes it: one long-lived Node server on the same origin, the Neon free plan, security headers set in one place by that server, and in-memory caches, rate limits and sweep markers allowed.

**Revised 2026-12-11 (owner decision): image files are stored in an Amazon S3 bucket, not in Neon**, "to show more dev skills". Neon keeps only the image records. The owner chose: signed-URL redirects for reading, real AWS S3 for local development and tests too (no local S3 container; owner decision, later the same day), an S3 lifecycle rule for abandoned uploads, Lambda thumbnails, and the **current limits** (1600 px, GIF ≤ 2 MB and ≤ 1600 px on a side, avatar 256 px, 40 MB per person).

## Why
The cohort wants to show what they made, not only describe it. That means screenshots of a model's output, screenshots of the app they built, everyday photos, and their own face as an avatar. Students also want to pull a classmate into a conversation by name. Both were left out of Phase 1 on purpose (§13.1 #4, §3.2). The owner has now brought them in.

## Goals
- Any post can carry **1 to 4 images**: a new **Image** post type, plus optional images on Prompt posts (output screenshots) and Link posts (app screenshots).
- **Avatar upload**, with the fallback order: uploaded photo, then GitHub avatar, then initials.
- **@mentions** in post captions and comments, each creating a `mention` alert. Chat mentions are specified in Spec 2, using the same token and rules.
- Image files live in a **private S3 bucket**. The browser uploads straight to S3 and reads through short-lived signed URLs. Neon holds only metadata, so its free plan (1 GB storage, 5 GB transfer a month) stays for the rest of the data.
- The AWS work is real and visible: presigned POST policies, a lifecycle rule driven by object tags, an S3-triggered Lambda, least-privilege IAM, and real AWS dev and test buckets for local work (no local S3 container).
- Routing stays in the SPA's single router (§6.1). Every new screen state is reachable by Back and by a direct link where it has a URL.

## Non-goals
- Uploaded videos, file attachments other than images, image editing (filters, drawing), cropping anything other than avatars.
- CloudFront or any CDN, public buckets, custom domains for the bucket.
- Terraform or CloudFormation. Instead (owner request, 2026-12-11), **`npm run aws:setup`** sets up the bucket, the IAM user and access key, the lifecycle rule and CORS, the Lambda and its trigger, and a zero-spend budget. It is an idempotent Node script that drives the AWS CLI with the owner's own profile. It is a dry run by default, and it refuses to run on an account that is not on the Free plan. The owner runs it. Secrets go only to `.env.local` (`--dev`) or `.env.production.local`, never to the chat.
- Image re-encoding on **our** server. The app's own server never decodes images. Only the thumbnail Lambda does, with its own separately vetted dependencies.
- Mentions inside prompt or output text (code-like text where `@` means other things), in bios, or of people outside the cohort.
- Grouping mention alerts.
- Push notifications (still Phase 2).

## Anti-goals (a failure even if it "works")
- A photo published with its GPS location or other EXIF data.
- An image that can be found without a session. The bucket is never public. A signed URL is handed out only after the session and access checks, and it stops working after at most 7 days. Someone holding a copied signed URL can still open that one image until then, which the owner accepted with the signed-URL design.
- An AWS bill that grows unnoticed. There is a per-person quota, a total cap, and an AWS Budget alarm (owner step).
- An upload that bypasses our checks: a file bigger than allowed, of another type, or not an image at all, staying in the bucket and being shown.
- Serving uploaded bytes in a way that lets an "image" run script (stored XSS through SVG or HTML disguised as an image).
- A mention that silently points to the wrong person after someone changes their handle.
- Images downloaded again on every feed refresh, because each request gets a new signed URL and the browser cache never hits.

## Constraints
- **AWS free tier only (owner rule, 2026-12-11: "no matter my answers keep me in free tier on AWS").** This rule wins over every other choice in this spec.
  - The AWS account stays on the **Free plan** and is **never upgraded to the Paid plan**. On the Free plan all use is paid from the credits, and AWS bills nothing. The plan ends after 6 months, or earlier when the credits run out. Then AWS closes the account rather than charging.
  - **So S3 is a 6-month store.** Storage sits behind an interface, `BlobStore` in `api/_lib/blob-store.ts`: `presignUpload`, `signedGetUrl`, `head` (size, type, ETag), `copyIfMatch`, `readHead`, `setStateTag`, `delete`, `list`, and `read` and `put` (seed and export). `S3BlobStore` is the default. Before the plan ends, the images move to a store that is free for good. **Ruling (2026-12-11): the second store is Neon `bytea`, `DbBlobStore` (`BLOB_STORE=db`, table `media_blobs`)**; Cloudflare R2 was set aside because it has no presigned POST policies or object tagging (it would need a presigned-PUT variant). The move needs **`npm run media:export`**, which copies every object and its thumbnail between the stores and checks the target against the `media` rows and the bytes. Both exist, so the move is a configuration change, not a rewrite. Under `BLOB_STORE=db` the cohort cap is 350 MB (Neon free is 0.5 GB), no thumbnails are made, and the owner's order is: export, set `BLOB_STORE=db` on Render, export again, then empty the bucket.
  - **Usage caps, far inside the old 12-month S3 allowance** (5 GB, 20,000 GET, 2,000 PUT a month), so the credits are barely touched:
    - total stored **4 GB** (replaces the 5 GB cap in §3);
    - **400 uploads a month** for the whole cohort (each upload costs about 4 PUT-class requests: the upload, the thumbnail, two tag changes), counted for the UTC calendar month from an append-only `media_uploads` log under a transaction-level advisory lock (pooler-safe), so discarded uploads count;
    - signed GET URLs stable for a **week** (signing date at 00:00 UTC on Monday, expiry at the end of that week, at most 7 days), so a browser fetches an image from S3 about once a week.
  - Hitting a cap refuses uploads with the "uploads are paused" message. Viewing never stops.
  - **MB means 1,048,576 bytes everywhere**, display included (ruling 2026-12-11).
  - **Owner steps** (listed in the plan's setup checklist):
    - a **zero-spend AWS Budget** (the "Zero spend budget" template), which emails at the first cent;
    - a calendar reminder at **month 5** of the account to run the move;
    - **no** other AWS services, **no** CloudWatch extras beyond the Lambda's basic logs (with log retention of 3 days), and **no** NAT, VPC or KMS keys (SSE-S3 only).
- **AWS:** one private S3 bucket in the region nearest Render (default `eu-central-1`, Frankfurt; **the owner's account allows regional services only in `eu-north-1`, Stockholm**, so the buckets and the Lambda are there and the CSP origin reads `https://<bucket>.s3.eu-north-1.amazonaws.com`), Block Public Access on, default SSE-S3 encryption, versioning off. A new AWS account gets the 2025 Free plan ($100 in credits, up to $200; the plan ends after 6 months or when the credits run out, and then the account must move to the Paid plan to keep the bucket). The expected cost at this scale is well under $1 a month.
- **New dependencies for the app** (vetted with the `dependency-check` skill, added to `scripts/deps-policy.json`): `@aws-sdk/client-s3` and `@aws-sdk/s3-presigned-post`, plus `@aws-sdk/s3-request-presigner`. They are server-only: never imported from `src/`, which `src/architecture.test.ts` enforces.
- **The Lambda** lives in `lambda/thumbnails/` with its **own** `package.json` and lockfile (it uses `sharp`, Linux x64 or arm64 prebuilt binaries), outside the app's dependency tree. `npm run deps:check` covers its lockfile too. Its install scripts never run on the dev machine: `npm run lambda:install` (`npm ci --ignore-scripts`, once per clone or worktree) installs the prebuilt binaries for this machine so the Lambda's tests can run (they fail, never skip, when it is missing), and `npm run lambda:build` makes the Linux `arm64` zip in a pinned build step.
- Image work in the **browser** stays as before, with platform APIs (`createImageBitmap`, `OffscreenCanvas`/`<canvas>`, `canvas.toBlob('image/webp')`).
- **Secrets** (server-only, never `VITE_`, never in `src/`, listed in `.env.example` without values): `AWS_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, plus `S3_TEST_BUCKET` (local only) and `BLOB_STORE` (`s3` default or `db`).
- **AWS for development and tests too (owner decision 2026-12-11; no MinIO).** Three buckets in one region: `promptpit-<suffix>` (production), `promptpit-<suffix>-dev` (local `npm run dev` and e2e) and `promptpit-<suffix>-test` (Vitest). Two IAM users: `promptpit-app` (production bucket only, keys only in Render and `.env.production.local`) and `promptpit-dev` (dev and test buckets only, keys in `.env.local`), so local work can never touch production images. Guards: under Vitest the S3 client refuses any bucket whose name doesn't end in `-test`; `npm run dev` refuses a bucket that doesn't end in `-dev` or `-test`; a deployed server refuses a bucket ending in `-dev` or `-test`. Messages name the variable, never the value. **Free-tier rule still wins:** only tests named `*.s3.test.ts` call AWS (the `BlobStore` contract, the presigned POST policy, signing, tagging and delete). They run in a new Vitest project `s3`, through `npm run test:s3`, which is part of `npm run verify` but **not** of `npm run check` (run constantly). Route and repository logic tests use `MemoryBlobStore` (`api/_test/memory-blob-store.ts`), which implements the same interface and the same policy checks, and passes the same contract suite. Each S3 test run writes under `test/<runId>/` and deletes it in teardown. The test bucket has a lifecycle rule that expires everything after 1 day. Without AWS dev keys, `npm run test:s3` fails with "run npm run aws:setup -- --dev" (never skipped).
- **Machine limits:** no extra container. Local development needs internet access for images.
- The data-layer boundary (§8.3): uploads go through `src/data/` (a new `MediaRepo`), never through `fetch` in components.
- The i18n, RTL, tokens, accessibility (§10.1) and route rules in CLAUDE.md all apply.
- Under the Neon pooler, the app avoids session-level SQL features (CLAUDE.md).

## Approaches considered
| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | **Supabase Storage**: direct browser uploads with signed upload URLs, private bucket | Plenty of space, CDN, no load on our server; a second provider and keys | Proposed first; **replaced by the owner** (Neon only) |
| B | **Images in Neon** (`bytea` table), uploaded through our Render server, served by `/api/data/media/:id` behind the session check | One provider, trivial cascades; uses Neon's 1 GB and 5 GB transfer, so it needs tight limits | Chosen first; **replaced by the owner** the same day by D |
| C | Neon for data + Cloudflare R2 | Scales further; a provider that shows fewer AWS skills | Not chosen |
| **D** | **Neon for metadata + a private S3 bucket**: presigned POST uploads straight from the browser, a check by our server after the upload, reads by a session-checked redirect to a signed GET URL, a lifecycle rule for abandoned uploads, and an S3-triggered Lambda for thumbnails | Scales, keeps image traffic off Render and Neon, shows AWS skills; adds AWS setup, secrets, three SDK packages, dev and test buckets on AWS, and a second deploy target (the Lambda) | **Chosen by the owner** (2026-12-11) |

How images are read (owner decision): a **signed URL redirect**, not a proxy through our server and not CloudFront with signed cookies.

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
  - **Animated GIFs** are kept as they are when ≤ **2 MB** and ≤ **1600 px** on each side (owner decision 2026-12-13, checked in the browser and again on the server), and refused above that ("Animated GIFs can be up to 2 MB", "Animated GIFs can be up to 1600 px wide or tall"). GIFs carry no EXIF. The server still checks that what arrives is a real GIF.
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
- It pushes a history entry, so Back or Escape closes it (§6.1 overlay rule). **Ruling (2026-12-11): it is a `?view=` overlay** like the other viewers: `?view=image&post=<postId>&i=<index>` (index from 0), so a direct link opens it. A link to the post (`/p/:postId`) is still the plain shareable form.
- Swipe and arrow keys (left/right follow the reading direction in Hebrew), pinch and double-tap zoom, an "2 / 4" counter, the description as a caption under the image, and a close button. The image itself never mirrors.
- Focus is trapped inside and returns to the tapped image on close.

**Editing (amends §6.4.4):** authors can add, remove, reorder and re-describe images. An Image post must keep at least one. Removed images are deleted on save. The post shows "edited".

**Deleting:** deleting a post deletes its `media` rows in the same transaction. After the commit, the server deletes the S3 objects (`media/<id>` and `thumbs/<id>.webp`; a staging object `uploads/<id>` too if one is left). A failed S3 delete is logged by name and left for `npm run media:orphans` (see Storage). The admin's delete does the same.

### 2. Avatars (amends §6.9, §6.11)
- Settings → Profile gets **Change photo** and, when a photo is set, **Remove photo**.
- Change photo opens the picker, then a **square crop** step: the image fills a circle preview with drag-to-move and a zoom slider (keyboard: arrow keys move, +/- zoom). The output is **256 × 256 WebP**, processed on the device like post images.
- Order: uploaded photo, then GitHub avatar (`github.com/<username>.png`), then initials on the person's tint. Remove photo falls back to the next one.
- Changing the photo replaces the old media row (deleted in the same request, the S3 objects after the commit). The avatar URL changes with the media id, so caches never show a stale face.

### 3. Storage in S3, quotas and cleanup
- **Bucket layout:** `uploads/<mediaId>` (the **staging key**: where the browser POSTs; never served, expires after 1 day), `media/<mediaId>` (the checked WebP or GIF, written only by the server's copy from `uploads/`) and `thumbs/<mediaId>.webp` (made by the Lambda). Seed objects use the `media/` and `thumbs/` layout. The object's `Content-Type` is fixed at upload by the POST policy and kept by the copy. Its `Cache-Control` is `private, max-age=31536000, immutable`, so a media id never changes content.
- **Per person quota: 40 MB** of stored media (posts and avatar; thumbnails don't count), summed from `media.bytes`. Above it, uploads are refused with "You've used your 40 MB of images. Delete some older image posts to add new ones." Settings → Profile shows "Images: 12.4 MB of 40 MB".
- **Total cap** (free-tier rule): when the sum of `media.bytes` passes **4 GB**, or the cohort has made **400 uploads this calendar month**, uploads are refused with "Image uploads are paused: the shared storage is full. Tell the course admin." Text features keep working. The admin sees the total in Settings → Accounts.
- **Abandoned uploads, by the lifecycle rule** (owner decision): every upload is created with the object tag `state=unattached`. Attaching it to a post or making it an avatar sets `state=attached` (on the original and, if it exists, the thumbnail). A bucket **lifecycle rule** expires objects tagged `state=unattached` after **1 day**, and a second one expires everything under `uploads/` after 1 day. Our server runs no sweep of S3. It only deletes `media` rows that stayed unattached for more than 24 h, opportunistically on each upload (the rows' objects are already gone or about to go).
- **Order on attach** (spec author's call): the server tags the objects `attached` **before** it commits the post. If the commit then fails, the object is kept but has no row. That rare orphan, and objects whose delete failed, are found by `npm run media:orphans` (the owner's script: lists `media/` and `thumbs/` keys with no row, and deletes them with `--delete`). This order means a failure can leave an orphan but can never lose a posted image.
- Seed images count toward no quota and are removed by `db:unseed` (`is_seed`), which also deletes their objects.

### 4. @mentions
- **Where:** post captions and comments. Chat uses the same token and picker (Spec 2). Not in prompt, output or bio.
- **Typing:** in a caption or comment field, `@` at the start or after a space or punctuation opens a **people picker**. It does not open after a letter or digit (so `name@mail.com` doesn't). The text after `@` filters cohort members by display name and handle, in Hebrew and English, case- and niqqud-insensitive. It shows up to 6, friends first and then alphabetical, with avatar, name and `@handle`. It follows the ARIA **combobox** pattern (the caption and comment fields themselves carry `role="combobox"`, an accepted deviation): Up/Down, Enter or Tab picks, Escape closes. On phones it sits above the keyboard.
- Picking inserts `@handle` text, which is shown highlighted. Backspace or Delete inside or at the edge of a mention removes the whole mention. Up to **10 mentions** per text.
- **Input build** (spec author's call): no rich-text package. Each field stays a native `<textarea>` (`dir="auto"`), with a mirrored highlight layer behind it and a list of mention ranges (`{ start, end, userId }`) that the editing helpers keep updated as the text changes. The same input is reused for comments and chat (Spec 2). Editing text *inside* a mention turns it back into plain text, so it is never half a mention. IME composition (Hebrew keyboards, mobile autocorrect) is respected: ranges update on `input`, not on `keydown`.
- **Who:** every cohort member, including seeded people on the shared database, who receive alerts like anyone else. Mentioning yourself is allowed and creates no alert.
- **Stored form:** the text holds `<@USER_ID>` tokens. The server validates every token: it keeps the first 10 that name a cohort member and rewrites every other one (past the 10th, or an unknown id) to plain `@handle` or `@unknown` text, never leaving it token-shaped. A token typed by hand outside the picker is a real mention (ruling 2026-12-12: any cohort member may be mentioned and the server is the guard). Character limits count a mention as its displayed `@handle`.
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
| `?view=image&post=<postId>&i=<n>`, `?view=avatar` | The image viewer and the avatar crop: overlays that push a history entry, in the search params like the likers list and code viewer. Back closes them. A reload of `?view=avatar` closes the crop (a picked file cannot live in a URL) |

The SPA fallback on Render already serves `index.html` for every non-API path.

## Technical design

### Data model (amends §8.4)
```ts
interface Media {                      // one stored image
  id: ID; ownerId: ID; kind: 'post' | 'avatar' | 'message'   // 'message' for chat (Spec 2)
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
- `media`: the columns above, plus `status 'pending'|'ready'`, `thumb 'unknown'|'ready'|'none'` with `thumb_checked_at`, and `is_seed`. Index on `(owner_id, attached_at)` for the quota and the cleanup. **No bytes in this table.**
- `media_uploads (id, user_id, created_at)`: an append-only log of accepted upload tickets with no foreign key (it outlives the media row), for the 400-a-month cap and the 30-per-10-minutes rate; rows over 40 days old are pruned on insert.
- `media_blobs (key, body bytea, content_type, state, created_at)`: the file bytes, **only under `BLOB_STORE=db`**; empty with S3.
- `post_images (post_id, media_id, position, alt)` with `ON DELETE CASCADE` from posts, and media deleted in the same transaction.
- `mentions (source_type 'post'|'comment', source_id, user_id)`: lets edits work out what was added or removed, and lets the cascade find alerts.
- Migration through `npm run db:generate` as usual.

### Upload, check and read (amends §8.5)
1. **`POST /api/data/media/uploads`** `{ kind: 'post'|'avatar'|'message', mime: 'image/webp'|'image/gif', bytes, width, height }`. The server checks the declared limits (WebP ≤ 1.5 MB and ≤ 1600 px for post images; GIF ≤ 2 MB and ≤ 1600 px on a side; avatar exactly 256×256 WebP), the quota and the total cap. It inserts a `media` row (`status='pending'`) and returns `{ data: { mediaId, upload: { url, fields } } }`: a **presigned POST** for the staging key `uploads/<mediaId>` (never `media/`), valid for 10 minutes, with policy conditions `content-length-range` [1, the limit], `Content-Type` equal to `mime`, `Cache-Control` as in §3, and `tagging` = `<Tagging><TagSet><Tag><Key>state</Key><Value>unattached</Value></Tag></TagSet></Tagging>`. Origin check, rate limit 30 a 10 min per person.
2. **The browser** sends the file with a multipart POST (XHR, for upload progress) straight to the bucket URL. The bucket's CORS allows `POST` from the app's origins only.
3. **`POST /api/data/media/:id/complete`**: the server runs `HeadObject` on `uploads/<id>` (the size and `Content-Type` must match the row; it keeps the **ETag**) and a ranged `GetObject` (`bytes=0-63`). Then it checks the **magic bytes** and reads the real dimensions from the header with `shared/rules/media.ts`. On a match, it **copies** the object to `media/<id>` with `CopyObject` and `CopySourceIfMatch` set to the ETag it checked (tags, type and cache header are copied), deletes `uploads/<id>`, then sets `status='ready'` and `bytes` to the real size. The whole call runs under a row lock on the `media` row, so one `complete` per id runs at a time and a later one finds the row ready. If the copy worked and the update did not, a retry finds the staging object gone and `media/<id>` there, and checks that object the same way before it marks the row ready. A presigned POST can be used again until it expires, so the precondition is what makes the check count: if the staging object changed between the check and the copy, the copy fails and the call is refused; a POST after the copy changes nothing under `media/<id>`. On any mismatch or a failed precondition, it deletes the objects and the row and returns `invalid_input`. Only `ready` media can be attached. Reads use `media/<id>` only; `uploads/<id>` is never served.
4. **`GET /api/data/media/:id`** (and `?v=thumb`): session required. Access: attached post media for every member; avatars for every member; ready but unattached media only for its owner; a pending row is `not_found` for everyone (its object sits at the staging key, which is never served). Otherwise `not_found`. It answers **302** to a **signed GET URL** of the S3 object, with `Cache-Control: private, max-age=3600`.
   - **Stable signatures** (free-tier rule, so that the browser cache works; **weekly, not daily**): the URL is signed with a signing date fixed at **00:00 UTC on Monday of the current week** and expires at the end of that week (7 days, the SigV4 maximum, 604,800 s). The same image gets the same URL all week. **The signing date is never in the future** (ruling 2026-12-11): in the last hour of the week the server signs with the start of the current hour instead, so a URL never has less than an hour left. Signing is pure computation (no AWS call).
   - **Thumbnails:** `?v=thumb` redirects to `thumbs/<id>.webp` when `thumb='ready'`. While it is `'unknown'` and the media is more than 10 s old, the server runs `HeadObject` on the thumbnail at most once a minute per id. Found → `'ready'`. Still missing 5 minutes after upload → `'none'`. Until then, and for `'none'`, it redirects to the original. The feed grid uses `?v=thumb`, and the image viewer uses the original.
5. **`DELETE /api/data/media/:id`**: by the owner while unattached (discard, a removed thumbnail in the composer). It deletes the row, then the objects.
- **Post create and edit** accept `images` (`ready` ids owned by the author, unattached or already on this post). **Profile update** takes `avatarMediaId` (owned, `kind='avatar'`, `ready`) or `null`. Attaching sets `attachedAt` and the tags (see §3).
- **CSP** (`server/headers.ts`, RD.3): `connect-src` gains the bucket origin (`https://<bucket>.s3.<region>.amazonaws.com`), read from the server env. `img-src` already allows `https:`. The dev bucket's CORS allows `POST` from `http://localhost:5173` and `http://localhost:5174`.
- **Why stored XSS stays out:** S3 serves only `image/webp` or `image/gif` (fixed by the policy, and checked after the upload). It serves them from the AWS origin, not ours, so even a hostile file can't reach the app's cookies or DOM.
- **IAM** (owner setup, least privilege): the **app user** may `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:PutObjectTagging`, `s3:GetObjectTagging` on `arn:aws:s3:::<bucket>/uploads/*` (the presigned POST target, and the copy's source), `/media/*` (the copy's destination) and `/thumbs/*` (IAM cannot tell a copy from a POST, so what keeps the browser off `media/` is that the signed policy names the exact key `uploads/<id>`), and `s3:ListBucket` on the bucket (for the orphans script, prefix `media/`, `thumbs/` and `uploads/` only; with `uploads/` listed a missing staging key answers 404, without it S3 answers 403). The **Lambda role** may `s3:GetObject` and `s3:GetObjectTagging` on `media/*`, and `s3:PutObject` and `s3:PutObjectTagging` on `thumbs/*`, plus basic CloudWatch logs.

### Thumbnail Lambda (owner decision)
- **Trigger:** S3 `ObjectCreated:*` on prefix `media/` (this includes `ObjectCreated:Copy`, which is how an upload reaches the Lambda: the server's copy from `uploads/`). Runtime Node.js (`nodejs26.x`, the active LTS on Lambda), 512 MB, 15 s timeout, in the bucket's region.
- **Work:** read the object and its `state` tag. Make a **480 px wide WebP** thumbnail (never upscaled; an animated GIF gives a still first frame), quality about 0.8. Write `thumbs/<mediaId>.webp` with the same `Cache-Control` and **the same `state` tag**. Objects already under `thumbs/` never trigger it, so it can't loop. It is idempotent on retries.
- **Code:** `lambda/thumbnails/` (`index.mjs`, `package.json`, `package-lock.json`, a test with fixture images run in the `server` Vitest project against the pure `makeThumbnail(buffer, mime)` function). The build script (`npm run lambda:build`) creates `lambda/thumbnails/dist/thumbnails.zip` with `npm ci --os=linux --cpu=<arch>` in a temporary folder, then the owner deploys it with `npm run aws:setup -- ... --apply` (infra/s3/README.md), which skips the upload when the code is unchanged (the zip's SHA-256 equals the deployed `CodeSha256`); nobody calls `aws lambda update-function-code` by hand. The sharp version is pinned and vetted.
- **Dev bucket (owner decision 2026-12-13: one Lambda and one role per environment):** production has the function `promptpit-thumbnails` with the role `promptpit-thumbnails-role` (policy for the production bucket only); `npm run aws:setup -- --dev` makes a separate function `promptpit-thumbnails-dev` with the role `promptpit-thumbnails-dev-role` (policy for the `-dev` bucket only), both from the same zip, each with its own log group (retention 3 days). The dev function has the `ObjectCreated:*` trigger on the **dev** bucket (prefix `media/`) and writes the thumbnail back to the bucket in the event, so local development has thumbnails too. A `--dev` run never changes the production function or role, and the reverse. The test bucket has no trigger, so `thumb` becomes `'none'` there.

### Development and test buckets (owner decision: AWS for everything)
- `npm run aws:setup -- --dev` (the same script, IM.23) creates the `-dev` and `-test` buckets with the same settings as production (private, SSE-S3, `BucketOwnerEnforced`), CORS for `http://localhost:5173` and `:5174` on `-dev`, the unattached lifecycle rule on both, the expire-all-after-1-day rule on `-test`, the IAM user `promptpit-dev` limited to those two buckets, and the Lambda trigger on `-dev`. It writes `AWS_REGION`, `S3_BUCKET` (the `-dev` name), `S3_TEST_BUCKET`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` for the dev user **only** into `.env.local`, never printed.
- e2e uses the `-dev` bucket with the normal keys (`media/<id>`). Its media rows live in the e2e database. The e2e teardown deletes only the objects whose ids the run created (it records them), never a whole prefix of the dev bucket.
- The owner must run this before images work locally. It is an owner checkpoint early in the images plan.


### Client (amends §8.3)
- New **`MediaRepo`** in `src/data/` (method names as built, ruling 2026-12-11): `process(file, kind, crop?)` (the device pipeline, in a Web Worker where `OffscreenCanvas` exists, falling back to the main thread), `upload(image, kind, onProgress, signal?)` (requests the presigned POST, sends the file to S3 with XHR for progress, then calls `complete`, retrying a file that has not arrived), `remove(mediaId)`, `urlFor(mediaId, variant?: 'thumb')` (returns `/api/data/media/:id[?v=thumb]`; the browser follows the redirect), `usage()` and `cohort()` (admins).
- `api/_lib/blob-store.ts` (the `BlobStore` interface, `createBlobStore`), `api/_lib/s3.ts` (`S3BlobStore`, server-only) and `api/_lib/db-blob-store.ts` (`DbBlobStore`): `presignUpload`, `signedGetUrl(key, now)` (the **weekly** stable signature, `signingWindow` in `api/_lib/blob-signing.ts`), `head(key)`, `copyIfMatch(from, to, etag)`, `readHead(key, 64)`, `setStateTag(keys, state)` (originals before thumbnails), `delete(keys)`, `list(prefix, cursor?)`, `read(key)` and `put(key, body, type, state)`. Route tests use `MemoryBlobStore`.
- Pure rules in `shared/rules/`: `mentions.ts` (parse and serialize tokens, trigger detection, diffing for edits, display text), `media.ts` (limits, magic-byte sniffing and header dimension parsing shared with the server), the grid layout choice, and alt fallback text.
- The server applies mention and alert rules in the same transaction as the post or comment write (§8.3).

### Seed (amends §8.4 seed)
About 6 seeded posts with images: 2 output screenshots on prompt posts, 2 app screenshots on project posts, 1 photo post with 3 images, and 1 animated GIF. Plus 3 seeded people with uploaded avatars. The files are small WebP/GIF images made for the repo (no third-party photos, no real faces) in `api/_db/seed/media/`, uploaded to the bucket by `db:seed` (the `-dev` bucket locally, the production bucket with `--remote`) and inserted as `media` rows with `is_seed`, tagged `attached`. The seed also uploads their thumbnails, made at seed time from committed thumbnail files, so production doesn't wait for the Lambda. A few seeded captions and comments mention other seeded people and the local demo student.

## Testing (§10.3)
- **Unit (`shared/rules`):** token parse and serialize round trips, trigger rules (`a@b` vs `@b`), edit diffs, limits, magic-byte sniffing (WebP, GIF, PNG pretending to be WebP, SVG, HTML), header dimension parsing, alt fallback, grid choice.
- **S3 (`*.s3.test.ts`, the `-test` bucket on AWS, `npm run test:s3`):** the `BlobStore` contract for `S3BlobStore` and `MemoryBlobStore`; the presigned POST policy (an upload larger than allowed, or with another `Content-Type`, is refused **by the storage server**); `complete` refuses a PNG renamed to WebP, an SVG, HTML and a wrong avatar size, and deletes the object; the quota and the total cap; owner-only access to unattached media; 401 without a session; the redirect URL is identical for two calls in the same UTC week and differs in the next, and is never within an hour of expiring; the 4 GB and 400-a-month caps; tags change to `attached` on attach; delete removes the objects; mention alerts on create, edit and delete; the preference off; no self-alert.
- **Unit:** `signedGetUrl` stability with a fixed clock; the lifecycle JSON (prefix, tag filter `state=unattached`, 1 day); the bucket-name guards (`-test` under Vitest, `-dev`/`-test` for dev, neither when deployed); the thumbnail state machine (`unknown` → `ready` / `none`).
- **Lambda:** `makeThumbnail` on WebP, a large PNG-sourced WebP, an animated GIF (first frame) and a tiny image (no upscale); the handler copies the tag and ignores `thumbs/` keys (with the S3 calls faked).
- **Component:** composer image states (processing, uploading, failed with retry, too large, GIF too large, quota), the grid for 1–4, the viewer (keyboard, Back closes, focus return, reduced motion), the picker's combobox behaviour, chips, the avatar crop.
- **E2E (phone and desktop, en and he):** post an image post with alt text, see it in the feed, open the viewer, Back closes it. Mention someone in a comment, switch to them with Act as, the alert opens the comment. Change and remove an avatar.
- The device pipeline is tested with real small fixtures in jsdom where possible, and in Playwright for `createImageBitmap`/WebP encoding.

## Left to the builder
- The exact WebP quality steps, the worker setup, how to stream the size check, the picker ranking beyond "friends first".
- The visual details within the design system (thumbnail size, viewer chrome), using the `promptpit-design` skill and tokens.
- How `media:orphans` pages through keys, and its dry-run output.
- The thumbnail check's in-memory throttle.
- Whether a local thumbnail path is possible without adding `sharp` to the app (see Thumbnail Lambda).
- Migration naming and splitting.
