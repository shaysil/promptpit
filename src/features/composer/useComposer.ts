import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DataError, lastSignedInId, useCurrentUser, useData, useOnline, type LinkPreview, type Post, type PostType } from '@/data'
import { EMPTY_STATE, buildInput, fieldErrors, isBlank, type ComposerState, type FieldErrors, type FieldName } from './validate'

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
  | 'common.actionFailed'

function failureKey(error: unknown): SubmitFailure {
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
  setType(type: PostType): void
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
  /** The preview the server read for the Link address (SPEC §6.6), or null; it is stored with the post when it fits the address. */
  setLinkPreview(preview: LinkPreview | null): void
}

/**
 * The composer's state, validation, draft and send (PLAN M3.6, M3.7). The draft is the person's own, on this device;
 * it is saved 500 ms after the last change, restored on mount, flushed when the composer unmounts or a send fails, and
 * cleared on a successful send. One send at a time, and none after one succeeded (nothing deduplicates on the server).
 */
export function useComposer(initialType?: PostType): Composer {
  const data = useData()
  const user = useCurrentUser()
  const [state, setState] = useState<ComposerState>({ ...EMPTY_STATE, type: initialType ?? 'text' })
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<SubmitFailure>()
  const [draftStatus, setDraftStatus] = useState<DraftStatus>('idle')
  const [loaded, setLoaded] = useState(false)
  const [liveDetectedFor, setLiveDetected] = useState<string | null>(null)
  const [preview, setLinkPreview] = useState<LinkPreview | null>(null)

  // Offline the session has no person; the last known one still owns the draft. Opened offline (after a reload), that is
  // the member who last used this device (§6.13): their draft shows and keeps saving, and Post is refused as offline.
  const online = useOnline()
  const [known, setKnown] = useState<string>()
  if (user && user.id !== known) setKnown(user.id)
  const userId = user?.id ?? known ?? (online ? undefined : lastSignedInId())

  const latest = useRef(state)
  const dirty = useRef(false) // a change not yet written to the draft
  const edited = useRef(false) // the person typed or switched type: a late draft must not overwrite that
  const done = useRef(false) // sent (or discarded): nothing is written to the draft any more
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined) // the pending debounced write
  const inFlight = useRef(false)

  const write = useCallback(async () => {
    if (!userId || done.current) return
    dirty.current = false
    const current = latest.current
    try {
      if (isBlank(current)) {
        await data.drafts.clear(userId)
        setDraftStatus('idle')
      } else {
        await data.drafts.save(userId, { type: current.type, caption: current.caption, fields: current.fields, savedAt: new Date().toISOString() })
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
    void data.drafts.get(userId).then((draft) => {
      if (!live) return
      if (draft && !edited.current) {
        const next: ComposerState = { type: initialType ?? draft.type, caption: draft.caption, fields: draft.fields }
        latest.current = next
        setState(next)
        // What was typed in an earlier visit shows its messages at once, so a draft that cannot be posted says why.
        setTouched(new Set(['caption', ...Object.entries(next.fields).filter(([, value]) => value.trim()).map(([name]) => name)]))
        setDraftStatus('saved')
      }
      setLoaded(true)
    }, () => live && setLoaded(true))
    return () => {
      live = false
      restoredFor.current = undefined
    }
  }, [data, userId, initialType])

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

  const change = useCallback((update: (current: ComposerState) => ComposerState) => {
    edited.current = true
    dirty.current = true
    setFailure(undefined)
    setState((current) => update(current))
  }, [])

  const setType = useCallback((type: PostType) => change((current) => ({ ...current, type })), [change])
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
  const touch = useCallback((name: FieldName) => setTouched((current) => (current.has(name) ? current : new Set(current).add(name))), [])

  const allErrors = useMemo(() => fieldErrors(state, { liveDetectedFor, preview }), [state, liveDetectedFor, preview])
  const errors = useMemo(
    () => Object.fromEntries(Object.entries(allErrors).filter(([name]) => touched.has(name))) as FieldErrors,
    [allErrors, touched],
  )
  const input = useMemo(() => buildInput(state, { liveDetectedFor, preview }), [state, liveDetectedFor, preview])

  const submit = useCallback(async (): Promise<Post | null> => {
    const body = input
    if (!body || !userId || inFlight.current) return null
    // Set before React re-renders: a double click or a doubled Enter sends one request.
    inFlight.current = true
    setSubmitting(true)
    setFailure(undefined)
    try {
      const post = await data.posts.create(userId, body)
      // Never reset after a success: the composer is about to close, and a late second click must not post again.
      done.current = true
      await data.drafts.clear(userId).catch(() => undefined)
      return post
    } catch (error) {
      const key = failureKey(error)
      // Whatever was typed in the last half second is kept, whether or not the session guard takes over next. The
      // message waits for that, because what it says about the draft depends on whether it could be saved.
      await writeRef.current()
      inFlight.current = false
      setSubmitting(false)
      setFailure(key)
      return null
    }
  }, [data, input, userId])

  const discard = useCallback(async () => {
    // `done` stays set: the composer closes right after, and nothing typed meanwhile may bring the draft back.
    done.current = true
    dirty.current = false
    clearTimeout(timer.current)
    if (userId) await data.drafts.clear(userId).catch(() => undefined)
    setState((current) => ({ ...EMPTY_STATE, type: current.type }))
    setTouched(new Set())
    setDraftStatus('idle')
  }, [data, userId])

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
    setType,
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
    setLinkPreview,
  }
}
