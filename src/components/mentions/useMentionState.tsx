// The logic of the mention input (IM-spec §4): what the textarea shows (the stored text with each `<@ID>` as `@handle`), the
// mention ranges that go with it, the people picker and its keys. The pure rules are in shared/rules/mentions.ts; this hook only
// wires them to a native textarea. The stored text is the one source of truth: the displayed text and the ranges are derived
// from `value` on every render, so a handle change, a reset after sending and an edit in another place all stay correct.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  MAX_MENTIONS,
  deserialize,
  mentionIds,
  mentionTrigger,
  rebaseRanges,
  searchKey,
  serialize,
  type HandleOf,
  type MentionRange,
} from '@shared/rules/mentions.ts'
import { useCurrentUser, useFriends, useUsers, type User } from '@/data'

/** People the picker shows at once. */
export const PICKER_SIZE = 6

/** The cohort and the current handles. `ready` is false until the list has arrived (or while it cannot be read). */
function usePeople() {
  const users = useUsers().data
  const byId = useMemo(() => new Map((users ?? []).map((user) => [user.id, user])), [users])
  const handleOf = useCallback<HandleOf>((id) => byId.get(id)?.handle, [byId])
  return { users, ready: users !== undefined, handleOf }
}

/** Who can be mentioned and who is a friend. */
export function useMentionDirectory() {
  const people = usePeople()
  const me = useCurrentUser()
  const friends = useFriends(me?.id ?? '').data
  const friendIds = useMemo(() => new Set((friends ?? []).map((friend) => friend.id)), [friends])
  return { ...people, friendIds }
}

/** The current handles, for showing a stored text to a reader (`MentionText`): `ready` is false until the cohort has arrived. */
export function useMentionNames(): { ready: boolean; handleOf: HandleOf } {
  const { ready, handleOf } = usePeople()
  return { ready, handleOf }
}

// While the people are not known the shortest handle is assumed, so a length is never counted too high.
const SHORTEST: HandleOf = () => 'xyz'

/** The current handle of a person, for lengths and counters (`displayLength(value, useHandleOf())`). */
export function useHandleOf(): HandleOf {
  const { ready, handleOf } = usePeople()
  return ready ? handleOf : SHORTEST
}

const UNKNOWN = 'unknown'

/** The characters a handle (or the start of a name) is made of: what the pick replaces after the caret. */
const RUN = /^[\p{L}\p{N}\p{M}_-]+/u

/**
 * Edits the field through the browser, so its undo stack (Ctrl+Z) keeps the step. `insertText` over the range, or `delete` for
 * an empty `text`. False when the browser has no such command or refuses it; the caller then sets the value itself.
 */
function editNatively(el: HTMLTextAreaElement, from: number, to: number, text: string): boolean {
  if (typeof document.execCommand !== 'function') return false
  try {
    el.setSelectionRange(from, to)
    return text === '' ? document.execCommand('delete') : document.execCommand('insertText', false, text)
  } catch {
    return false
  }
}

/** Words of a name start a match too: "Omar Haddad" is found by `had`. */
const SPLIT = /[\s._-]+/u

/** The people whose handle or a word of whose name starts with the query (case- and niqqud-insensitive), friends first, then by name. */
export function matchPeople(
  people: readonly User[],
  query: string,
  friendIds: ReadonlySet<string>,
  locale: string,
  limit = PICKER_SIZE,
): User[] {
  const q = searchKey(query)
  const hit = (user: User) =>
    q === '' ||
    searchKey(user.handle).startsWith(q) ||
    searchKey(user.displayName)
      .split(SPLIT)
      .some((word) => word.startsWith(q))
  return people
    .filter(hit)
    .sort((a, b) => Number(friendIds.has(b.id)) - Number(friendIds.has(a.id)) || a.displayName.localeCompare(b.displayName, locale))
    .slice(0, limit)
}

interface Options {
  /** The stored text. */
  value: string
  onChange(stored: string): void
  field: RefObject<HTMLTextAreaElement | null>
  /** The people the picker offers; everyone in the cohort when not given. */
  candidates?: readonly User[]
}

