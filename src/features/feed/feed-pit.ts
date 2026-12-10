import { useSyncExternalStore } from 'react'

/**
 * Whether the feed column is showing a Pit of its own (an empty or problem state, MASCOT.md §3), or has not finished loading (an empty state may still arrive, and the card must not jump). The new-member card
 * (MASCOT.md §4) is Pit too, and Pit is never twice on a screen, so it steps aside while this is true. The feed column
 * and the card can be in different slots of the layout (the card sits in the side column from 1120 px), so this is a
 * small store rather than props or context. Nothing here is persisted.
 */
let active = 0
const listeners = new Set<() => void>()

/** Says "a Pit is on screen" until the returned function is called. */
export function markFeedPit(): () => void {
  active += 1
  listeners.forEach((listener) => listener())
  let done = false
  return () => {
    if (done) return
    done = true
    active -= 1
    listeners.forEach((listener) => listener())
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useFeedHasPit(): boolean {
  return useSyncExternalStore(subscribe, () => active > 0)
}
