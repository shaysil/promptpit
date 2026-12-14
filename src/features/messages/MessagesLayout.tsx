import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { useThreeColumns } from '@/app/useBreakpoint'
import { ConversationList } from './ConversationList'
import { NewGroupLink } from './NewGroupLink'

/**
 * The shell of every `/messages/*` route (RC-spec §1). From 1120 px the conversation list is the left pane and the route's
 * screen (a thread, or "Pick a conversation") the right one; below that each route fills the page and the list is the
 * index route's screen (`MessagesPage`).
 */
export function MessagesLayout() {
  const { t } = useTranslation()
  const panes = useThreeColumns()
  const heading = useId()
  if (!panes) return <Outlet />
  return (
    <div data-slot="messages-panes" className="grid grid-cols-[minmax(320px,380px)_minmax(0,1fr)] items-start gap-4">
      <section data-slot="messages-list-pane" aria-labelledby={heading} className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id={heading} className="m-0 text-heading">
            {t('messages.list')}
          </h2>
          <NewGroupLink />
        </div>
        <ConversationList />
      </section>
      <div className="min-w-0">
        <Outlet />
      </div>
    </div>
  )
}
