import { lazy, Suspense } from 'react'
import { useLocation } from 'react-router'
import { useThreeColumns } from '@/app/useBreakpoint'
import { useCurrentUser } from '@/data'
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
  const me = useCurrentUser()
  dockStore.bind(me?.id)
  if (!wide || onMessagesPages(pathname) || !me) return null
  return (
    <Suspense fallback={null}>
      <Dock />
    </Suspense>
  )
}
