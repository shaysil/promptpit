// The images of a form (IM-spec §1): picking, preparing on the device, sending, retrying, removing and ordering. Shared by the
// composer and the edit dialog. Each picked file is prepared and uploaded at once (`media.process`, then `media.upload`), so Post
// waits only for the last upload. A stopped or failed upload discards its own row (`media.upload`); `remove` and `discardAll`
// delete what already arrived. The list lives in a ref as well as in state, so two picks in one tick cannot pass the limit.
import { useCallback, useEffect, useRef, useState } from 'react'
import { MEDIA_LIMITS } from '@shared/rules/media.ts'
import { useData } from '@/data'
import type { ProcessedImage } from '@/lib/image/types'
import { imageFailure } from './image-failure'
import type { ComposerImage } from './validate'

interface Run {
  /** The picked file, until it is prepared. */
  file?: File
  /** The prepared image, kept until it is uploaded, so Retry sends the same bytes. */
  processed?: ProcessedImage
  controller: AbortController
}

export interface ImagesOptions {
  /** What the pictures are for: a post (the default) or a chat message (`kind` of the upload, and its size rules). */
  kind?: 'post' | 'message'
  initial?: ComposerImage[]
  /** The list changed in a way a draft must keep (an image arrived, was removed or moved, a description was typed). */
  onChange?(): void
}

export interface ImagesController {
  images: ComposerImage[]
  /** The last pick (or a pick with no room left) was cut at the limit. */
  limitHit: boolean
  /** Starts every file that fits (up to four images in all) and returns how many it took. */
  add(files: readonly File[]): number
  /** Says the limit was reached, without a pick (the Add button of a full list). */
  notifyFull(): void
  remove(key: string): void
  /** Moves an image one place earlier (-1) or later (1). */
  move(key: string, delta: -1 | 1): void
  setAlt(key: string, alt: string): void
  retry(key: string): void
  /** Replaces the list (a restored draft). */
  replace(images: ComposerImage[]): void
  /** Empties the list after a send (the images now belong to the message): previews are released and the limit note is cleared. Nothing is deleted. */
  reset(): void
  /** Stops what is on its way and deletes every upload that is not on a post. The list is emptied. */
  discardAll(): Promise<void>
  /** Deletes the uploads that are not on a post and not in `keep` (what the sent post did not use). */
  removeUnused(keep: ReadonlySet<string>): void
}

let counter = 0
const newKey = () => `img-${Date.now().toString(36)}-${++counter}`

const swallow = () => undefined

