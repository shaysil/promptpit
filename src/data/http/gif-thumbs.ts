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
/** The server calls a thumbnail missing for good 5 min after the upload (the post, or its last edit, is newer than its images). */
const SETTLED_AFTER_MS = 5 * 60_000 + 5_000
/** The settle rule needs this many looks first, so a device clock that runs ahead cannot stop a watcher at once. */
const MIN_LOOKS = 2
/** A watcher never outlives this, whatever the clocks say. */
const WATCH_MAX_MS = 6 * 60_000

type Image = { mediaId: string; mime: string; thumbReady: boolean }

/** The images of a post that have a size (a reader's view of them; the post of a draft or an edit has only references). */
function imagesOf(post: Post): Image[] {
  if (!('images' in post) || !post.images) return []
  return post.images.filter((image): image is typeof image & Image => typeof (image as Partial<Image>).mime === 'string')
}

export interface GifThumbs {
  /**
   * Starts watching the GIFs without a ready thumbnail among `posts` (the ones already watched, or done, are ignored).
   * `epoch` is the session's at the time the posts were read.
   */
  watch(posts: readonly Post[], epoch?: number): void
}

export function createGifThumbs(ctx: HttpContext, fetchImpl?: typeof fetch): GifThumbs {
  const { queryClient } = ctx
  /** Media ids being watched or finished, with the session epoch of the watcher: a new session may ask again. */
  const seen = new Map<string, number>()
  /** Media ids whose thumbnail a post read has shown ready (whichever watcher saw it), so their own watchers stop. */
  const ready = new Set<string>()

  /** The HEAD; false when it was not sent (offline). A failure counts as sent: the next look tries again. */
  async function look(mediaId: string): Promise<boolean> {
    if (!onlineManager.isOnline() || navigator.onLine === false) return false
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
      // A server error: the next look tries again.
    }
    return true
  }

  /**
   * Reads the post and sets `thumbReady` in the caches for every GIF it reports ready. `'ready'` when `mediaId` is one of
   * them, `'gone'` when the post is deleted or the session changed, else `'waiting'`.
   */
  async function check(postId: string, mediaId: string, epoch: number): Promise<'ready' | 'gone' | 'waiting'> {
    let fresh
    try {
      fresh = await orUndefined(ctx.call('GET', DATA_ROUTES.post(postId), wire.postWire))
    } catch {
      return 'waiting'
    }
    if (epoch !== ctx.session.epoch() || !fresh) return 'gone'
    const found = new Set(imagesOf(fresh).filter((image) => image.thumbReady).map((image) => image.mediaId))
    if (found.size === 0) return 'waiting'
    const mark = (old: Post): Post => {
      if (old.id !== postId || !('images' in old) || !old.images) return old
      return { ...old, images: old.images.map((image) => (found.has(image.mediaId) ? { ...image, thumbReady: true } : image)) } as Post
    }
    patchPost(queryClient, postId, mark)
    queryClient.setQueriesData<Post[]>({ queryKey: keys.userProjectsAll }, (items) => items?.map(mark))
    for (const id of found) ready.add(id)
    return found.has(mediaId) ? 'ready' : 'waiting'
  }

  function watchOne(postId: string, mediaId: string, changedAt: string, epoch: number) {
    const started = Date.now()
    const changed = Date.parse(changedAt)

    const schedule = (attempt: number) => {
      const delay = attempt === 0 ? FIRST_LOOK_MS : attempt === 1 ? SECOND_LOOK_MS : LOOK_EVERY_MS
      setTimeout(() => void run(attempt), delay)
    }

    async function run(attempt: number) {
      if (epoch !== ctx.session.epoch()) {
        // Signed out or switched: the next session may ask again.
        if (seen.get(mediaId) === epoch) seen.delete(mediaId)
        ready.delete(mediaId)
        return
      }
      if (ready.delete(mediaId)) return
      let outcome: 'ready' | 'gone' | 'waiting' = 'waiting'
      if (await look(mediaId)) outcome = await check(postId, mediaId, epoch)
      if (outcome === 'ready') ready.delete(mediaId)
      if (outcome !== 'waiting') return
      const now = Date.now()
      // From 5 min after the upload (the post, or its last edit, is never older) any look settles the thumbnail, so another
      // would learn nothing. Two looks at least: the device clock may be wrong.
      const settled = attempt + 1 >= MIN_LOOKS && Number.isFinite(changed) && now - changed >= SETTLED_AFTER_MS
      if (settled || now - started + LOOK_EVERY_MS > WATCH_MAX_MS) return
      schedule(attempt + 1)
    }

    schedule(0)
  }

  return {
    watch(posts, epoch = ctx.session.epoch()) {
      for (const post of posts) {
        // Authors can add images when they edit, and an image is never newer than the edit that added it.
        const editedAt = 'editedAt' in post ? post.editedAt : undefined
        const changedAt = editedAt && Date.parse(editedAt) > Date.parse(post.createdAt) ? editedAt : post.createdAt
        for (const image of imagesOf(post)) {
          if (image.mime !== 'image/gif' || image.thumbReady || seen.get(image.mediaId) === epoch) continue
          seen.set(image.mediaId, epoch)
          watchOne(post.id, image.mediaId, changedAt, epoch)
        }
      }
    },
  }
}
