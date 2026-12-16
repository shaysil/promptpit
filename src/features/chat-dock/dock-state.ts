// The floating chat dock's state (RC-spec §3, PLAN RC.19): which chats are open and which are minimized to heads. The
// rules are pure functions on `DockState`; `dockStore` keeps the state in memory and in the device preferences (`pp.ui`,
// `dock`, with the account it belongs to), so it survives a reload and follows the other tabs, and tells the dock (and the
// Message buttons) when it changes. Another account, or nobody, sees an empty dock.
// An entry is a conversation id, or `to:<handle>` for a friend's unsent thread (it becomes the conversation id after the first send).
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { DOCK_MAX_OPEN, readUiPrefs, subscribeUiPrefs, writeUiPrefs, type DockPrefs } from '@/data/ui-prefs'

export type DockState = Pick<DockPrefs, 'open' | 'minimized'>

/** Windows that fit side by side; a fourth collapses the oldest into a head. */
export const MAX_WINDOWS = 3

const EMPTY: DockState = { open: [], minimized: [] }

/** The pages that already show the chats: the dock is hidden there (RC-spec §3). */
export const onMessagesPages = (pathname: string) => pathname === '/messages' || pathname.startsWith('/messages/')

/** The unsent thread with a friend, as a dock entry. */
export const unsentId = (handle: string) => `to:${handle}`
export const unsentHandle = (id: string): string | undefined => (id.startsWith('to:') ? id.slice(3) : undefined)

/** The open windows, oldest first. */
export const windowsOf = (state: DockState): string[] => state.open.filter((id) => !state.minimized.includes(id))
/** The heads (minimized chats), oldest first. */
export const headsOf = (state: DockState): string[] => state.open.filter((id) => state.minimized.includes(id))

/** Brings the open windows down to three (the oldest other than `keep` collapses) and the chats to eight (a head goes first). */
function fit(state: DockState, keep: string): DockState {
  let { open, minimized } = state
  const windows = () => open.filter((id) => !minimized.includes(id))
  while (windows().length > MAX_WINDOWS) {
    const oldest = windows().find((id) => id !== keep)!
    minimized = [...minimized, oldest]
  }
  while (open.length > DOCK_MAX_OPEN) {
    const drop = open.find((id) => minimized.includes(id) && id !== keep) ?? open.find((id) => id !== keep)!
    open = open.filter((id) => id !== drop)
    minimized = minimized.filter((id) => id !== drop)
  }
  return { open, minimized }
}

/** Opens a chat as the newest window (a head is restored; a window that is open moves to the newest place). */
export function openChat(state: DockState, id: string): DockState {
  return fit({ open: [...state.open.filter((x) => x !== id), id], minimized: state.minimized.filter((x) => x !== id) }, id)
}

export function minimizeChat(state: DockState, id: string): DockState {
  if (!state.open.includes(id) || state.minimized.includes(id)) return state
  return { open: state.open, minimized: [...state.minimized, id] }
}

export function closeChat(state: DockState, id: string): DockState {
  if (!state.open.includes(id)) return state
  return { open: state.open.filter((x) => x !== id), minimized: state.minimized.filter((x) => x !== id) }
}

/** Swaps one entry for another where it stands (an unsent thread that got its conversation). */
export function replaceChat(state: DockState, from: string, to: string): DockState {
  if (!state.open.includes(from)) return state
  if (state.open.includes(to)) return closeChat(state, from)
  return {
    open: state.open.map((x) => (x === from ? to : x)),
    minimized: state.minimized.map((x) => (x === from ? to : x)),
  }
}

/** Where the focus should go (not stored): into a window or onto its frame, or onto a head. */
export interface FocusRequest {
  id: string
  target: 'window' | 'frame' | 'head'
  n: number
}

export interface DockSnapshot {
  dock: DockState
  focus: FocusRequest | null
}

const same = (a: DockState, b: DockState) => a.open.join('\n') === b.open.join('\n') && a.minimized.join('\n') === b.minimized.join('\n')

/** The stored dock, read once and then kept here (storage events refresh it); it keeps working when storage refuses writes. */
let memory: DockPrefs | undefined
/** The signed-in account: only its own dock is shown or changed. */
let bound: string | undefined
let cache: DockSnapshot = { dock: EMPTY, focus: null }
let counter = 0
/** The newest focus request that was acted on or dropped. */
let handled = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

function shown(): DockState {
  memory ??= readUiPrefs().dock ?? EMPTY
  return bound !== undefined && memory.user === bound ? memory : EMPTY
}

