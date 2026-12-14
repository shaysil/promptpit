// Device-local UI preferences in localStorage key 'pp.ui' (SPEC §6.11, §6.13, §9).
// Lives in src/data/ because it touches storage. Every access is wrapped: storage can be
// blocked (private mode, quota) and the app must still run.

import type { Lang } from '@shared/domain/lang.ts'

export type { Lang }
export type ThemePref = 'system' | 'light' | 'dark'

/**
 * The floating chat dock (RC-spec §3): the conversations in it, oldest opened first, and which of them are minimized (shown
 * as heads) for one account (`user`). An entry is a conversation id, or `to:<handle>` for a friend's unsent thread. `minimized` is a subset of `open`.
 */
export interface DockPrefs {
  /** The account whose chats these are: another account (or none) sees an empty dock. */
  user?: string
  open: string[]
  minimized: string[]
}

export interface UiPrefs {
  language?: Lang
  theme: ThemePref
  visits: number
  iosSheetDismissed: boolean
  installBannerDismissed: boolean
  /** Missing until a chat is first opened in the dock. */
  dock?: DockPrefs
}

/** The most chats the dock keeps (windows and heads together). */
export const DOCK_MAX_OPEN = 8

const KEY = 'pp.ui'

const DEFAULTS: UiPrefs = {
  theme: 'system',
  visits: 0,
  iosSheetDismissed: false,
  installBannerDismissed: false,
}

function sanitizeDock(raw: unknown): DockPrefs | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.open)) return undefined
  const ids = (list: unknown): string[] =>
    Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128) : []
  const open = [...new Set(ids(r.open))].slice(-DOCK_MAX_OPEN)
  const minimized = [...new Set(ids(r.minimized))].filter((id) => open.includes(id))
  const user = typeof r.user === 'string' && r.user.length > 0 && r.user.length <= 128 ? r.user : undefined
  return { ...(user ? { user } : {}), open, minimized }
}

function sanitize(raw: unknown): UiPrefs {
  const prefs: UiPrefs = { ...DEFAULTS }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return prefs
  const r = raw as Record<string, unknown>
  if (r.language === 'en' || r.language === 'he') prefs.language = r.language
  if (r.theme === 'system' || r.theme === 'light' || r.theme === 'dark') prefs.theme = r.theme
  if (typeof r.visits === 'number' && Number.isInteger(r.visits) && r.visits >= 0) prefs.visits = r.visits
  if (typeof r.iosSheetDismissed === 'boolean') prefs.iosSheetDismissed = r.iosSheetDismissed
  if (typeof r.installBannerDismissed === 'boolean') prefs.installBannerDismissed = r.installBannerDismissed
  const dock = sanitizeDock(r.dock)
  if (dock) prefs.dock = dock
  return prefs
}

export function readUiPrefs(): UiPrefs {
  try {
    const text = localStorage.getItem(KEY)
    if (text === null) return { ...DEFAULTS }
    return sanitize(JSON.parse(text))
  } catch {
    return { ...DEFAULTS }
  }
}

export function writeUiPrefs(patch: Partial<UiPrefs>): UiPrefs {
  const next = sanitize({ ...readUiPrefs(), ...patch })
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage unavailable: the in-memory result is still returned.
  }
  return next
}

/**
 * Calls `onChange` when another tab changes the stored prefs (a `storage` event for this key, or
 * for `key === null`, which means storage was cleared). Returns the unsubscribe function.
 */
export function subscribeUiPrefs(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) onChange()
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}