export function useImages({ kind = 'post', initial, onChange }: ImagesOptions = {}): ImagesController {
  const data = useData()
  const [images, setImages] = useState<ComposerImage[]>(initial ?? [])
  const [limitHit, setLimitHit] = useState(false)
  const list = useRef(images)
  const runs = useRef(new Map<string, Run>())
  const urls = useRef(new Set<string>())
  const dataRef = useRef(data)
  const changed = useRef(onChange)
  useEffect(() => {
    dataRef.current = data
    changed.current = onChange
  })

  const commit = useCallback((next: ComposerImage[]) => {
    list.current = next
    setImages(next)
  }, [])
  const patch = useCallback(
    (key: string, change: Partial<ComposerImage>) => {
      if (!list.current.some((image) => image.key === key)) return
      commit(list.current.map((image) => (image.key === key ? { ...image, ...change } : image)))
    },
    [commit],
  )

  const preview = useCallback((image: ProcessedImage): string | undefined => {
    if (typeof URL.createObjectURL !== 'function') return undefined
    // A GIF is not played in the thumbnail for someone who asked for less motion.
    if (image.mime === 'image/gif' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const url = URL.createObjectURL(image.blob)
    urls.current.add(url)
    return url
  }, [])
  const release = useCallback((url: string | undefined) => {
    if (!url || !urls.current.delete(url)) return
    URL.revokeObjectURL(url)
  }, [])

  const execute = useCallback(
    async (key: string) => {
      const run = runs.current.get(key)
      if (!run) return
      const { signal } = run.controller
      try {
        if (!run.processed && run.file) {
          patch(key, { status: 'processing', progress: 0, failure: undefined })
          const processed = await dataRef.current.media.process(run.file, kind)
          if (signal.aborted) return
          run.processed = processed
          run.file = undefined
          patch(key, { preview: preview(processed) })
        }
        if (!run.processed) return
        patch(key, { status: 'uploading', progress: 0, failure: undefined })
        const media = await dataRef.current.media.upload(
          run.processed,
          kind,
          (fraction) => {
            if (!signal.aborted) patch(key, { progress: fraction })
          },
          signal,
        )
        if (signal.aborted) return
        runs.current.delete(key)
        patch(key, { status: 'ready', progress: 1, mediaId: media.id, width: media.width, height: media.height, mime: media.mime })
        changed.current?.()
      } catch (error) {
        if (signal.aborted) return
        patch(key, { status: 'failed', failure: imageFailure(error) })
      }
    },
    [patch, preview, kind],
  )

  const add = useCallback(
    (files: readonly File[]) => {
      const room = Math.max(0, MEDIA_LIMITS.maxImages - list.current.length)
      const take = files.slice(0, room)
      setLimitHit(files.length > take.length)
      if (take.length === 0) return 0
      const started = take.map((file) => ({ key: newKey(), file }))
      for (const { key, file } of started) runs.current.set(key, { file, controller: new AbortController() })
      commit([...list.current, ...started.map(({ key }): ComposerImage => ({ key, status: 'processing', progress: 0, alt: '' }))])
      changed.current?.()
      for (const { key } of started) void execute(key)
      return take.length
    },
    [commit, execute],
  )

  const remove = useCallback(
    (key: string) => {
      const image = list.current.find((item) => item.key === key)
      if (!image) return
      runs.current.get(key)?.controller.abort()
      runs.current.delete(key)
      release(image.preview)
      commit(list.current.filter((item) => item.key !== key))
      setLimitHit(false)
      // A stored image that is not on a post is deleted now; one on the post goes when the edit is saved.
      if (image.mediaId && !image.attached) void dataRef.current.media.remove(image.mediaId).catch(swallow)
      changed.current?.()
    },
    [commit, release],
  )

  const move = useCallback(
    (key: string, delta: -1 | 1) => {
      const from = list.current.findIndex((item) => item.key === key)
      const to = from + delta
      if (from < 0 || to < 0 || to >= list.current.length) return
      const next = [...list.current]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item!)
      commit(next)
      changed.current?.()
    },
    [commit],
  )

  const setAlt = useCallback(
    (key: string, alt: string) => {
      patch(key, { alt })
      changed.current?.()
    },
    [patch],
  )

  const retry = useCallback(
    (key: string) => {
      const run = runs.current.get(key)
      if (!run) return
      run.controller = new AbortController()
      void execute(key)
    },
    [execute],
  )

  const replace = useCallback((next: ComposerImage[]) => commit(next), [commit])

  const reset = useCallback(() => {
    for (const run of runs.current.values()) run.controller.abort()
    runs.current.clear()
    for (const url of urls.current) URL.revokeObjectURL(url)
    urls.current.clear()
    commit([])
    setLimitHit(false)
  }, [commit])

  const discardAll = useCallback(async () => {
    const current = list.current
    for (const run of runs.current.values()) run.controller.abort()
    runs.current.clear()
    for (const url of urls.current) URL.revokeObjectURL(url)
    urls.current.clear()
    commit([])
    setLimitHit(false)
    await Promise.allSettled(
      current.filter((image) => image.mediaId && !image.attached).map((image) => dataRef.current.media.remove(image.mediaId!)),
    )
  }, [commit])

  const removeUnused = useCallback((keep: ReadonlySet<string>) => {
    for (const image of list.current) {
      if (image.mediaId && !image.attached && !keep.has(image.mediaId)) void dataRef.current.media.remove(image.mediaId).catch(swallow)
    }
  }, [])

  // Leaving the form stops what is on its way (the upload discards its own row). Uploads that arrived stay for the draft.
  useEffect(() => {
    const running = runs.current
    const objectUrls = urls.current
    return () => {
      for (const run of running.values()) run.controller.abort()
      running.clear()
      for (const url of objectUrls) URL.revokeObjectURL(url)
      objectUrls.clear()
    }
  }, [])

  return {
    images,
    limitHit,
    add,
    notifyFull: useCallback(() => setLimitHit(true), []),
    remove,
    move,
    setAlt,
    retry,
    replace,
    reset,
    discardAll,
    removeUnused,
  }
}
