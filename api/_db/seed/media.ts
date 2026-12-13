// The seed images (PLAN IM.21, IM-spec Seed): small flat WebP/GIF files made for the repo by
// `lambda/thumbnails/scripts/make-seed-media.mjs` (no photo, no face, no text), committed in `./media/` with their
// thumbnails in `./media/thumbs/` and a `manifest.json` (size, SHA-256). The seed writes them to the blob store under
// `media/<id>` and `thumbs/<id>.webp`, tagged `attached`, and inserts one `media` row each: `is_seed`, `ready`,
// `thumb = 'ready'`, `attached_at` set (the `media:orphans` stale rule deletes unattached rows older than a day).
// Seed rows count toward no quota and no cap. Server-only: it reads files.
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { mediaKey, thumbKey } from '../../../shared/rules/media.ts'
import type { MediaInsert } from '../schema.ts'
import type { SeedPost } from './posts.ts'
import { U } from './users.ts'

const DIR = new URL('./media/', import.meta.url)

const entrySchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9-]+$/),
  file: z.string(),
  mime: z.enum(['image/webp', 'image/gif']),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  bytes: z.number().int().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  thumbFile: z.string(),
  thumbBytes: z.number().int().min(1),
})
export type SeedMediaFile = z.infer<typeof entrySchema>

/** What `make-seed-media.mjs` wrote: one entry per image, in the order it made them. */
export const SEED_MEDIA_FILES: readonly SeedMediaFile[] = z.array(entrySchema).parse(JSON.parse(readFileSync(new URL('manifest.json', DIR), 'utf8')))

/** The ids of the images, by what they show. */
export const SEED_IMAGE = {
  outTable: 'seed-out-table',
  outCode: 'seed-out-code',
  appRecipes: 'seed-app-recipes',
  appTimer: 'seed-app-timer',
  photoDay: 'seed-photo-day',
  photoDusk: 'seed-photo-dusk',
  photoNight: 'seed-photo-night',
  gifChart: 'seed-gif-chart',
  avatarMaya: 'seed-avatar-maya',
  avatarYael: 'seed-avatar-yael',
  avatarSofia: 'seed-avatar-sofia',
} as const

/** The three seeded people with an uploaded avatar: person id → media id. */
export const SEED_AVATARS: Readonly<Record<string, string>> = {
  [U.maya]: SEED_IMAGE.avatarMaya,
  [U.yael]: SEED_IMAGE.avatarYael,
  [U.sofia]: SEED_IMAGE.avatarSofia,
}

/** A seed post that carries images (`input.images`), or none. */
const imagesOf = (post: SeedPost): readonly { mediaId: string; alt?: string }[] => ('images' in post.input && post.input.images ? post.input.images : [])

/** Does a post need the image files (so it is left out when there is no blob store)? */
export const hasImages = (post: SeedPost): boolean => imagesOf(post).length > 0

export interface SeedMediaRows {
  media: MediaInsert[]
  postImages: { postId: string; mediaId: string; position: number; alt: string | null }[]
}

/**
 * The rows for every seed image: one `media` row per file (owned by the author of its post, or by the person whose avatar
 * it is), and one `post_images` row per image of a post. A post image is attached when its post was made; an avatar when
 * its person joined. Throws on a file nobody uses or an image used twice (a mistake in the seed data).
 */
export function buildMediaRows(posts: readonly SeedPost[], postTimes: ReadonlyMap<string, Date>, joined: Date): SeedMediaRows {
  const owner = new Map<string, { ownerId: string; kind: 'post' | 'avatar'; at: Date }>()
  const postImages: SeedMediaRows['postImages'] = []
  for (const post of posts) {
    imagesOf(post).forEach((image, position) => {
      if (owner.has(image.mediaId)) throw new Error(`Seed image ${image.mediaId} is used twice`)
      owner.set(image.mediaId, { ownerId: post.authorId, kind: 'post', at: postTimes.get(post.id) as Date })
      postImages.push({ postId: post.id, mediaId: image.mediaId, position, alt: image.alt ?? null })
    })
  }
  for (const [userId, mediaId] of Object.entries(SEED_AVATARS)) {
    if (owner.has(mediaId)) throw new Error(`Seed image ${mediaId} is used twice`)
    owner.set(mediaId, { ownerId: userId, kind: 'avatar', at: joined })
  }
  const known = new Map(SEED_MEDIA_FILES.map((f) => [f.id, f]))
  for (const id of owner.keys()) if (!known.has(id)) throw new Error(`Seed image ${id} has no file in the manifest`)
  const media: MediaInsert[] = []
  for (const file of SEED_MEDIA_FILES) {
    const use = owner.get(file.id)
    if (!use) throw new Error(`Seed file ${file.id} is used by no post and no avatar`)
    media.push({
      id: file.id,
      ownerId: use.ownerId,
      kind: use.kind,
      mime: file.mime,
      width: file.width,
      height: file.height,
      bytes: file.bytes,
      sha256: file.sha256,
      status: 'ready',
      thumb: 'ready',
      thumbCheckedAt: use.at,
      createdAt: use.at,
      attachedAt: use.at,
      isSeed: true,
    })
  }
  return { media, postImages }
}

export interface SeedObject {
  key: string
  body: Uint8Array
  contentType: string
}

/** The objects of the given images: the original under `media/<id>` and the thumbnail under `thumbs/<id>.webp`. Reads the committed files. */
export function seedObjects(ids: readonly string[]): SeedObject[] {
  const wanted = new Set(ids)
  return SEED_MEDIA_FILES.filter((f) => wanted.has(f.id)).flatMap((f) => [
    { key: mediaKey(f.id), body: new Uint8Array(readFileSync(new URL(f.file, DIR))), contentType: f.mime },
    { key: thumbKey(f.id), body: new Uint8Array(readFileSync(new URL(f.thumbFile, DIR))), contentType: 'image/webp' },
  ])
}