/** The dock as one object that stays the same while nothing changed (what `useSyncExternalStore` needs). */
function get(): DockSnapshot {
  const now = shown()
  if (!same(now, cache.dock)) cache = { ...cache, dock: { open: now.open, minimized: now.minimized } }
  return cache
}

function update(change: (state: DockState) => DockState, focus?: Pick<FocusRequest, 'id' | 'target'>) {
  const before = get()
  if (bound === undefined) return
  const next = change(before.dock)
  if (next !== before.dock) {
    memory = { user: bound, open: next.open, minimized: next.minimized }
    writeUiPrefs({ dock: memory })
  }
  cache = { dock: get().dock, focus: focus ? { ...focus, n: ++counter } : before.focus }
  emit()
}

let stopStorage: (() => void) | undefined

/** The window that has the focus, if any (a window's frame carries its id). */
const focusedWindow = (): string | undefined =>
  document.activeElement?.closest<HTMLElement>('[data-slot="dock-window"]')?.getAttribute('data-chat') ?? undefined

export const dockStore = {
  get,
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    stopStorage ??= subscribeUiPrefs(() => {
      memory = undefined
      emit()
    })
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        stopStorage?.()
        stopStorage = undefined
      }
    }
  },
  /** Names the signed-in account (none: signed out). Called by the dock and the Open chat hook; changes nothing stored. */
  bind(user: string | undefined) {
    // A new account (or a sign-out) drops the copy kept in this tab: sign-out clears storage, and the copy must not
    // bring the old windows back when the same person signs in again without a reload.
    if (user !== bound) memory = undefined
    bound = user
  },
  /** Reads the stored dock again (tests; another tab's change comes through the storage event). */
  reload() {
    memory = undefined
    cache = { dock: EMPTY, focus: cache.focus }
  },
  /** The dock is showing: focus requests made while it was hidden are stale and are dropped. */
  settle() {
    handled = counter
  },
  /** Opens a chat as the newest window and asks for the focus to move into it. */
  open: (id: string) => update((state) => openChat(state, id), { id, target: 'window' }),
  /** Minimizes a window; `focusHead` asks for the focus to land on its head (Escape). */
  minimize: (id: string, opts: { focusHead?: boolean } = {}) =>
    update((state) => minimizeChat(state, id), opts.focusHead ? { id, target: 'head' } : undefined),
  /**
   * Closes a chat. `focusNext` (the Close button) hands the focus on: to the newest window left, else the newest head,
   * else the Messages item of the navigation, so it is never dropped to the page.
   */
  close(id: string, opts: { focusNext?: boolean } = {}) {
    const next = closeChat(get().dock, id)
    const windows = windowsOf(next)
    const heads = headsOf(next)
    const target = windows.at(-1) ?? heads.at(-1)
    update(() => next, opts.focusNext && target ? { id: target, target: windows.length > 0 ? 'frame' : 'head' } : undefined)
    if (opts.focusNext && !target) setTimeout(() => (document.querySelector<HTMLElement>('[data-slot="chat-bubble"]') ?? document.querySelector<HTMLElement>('[data-slot="nav-messages"]'))?.focus(), 0)
  },
  /**
   * Swaps an unsent thread for its conversation. The new window takes over the draft (`draftFrom`) and the cursor
   * (`takeHandoff`), as the thread page does after a first send; and the focus, when the old window had it.
   */
  replace(from: string, to: string, handoff?: { draftFrom: string }) {
    if (handoff) handoffs.set(to, handoff.draftFrom)
    update((state) => replaceChat(state, from, to), focusedWindow() === from ? { id: to, target: 'window' } : undefined)
  },
}

const handoffs = new Map<string, string>()
/** The draft key a window takes over from the unsent thread it replaced (once). */
export function takeHandoff(id: string): string | undefined {
  const found = handoffs.get(id)
  handoffs.delete(id)
  return found
}

/** A focus request for this window or head that nothing has acted on yet (read when a window mounts). */
export function hasPendingFocus(id: string, target: FocusRequest['target']): boolean {
  const { focus } = dockStore.get()
  return focus !== null && focus.id === id && focus.target === target && focus.n > handled
}

/** Runs `apply` once for each focus request that names this window or head (a request is not replayed on a later mount). */
export function useFocusRequest(id: string, target: FocusRequest['target'], apply: () => void): void {
  const { focus } = useDock()
  const latest = useRef(apply)
  useEffect(() => {
    latest.current = apply
  })
  useEffect(() => {
    if (!focus || focus.id !== id || focus.target !== target || focus.n <= handled) return
    handled = focus.n
    latest.current()
  }, [focus, id, target])
}

export function useDock(): DockSnapshot {
  return useSyncExternalStore(dockStore.subscribe, dockStore.get, dockStore.get)
}
