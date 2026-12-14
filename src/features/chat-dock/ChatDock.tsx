import { lazy, Suspense, useRef } from 'react'
import { useLocation } from 'react-router'
import { useThreeColumns } from '@/app/useBreakpoint'
import { useCurrentUser, useOnline } from '@/data'
import { useKept } from '@/features/messages/useKept'
import { dockStore, onMessagesPages } from './dock-state'

// The windows carry the whole thread (messages, composer): fetched only where the dock shows (from 1120 px, off the chat pages).
const Dock = lazy(() => import('./Dock').then((m) => ({ default: m.Dock })))

/**
 * The floating chat dock (RC-spec §3): from 1120 px, along the bottom at the inline-end, on every page but the chat pages.
 * Up to three chat windows side by side; older chats are heads. It is not modal and adds no history entries; the windows
 * come and go with the stored state (`dock-state.ts`, kept per account), never with an incoming message. The Messages
 * item of the top bar opens the list of chats (`MessagesPopover`).
 */
export function ChatDock() {
  const wide = useThreeColumns()
  const { pathname } = useLocation()
  // Offline the session hook gives no person: the dock stays as it was (its windows can still queue a message, RC-spec §8).
  const me = useKept(useCurrentUser(), !useOnline())
  dockStore.bind(me?.id)
  const shows = wide && !onMessagesPages(pathname) && !!me
  // Focus requests made while the dock was hidden (a chat page, a narrow screen) are stale once it shows again. This is
  // decided here, not when the lazy `Dock` mounts: a window asked for while that chunk is still loading must keep its focus.
  const wasShown = useRef(false)
  if (shows !== wasShown.current) {
    wasShown.current = shows
    if (shows) dockStore.settle()
  }
  if (!shows) return null
  return (
    <Suspense fallback={null}>
      <Dock />
    </Suspense>
  )
}
