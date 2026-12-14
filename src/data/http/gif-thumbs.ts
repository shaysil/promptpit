// GIF thumbnails (IM.16 follow-up, IM-spec §1). The server decides whether an image has a thumbnail only when someone asks for
// `GET /api/data/media/<id>?v=thumb`, and the grid loads a GIF's original, so for a GIF nobody asks and `thumbReady` stays false
// (a reader with reduced motion then sees only the placeholder). When a post with such a GIF arrives, this asks once in a
// while: a HEAD that is not followed (the answer is a 302 to the bucket and says nothing), then one read of the post to learn
// whether the server found the thumbnail. When it did, the cached copies of the post get `thumbReady` in place. Not per render
// and not per feed read: one watcher per media id for the session.
import { DATA_ROUTES } from '@shared/data-api.ts'
import { onlineManager } from '@tanstack/react-query'
import type { Post } from '../types'
import { orUndefined, type HttpContext } from './context'
import { keys, patchPost } from './keys'
import * as wire from './wire'

/** Pauses before each look. The server looks from 10 s after the upload and at most once a minute per id, so later looks are a minute apart. */
const FIRST_LOOK_MS = 3_000
const SECOND_LOOK_MS = 20_000
const LOOK_EVERY_MS = 61_000
/** The server calls a thumbnail missing for good 5 min after the upload (the post is newer than its images). */
const SETTLED_AFTER_MS = 5 * 60_000 + 5_000
/** A watcher never outlives this, whatever the clocks say. */
const WATCH_MAX_MS = 6 * 60_000

type Image = { mediaId: string; mime: string; thumbReady: boolean }

/** The images of a post that have a size (a reader's view of them; the post of a draft or an edit has only references). */
function imagesOf(post: Post): Image[] {
  if (!('images' in post) || !post.images) return []
  return post.images.filter((image): image is typeof image & Image => typeof (image as Partial<Image>).mime === 'string')
}

export interface GifThumbs {
  /** Starts watching the GIFs without a ready thumbnail among `posts` (the ones already watched, or done, are ignored). */
  watch(posts: readonly Post[]): void
}

export function createGifThumbs(ctx: HttpContext, fetchImpl?: typeof fetch): GifThumbs {
  const { queryClient } = ctx
  /** Media ids being watched or finished in this session. */
  const seen = new Set<string>()

  async function look(mediaId: string): Promise<void> {
    if (!onlineManager.isOnline() || navigator.onLine === false) return
    try {
      const send = fetchImpl ?? fetch
      // `no-store`: a cached 302 from an earlier `<img>` request would hide the server's answer from the server.
      await send(new URL(DATA_ROUTES.media(mediaId, 'thumb'), window.location.origin).href, {
        method: 'HEAD',
        redirect: 'manual',
        cache: 'no-store',
        credentials: 'same-origin',
      })
    } catch {
      // Offline or a server error: the next look tries again.
    }
  }

  /** Reads the post; `'ready'` after setting `thumbReady` in the caches, `'gone'` when the post is deleted, else `'waiting'`. */
  async function check(postId: string, mediaId: string, epoch: number): Promise<'ready' | 'gone' | 'waiting'> {
    let fresh
    try {
      fresh = await orUndefined(ctx.call('GET', DATA_ROUTES.post(postId), wire.postWire))
    } catch {
      return 'waiting'
    }
    if (epoch !== ctx.session.epoch()) return 'gone'
    if (!fresh) return 'gone'
    if (!imagesOf(fresh).some((image) => image.mediaId === mediaId && image.thumbReady)) return 'waiting'
    const mark = (old: Post): Post => {
      if (old.id !== postId || !('images' in old) || !old.images) return old
      return { ...old, images: old.images.map((image) => (image.mediaId === mediaId ? { ...image, thumbReady: true } : image)) } as Post
    }
    patchPost(queryClient, postId, mark)
    queryClient.setQueriesData<Post[]>({ queryKey: keys.userProjectsAll }, (items) => items?.map(mark))
    return 'ready'
  }

  function watchOne(postId: string, mediaId: string, createdAt: string) {
    const epoch = ctx.session.epoch()
    const started = Date.now()
    const postedAt = Date.parse(createdAt)

    const schedule = (attempt: number) => {
      const delay = attempt === 0 ? FIRST_LOOK_MS : attempt === 1 ? SECOND_LOOK_MS : LOOK_EVERY_MS
      setTimeout(() => void run(attempt), delay)
    }

    async function run(attempt: number) {
      if (epoch !== ctx.session.epoch()) return seen.delete(mediaId) // signed out: the next session may ask again
      await look(mediaId)
      const outcome = await check(postId, mediaId, epoch)
      if (outcome !== 'waiting') return
      const now = Date.now()
      // From 5 min after the upload any look settles the thumbnail, so another would learn nothing.
      const settled = Number.isFinite(postedAt) && now - postedAt >= SETTLED_AFTER_MS
      if (settled || now - started + LOOK_EVERY_MS > WATCH_MAX_MS) return
      schedule(attempt + 1)
    }

    schedule(0)
  }

  return {
    watch(posts) {
      for (const post of posts) {
        for (const image of imagesOf(post)) {
          if (image.mime !== 'image/gif' || image.thumbReady || seen.has(image.mediaId)) continue
          seen.add(image.mediaId)
          watchOne(post.id, image.mediaId, post.createdAt)
        }
      }
    },
  }
}
