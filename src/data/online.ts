// Online state (SPEC §6.13), from TanStack Query's onlineManager so queries and the UI agree.
import { onlineManager } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

// onlineManager assumes "online" until an event says otherwise; a page opened offline gets no event.
if (typeof navigator !== 'undefined' && navigator.onLine === false) onlineManager.setOnline(false)

export function useOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline(),
  )
}
