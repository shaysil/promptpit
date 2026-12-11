import type { PrefsRepo } from '@/data'

let counted: number | undefined

/**
 * Counts this app start once (SPEC §6.13) and returns how many starts this device has made, this one included. The
 * count lives in the device's UI prefs; calling again in the same start returns the same number.
 */
export function countVisit(prefs: Pick<PrefsRepo, 'getUi' | 'setUi'>): number {
  counted ??= prefs.setUi({ visits: prefs.getUi().visits + 1 }).visits
  return counted
}

/** For tests: forget that this start was counted. */
export function resetVisitCount(): void {
  counted = undefined
}
