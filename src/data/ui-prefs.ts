// Device-local UI preferences in localStorage key 'pp.ui' (SPEC §6.11, §6.13, §9).
// Lives in src/data/ because it touches storage. Every access is wrapped: storage can be
// blocked (private mode, quota) and the app must still run.

import type { Lang } from '@shared/domain/lang.ts'

export type { Lang }
export type ThemePref = 'system' | 'light' | 'dark'

export interface UiPrefs {
  language?: Lang
  theme: ThemePref
  visits: number
  iosSheetDismissed: boolean
  installBannerDismissed: boolean
}

const KEY = 'pp.ui'

const DEFAULTS: UiPrefs = {
  theme: 'system',
  visits: 0,
  iosSheetDismissed: false,
  installBannerDismissed: false,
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
