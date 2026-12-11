import { useCallback, useSyncExternalStore } from 'react'
import { isStandalone } from './platform'

/** The non-standard Chromium event `beforeinstallprompt` (SPEC §6.13). */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable'

// The browser fires `beforeinstallprompt` once, early, and may do so before any component mounts (the sign-in pages),
// so the event is kept at module level from the moment this module loads.
let deferred: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred = event as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    emit()
  })
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const snapshot = () => deferred !== null

/** The install prompt of Chromium browsers (Android and desktop). `canPrompt` is false when installed or unsupported. */
export function useInstallPrompt(): { canPrompt: boolean; prompt(): Promise<InstallOutcome> } {
  const has = useSyncExternalStore(subscribe, snapshot, () => false)
  const prompt = useCallback(async (): Promise<InstallOutcome> => {
    const event = deferred
    if (!event) return 'unavailable'
    // The event works once; after the choice the browser fires a new one if the person can still install.
    deferred = null
    emit()
    try {
      await event.prompt()
      return (await event.userChoice).outcome
    } catch {
      return 'unavailable'
    }
  }, [])
  return { canPrompt: has && !isStandalone(), prompt }
}
