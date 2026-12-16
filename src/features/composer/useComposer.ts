import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DataError, lastSignedInId, useCurrentUser, useData, useOnline, useRepoInfo, type Post, type PostType } from '@/data'
import type { ListingDraft, PostImage } from '@/data/types'
import { useHandleOf } from '@/components/mentions/useMentionState'
import { toast } from '@/lib/toast'
import { REPO_DEBOUNCE_MS, useDebounced } from './fields/RepoField'
import { useImages, type ImagesController } from './useImages'
import {
  EMPTY_STATE,
  buildInput,
  canList,
  effectiveType,
  fieldErrors,
  isBlank,
  readyImages,
  repoRefFromUrl,
  repoSource,
  takesImages,
  type ComposerImage,
  type ComposerState,
  type FieldErrors,
  type FieldName,
} from './validate'

/** What the form holds apart from its images, which `useImages` keeps. */
type Typed = Omit<ComposerState, 'images'>

/** An image of a restored draft: already uploaded, so it is ready; its thumbnail comes from the server. */
const fromDraft = (image: PostImage, index: number): ComposerImage => ({
  key: `draft-${index}-${image.mediaId}`,
  status: 'ready',
  progress: 1,
  mediaId: image.mediaId,
  alt: image.alt ?? '',
})

/** A draft is written this long after the last change (SPEC §6.4.2). */
export const DRAFT_SAVE_MS = 500

export type DraftStatus = 'idle' | 'saved' | 'quota'

/** The i18n key of what went wrong with a send. `unauthenticated` is also handled by the session guard. */
export type SubmitFailure =
  | 'composer.error.offline'
  | 'composer.error.offlineUnsaved'
  | 'composer.error.rateLimited'
  | 'composer.error.signedOut'
  | 'composer.error.signedOutUnsaved'
  | 'composer.error.imagesPaused'
  | 'composer.error.imageExpired'
  | 'composer.error.listingRate'
  | 'composer.error.notListable'
  | 'common.actionFailed'

/** `hasImages`: the post carried images, so a refusal as invalid is most likely an image the server no longer accepts (older than a day). */
function failureKey(error: unknown, hasImages: boolean): SubmitFailure {
  if (error instanceof DataError) {
    if (error.reason === 'uploads_paused') return 'composer.error.imagesPaused'
    // The listing's own limit (10 in 10 minutes) is told apart from the post limit, which has no reason.
    if (error.reason === 'listing_rate') return 'composer.error.listingRate'
    if (error.reason === 'not_listable') return 'composer.error.notListable'
    // Not reachable from the form (Templates is offered only for a template repository): not an image problem either.
    if (error.reason === 'template_only') return 'common.actionFailed'
    if (hasImages && (error.reason === 'media_invalid' || error.code === 'invalid')) return 'composer.error.imageExpired'
  }
  switch (error instanceof DataError ? error.code : undefined) {
    case 'offline':
      return 'composer.error.offline'
    case 'rate_limited':
      return 'composer.error.rateLimited'
    case 'unauthenticated':
      return 'composer.error.signedOut'
    default:
      return 'common.actionFailed'
  }
}

export interface Composer {
  state: ComposerState
  /** The images of the form: `add` is the one entry for the picker, paste and drop (it also turns a Text post into an Image post). */
  images: ImagesController
  /** The form takes images (not a Video post). */
  acceptsImages: boolean
  /** Text was pressed while images are in the form: it did nothing, and the screen says why until the next change. */
  typeHint: boolean
  setType(type: PostType): void
  /** The listing fields of the form (MK-spec §2). */
  setListing(listing: ListingDraft): void
  /** The post can be listed: the switch shows. */
  listable: boolean
  /** The repository of the post is a GitHub template: the Templates category is on offer. */
  isTemplate: boolean
  /** `caption` sets the caption; any other name is a type-specific field. */
  setField(name: string, value: string): void
  /** Marks a field as visited (on blur), so its message shows. */
  touch(name: FieldName): void
  /** The messages (i18n keys) of fields the person has touched. */
  errors: FieldErrors
  canSubmit: boolean
  submitting: boolean
  /** Why the last send failed (i18n key), until the next edit or send. */
  failure: SubmitFailure | undefined
  draftStatus: DraftStatus
  /** True once there is something typed worth discarding. */
  hasContent: boolean
  /** Null when nothing was sent (invalid, already sending, or it failed: see `failure`). */
  submit(): Promise<Post | null>
  /** Drops the draft and empties the form. */
  discard(): Promise<void>
  /** GitHub detection (SPEC §6.4.2): the lower-case `owner/name` found with a live site, or null. */
  setLiveDetected(fullName: string | null): void
}

/**
 * The composer's state, validation, draft and send (PLAN M3.6, M3.7). The draft is the person's own, on this device;
 * it is saved 500 ms after the last change, restored on mount, flushed when the composer unmounts or a send fails, and
 * cleared on a successful send. One send at a time, and none after one succeeded (nothing deduplicates on the server).
 */
