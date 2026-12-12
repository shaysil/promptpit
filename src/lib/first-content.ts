// The first-content gate (SPEC §10.2). The first feed page is what the person came for, so work that is not on its way
// (code prefetches, the side columns' reads, "Live this week") waits until it has been shown. The app arms the gate at
// start (`armFirstContentGate`, src/bootstrap.tsx); until then it is open, so a component under test reads at once.
// The gate also opens by itself after `FALLBACK_MS`, so a screen with no feed (Settings, say) is not held back for good.
import { useSyncExternalStore } from 'react'

/** The longest the gate stays shut. */
export const FALLBACK_MS = 6000

let open = true
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

/** Shuts the gate until `markFirstContent()` or `FALLBACK_MS`. Called once, at app start. */
export function armFirstContentGate(): void {
  open = false
  clearTimeout(timer)
  timer = setTimeout(markFirstContent, FALLBACK_MS)
}

/** The first feed page (or its error) is on screen: the work that waited may start. */
export function markFirstContent(): void {
  if (open) return
  open = true
  clearTimeout(timer)
  for (const listener of [...listeners]) listener()
}

export const firstContentShown = (): boolean => open

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Runs `task` once the gate is open, now if it already is. Returns the cancel function. */
export function afterFirstContent(task: () => void): () => void {
  if (open) {
    task()
    return () => undefined
  }
  const stop = subscribe(() => {
    stop()
    task()
  })
  return stop
}

/** True once the first content has been shown (always true before the app arms the gate). */
export function useFirstContentShown(): boolean {
  return useSyncExternalStore(subscribe, firstContentShown, firstContentShown)
}