/** A key that belongs to the keyboard (an IME is composing, or the browser says so with keyCode 229). */
export const composingKey = (event: KeyboardEvent) => event.nativeEvent.isComposing || event.keyCode === 229

export function useMentionState({ value, onChange, field, candidates }: Options) {
  const { i18n } = useTranslation()
  const directory = useMentionDirectory()
  const { ready, handleOf, friendIds } = directory
  // Until the people are known a token cannot be shown; it stays in the text, whole, so editing cannot lose a mention.
  // A token nobody knows (a person who left) shows as `@unknown` but stays a range, so it goes back into the stored text as the token.
  const view = useMemo(
    () => (ready ? deserialize(value, (id) => handleOf(id) ?? UNKNOWN) : { text: value, ranges: [] as MentionRange[] }),
    [ready, value, handleOf],
  )
  const known = useCallback((id: string) => handleOf(id) !== undefined, [handleOf])
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [blocked, setBlocked] = useState(false)
  const composing = useRef(false)
  const pendingCaret = useRef<number | null>(null)
  // The mention a native `insertText` is putting in: the input event it fires adds its range. `inputs` counts input events.
  const pendingMention = useRef<{ range: MentionRange; text: string } | null>(null)
  const inputs = useRef(0)

  const trigger = useMemo(() => (focused && ready ? mentionTrigger(view.text, caret, view.ranges) : null), [focused, ready, view, caret])
  const options = useMemo(
    () => (trigger ? matchPeople(candidates ?? (directory.users ?? []).filter((u) => !u.blocked), trigger.query, friendIds, i18n.language) : []),
    [trigger, candidates, directory.users, friendIds, i18n.language],
  )
  const mentions = useMemo(() => mentionIds(value).length, [value])
  const atLimit = mentions >= MAX_MENTIONS
  const open = trigger !== null && trigger.start !== dismissed && options.length > 0
  const activeIndex = Math.min(active, Math.max(0, options.length - 1))

  // The caret goes where an edit made here left it, once React has written the new text into the field.
  useLayoutEffect(() => {
    const at = pendingCaret.current
    pendingCaret.current = null
    const el = field.current
    if (at !== null && el && !composing.current) el.setSelectionRange(at, at)
  })

  const emit = useCallback((text: string, ranges: readonly MentionRange[]) => onChange(serialize(text, ranges)), [onChange])

  const readCaret = useCallback((el: HTMLTextAreaElement) => setCaret(el.selectionStart), [])

  /** The text changed (also each step of a composition): ranges move with the edit, one that was edited inside becomes plain text. */
  function onInput(event: ChangeEvent<HTMLTextAreaElement>) {
    const el = event.currentTarget
    const ranges = rebaseRanges(view.text, view.ranges, el.value, el.selectionEnd)
    const picked = pendingMention.current
    pendingMention.current = null
    inputs.current++
    if (picked && el.value.slice(picked.range.start, picked.range.end) === picked.text) ranges.push(picked.range)
    readCaret(el)
    setActive(0)
    setBlocked(false)
    // Escape keeps the picker closed for this @ only: more typing after it stays closed, a new @ opens it.
    const next = mentionTrigger(el.value, el.selectionStart, ranges)
    setDismissed((current) => (next !== null && next.start === current ? current : null))
    emit(el.value, ranges)
  }

  function pick(user: User | undefined) {
    if (!trigger || !user) return
    if (atLimit) {
      setBlocked(true)
      return
    }
    // The handle-like run after the caret goes too: `@om|ar` becomes `@omar `, not `@omar` and `ar`.
    const start = trigger.start
    const end = start + 1 + trigger.query.length + (RUN.exec(view.text.slice(start + 1 + trigger.query.length))?.[0].length ?? 0)
    const mention = `@${user.handle}`
    const tail = view.text.slice(end)
    const insert = mention + (/^\s/.test(tail) ? '' : ' ')
    const range = { start, end: start + mention.length, userId: user.id }
    pendingCaret.current = start + mention.length + 1
    setCaret(pendingCaret.current)
    setActive(0)
    setBlocked(false)
    const el = field.current
    const before = inputs.current
    if (el) {
      pendingMention.current = { range, text: mention }
      if (editNatively(el, start, end, insert) && inputs.current > before) return
      pendingMention.current = null
    }
    const text = `${view.text.slice(0, start)}${insert}${tail}`
    const delta = text.length - view.text.length
    emit(text, [
      ...view.ranges.filter((r) => r.end <= start),
      range,
      ...view.ranges.filter((r) => r.start >= end).map((r) => ({ ...r, start: r.start + delta, end: r.end + delta })),
    ])
  }

  /** Backspace at the end of a mention, or Delete at its start (or either inside it), removes all of it. Returns whether it did. */
  const removeWhole = useCallback(
    (direction: 'backward' | 'forward') => {
      const el = field.current
      if (!el || el.selectionStart !== el.selectionEnd) return false
      const at = el.selectionStart
      const hit = view.ranges.find((r) => (direction === 'backward' ? r.start < at && at <= r.end : r.start <= at && at < r.end))
      if (!hit) return false
      pendingCaret.current = hit.start
      setCaret(hit.start)
      const before = inputs.current
      if (editNatively(el, hit.start, hit.end, '') && inputs.current > before) return true
      const size = hit.end - hit.start
      const text = view.text.slice(0, hit.start) + view.text.slice(hit.end)
      const ranges = view.ranges.filter((r) => r !== hit).map((r) => (r.start >= hit.end ? { ...r, start: r.start - size, end: r.end - size } : r))
      emit(text, ranges)
      return true
    },
    [field, view, emit],
  )

  // Phone keyboards (Hebrew ones too) send Backspace without a usable key name; `beforeinput` names what they mean.
  useEffect(() => {
    const el = field.current
    if (!el) return
    const onBeforeInput = (event: InputEvent) => {
      if (event.isComposing || event.defaultPrevented) return
      const direction = event.inputType === 'deleteContentBackward' ? 'backward' : event.inputType === 'deleteContentForward' ? 'forward' : null
      if (direction && removeWhole(direction)) event.preventDefault()
    }
    el.addEventListener('beforeinput', onBeforeInput)
    return () => el.removeEventListener('beforeinput', onBeforeInput)
  }, [field, removeWhole])

  /** True when the key was for the picker or the mention, so the field's own handler must not see it. */
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (composing.current || composingKey(event)) return false
    const key = event.key
    if (open) {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault()
        setActive((activeIndex + (key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
        return true
      }
      if (key === 'Enter' || (key === 'Tab' && !event.shiftKey)) {
        event.preventDefault()
        pick(options[activeIndex])
        return true
      }
      if (key === 'Escape') {
        // Closes the picker only: a dialog or an edit form around the field stays open.
        event.preventDefault()
        event.stopPropagation()
        setDismissed(trigger!.start)
        return true
      }
    }
    if ((key === 'Backspace' || key === 'Delete') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (removeWhole(key === 'Backspace' ? 'backward' : 'forward')) {
        event.preventDefault()
        return true
      }
    }
    return false
  }

  const syncCaret = (event: SyntheticEvent<HTMLTextAreaElement>) => readCaret(event.currentTarget)

  return {
    ...view,
    ready,
    known,
    atLimit,
    open,
    options,
    activeIndex,
    /** An 11th mention was refused (a pick, or the picker is open at the limit). */
    limitHint: atLimit && (blocked || open),
    onInput,
    onKey,
    pick,
    setActive,
    handlers: {
      onSelect: syncCaret,
      onKeyUp: syncCaret,
      onClick: syncCaret,
      onFocus(event: SyntheticEvent<HTMLTextAreaElement>) {
        setFocused(true)
        readCaret(event.currentTarget)
      },
      onBlur() {
        setFocused(false)
        setBlocked(false)
      },
      onCompositionStart() {
        composing.current = true
      },
      onCompositionEnd(event: SyntheticEvent<HTMLTextAreaElement>) {
        composing.current = false
        readCaret(event.currentTarget)
      },
    },
  }
}