export function useComposer(initialType?: PostType): Composer {
  const data = useData()
  const user = useCurrentUser()
  const { t } = useTranslation()
  const [typed, setTyped] = useState<Typed>({ type: initialType ?? 'text', caption: '', fields: {} })
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<SubmitFailure>()
  const [draftStatus, setDraftStatus] = useState<DraftStatus>('idle')
  const [loaded, setLoaded] = useState(false)
  const [liveDetectedFor, setLiveDetected] = useState<string | null>(null)
  const handleOf = useHandleOf()

  // Offline the session has no person; the last known one still owns the draft. Opened offline (after a reload), that is
  // the member who last used this device (§6.13): their draft shows and keeps saving, and Post is refused as offline.
  const online = useOnline()
  const [known, setKnown] = useState<string>()
  if (user && user.id !== known) setKnown(user.id)
  const userId = user?.id ?? known ?? (online ? undefined : lastSignedInId())

  const tRef = useRef(t)
  useEffect(() => {
    tRef.current = t
  })
  const latest = useRef<ComposerState>({ ...EMPTY_STATE, ...typed })
  const dirty = useRef(false) // a change not yet written to the draft
  const edited = useRef(false) // the person typed or switched type: a late draft must not overwrite that
  const done = useRef(false) // sent (or discarded): nothing is written to the draft any more
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined) // the pending debounced write
  const inFlight = useRef(false)
  const autoImage = useRef(false) // the type went from Text to Image because images were added: removing the last one goes back
  const typedRef = useRef(typed)
  useEffect(() => {
    typedRef.current = typed
  })

  const [typeHint, setTypeHint] = useState(false)
  const markChanged = useCallback(() => {
    edited.current = true
    dirty.current = true
    setFailure(undefined)
    setTypeHint(false)
  }, [])
  const imgs = useImages({ onChange: markChanged })
  const { add, remove, replace, discardAll, removeUnused } = imgs
  const state = useMemo<ComposerState>(() => {
    const next: ComposerState = { ...typed, images: imgs.images }
    // A text post with images is an Image post (IM-spec §1).
    return { ...next, type: effectiveType(next) }
  }, [typed, imgs.images])

  const write = useCallback(async () => {
    if (!userId || done.current) return
    dirty.current = false
    const current = latest.current
    // The draft keeps the images that arrived (their ids); one still on its way is not part of it.
    const images = readyImages(current)
    try {
      if (isBlank({ ...current, images: [] }) && images.length === 0) {
        await data.drafts.clear(userId)
        setDraftStatus('idle')
      } else {
        await data.drafts.save(userId, {
          type: current.type,
          caption: current.caption,
          fields: current.fields,
          ...(current.listing ? { listing: current.listing } : {}),
          ...(images.length > 0 ? { images } : {}),
          savedAt: new Date().toISOString(),
        })
        if (done.current) {
          // Sent or discarded while this write was on its way: the draft must not come back.
          await data.drafts.clear(userId).catch(() => undefined)
          return
        }
        setDraftStatus('saved')
      }
    } catch (error) {
      setDraftStatus(error instanceof DataError && error.code === 'quota' ? 'quota' : 'idle')
    }
  }, [data, userId])
  const writeRef = useRef(write)
  useEffect(() => {
    writeRef.current = write
  }, [write])

  // Restore the draft once, as soon as the person is known.
  const restoredFor = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!userId || restoredFor.current === userId) return
    restoredFor.current = userId
    let live = true
    void data.drafts.restore(userId).then(({ draft, expired }) => {
      if (!live) return
      if (draft && !edited.current) {
        const next: Typed = { type: initialType ?? draft.type, caption: draft.caption, fields: draft.fields, ...(draft.listing ? { listing: draft.listing } : {}) }
        const images = (draft.images ?? []).map(fromDraft)
        latest.current = { ...next, images }
        setTyped(next)
        replace(images)
        if (expired) toast(tRef.current('composer.images.expired'))
        // What was typed in an earlier visit shows its messages at once, so a draft that cannot be posted says why.
        setTouched(
          new Set([
            'caption',
            ...Object.entries(next.fields).filter(([, value]) => value.trim()).map(([name]) => name),
            ...(next.listing?.title.trim() ? ['listingTitle'] : []),
          ]),
        )
        setDraftStatus('saved')
      }
      setLoaded(true)
    }, () => live && setLoaded(true))
    return () => {
      live = false
      restoredFor.current = undefined
    }
  }, [data, userId, initialType, replace])

  useEffect(() => {
    latest.current = state
    if (!loaded || !dirty.current) return
    timer.current = setTimeout(() => void writeRef.current(), DRAFT_SAVE_MS)
    return () => clearTimeout(timer.current)
  }, [state, loaded])

  // Leaving with a change still waiting: write it now.
  useEffect(
    () => () => {
      if (dirty.current && !done.current) void writeRef.current()
    },
    [],
  )

  const change = useCallback(
    (update: (current: Typed) => Typed) => {
      markChanged()
      setTyped((current) => update(current))
    },
    [markChanged],
  )

  const setType = useCallback(
    (type: PostType) => {
      // A text post with images is an Image post: Text waits until the images are removed.
      if (type === 'text' && latest.current.images.length > 0) return setTypeHint(true)
      autoImage.current = false
      change((current) => ({ ...current, type }))
    },
    [change],
  )
  const setField = useCallback(
    (name: string, value: string) => {
      setTouched((current) => new Set(current).add(name))
      change((current) =>
        name === 'caption'
          ? { ...current, caption: value }
          : { ...current, fields: { ...current.fields, [name]: value } },
      )
    },
    [change],
  )
  const setListing = useCallback((listing: ListingDraft) => change((current) => ({ ...current, listing })), [change])
  const addImages = useCallback(
    (files: readonly File[]) => {
      if (!takesImages(typedRef.current.type)) return 0
      const took = add(files)
      if (took > 0 && typedRef.current.type === 'text') {
        autoImage.current = true
        setTyped((current) => ({ ...current, type: 'image' }))
      }
      return took
    },
    [add],
  )
  const removeImage = useCallback(
    (key: string) => {
      remove(key)
      // Back to Text only when this form made it an Image post (not when the person chose Image).
      if (autoImage.current && latest.current.images.every((image) => image.key === key)) {
        autoImage.current = false
        setTyped((current) => (current.type === 'image' ? { ...current, type: 'text' } : current))
      }
    },
    [remove],
  )
  const touch = useCallback((name: FieldName) => setTouched((current) => (current.has(name) ? current : new Set(current).add(name))), [])

  // GitHub says whether the repository named now is a template (the same answer the project card reads): Templates is then a category.
  const repo = repoRefFromUrl(useDebounced(repoSource(state), REPO_DEBOUNCE_MS))
  const isTemplate = useRepoInfo(repo?.owner ?? '', repo?.name ?? '').data?.isTemplate === true && repo !== null
  const detection = useMemo(() => ({ liveDetectedFor, isTemplate }), [liveDetectedFor, isTemplate])
  const allErrors = useMemo(() => fieldErrors(state, detection, { handleOf }), [state, detection, handleOf])
  const errors = useMemo(
    () => Object.fromEntries(Object.entries(allErrors).filter(([name]) => touched.has(name))) as FieldErrors,
    [allErrors, touched],
  )
  const input = useMemo(() => buildInput(state, detection, { handleOf }), [state, detection, handleOf])

  const submit = useCallback(async (): Promise<Post | null> => {
    const body = input
    if (!body || !userId || inFlight.current) return null
    // Set before React re-renders: a double click or a doubled Enter sends one request.
    inFlight.current = true
    setSubmitting(true)
    setFailure(undefined)
    try {
      const post = await data.posts.create(userId, body)
      // What was uploaded and not used (a Video post keeps none) is deleted now, not left for the sweep.
      removeUnused(new Set(('images' in body ? body.images : undefined)?.map((image) => image.mediaId)))
      // Never reset after a success: the composer is about to close, and a late second click must not post again.
      done.current = true
      await data.drafts.clear(userId).catch(() => undefined)
      return post
    } catch (error) {
      const key = failureKey(error, 'images' in body && (body.images?.length ?? 0) > 0)
      // Whatever was typed in the last half second is kept, whether or not the session guard takes over next. The
      // message waits for that, because what it says about the draft depends on whether it could be saved.
      await writeRef.current()
      inFlight.current = false
      setSubmitting(false)
      setFailure(key)
      return null
    }
  }, [data, input, userId, removeUnused])

  const discard = useCallback(async () => {
    // `done` stays set: the composer closes right after, and nothing typed meanwhile may bring the draft back.
    done.current = true
    dirty.current = false
    clearTimeout(timer.current)
    if (userId) await data.drafts.clear(userId).catch(() => undefined)
    // Uploaded images are deleted at once (IM-spec §1 Discard); the close does not wait for the answer.
    void discardAll()
    setTyped((current) => ({ type: current.type, caption: '', fields: {} }))
    setTouched(new Set())
    setDraftStatus('idle')
  }, [data, userId, discardAll])

  // The messages that say the draft is saved must not appear when the device had no room for it.
  const shownFailure: SubmitFailure | undefined =
    draftStatus !== 'quota'
      ? failure
      : failure === 'composer.error.offline'
        ? 'composer.error.offlineUnsaved'
        : failure === 'composer.error.signedOut'
          ? 'composer.error.signedOutUnsaved'
          : failure

  return {
    state,
    images: { ...imgs, add: addImages, remove: removeImage },
    acceptsImages: takesImages(state.type),
    typeHint,
    setType,
    setListing,
    listable: canList(state),
    isTemplate,
    setField,
    touch,
    errors,
    canSubmit: input !== null && !submitting && Boolean(userId),
    submitting,
    failure: shownFailure,
    draftStatus,
    hasContent: !isBlank(state),
    submit,
    discard,
    setLiveDetected,
  }
}
