import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'
import { useThreeColumns } from '@/app/useBreakpoint'
import { Card } from '@/components/ui/card'
import { ConversationList } from './ConversationList'
import { NewGroupLink } from './NewGroupLink'

/** The right pane of the two-pane layout while no conversation is open (RC-spec §1). */
function PickConversation() {
  const { t } = useTranslation()
  return (
    <Card data-slot="messages-pick" className="flex min-h-[320px] flex-col items-center justify-center gap-1 text-center">
      <title>{`${t('nav.messages')} | ${t('app.name')}`}</title>
      <h1 className="sr-only">{t('nav.messages')}</h1>
      <p className="m-0 text-heading">{t('messages.pick')}</p>
      <p className="m-0 max-w-[300px] text-body text-muted">{t('messages.pickHint')}</p>
    </Card>
  )
}

/**
 * `/messages` (RC-spec §1, §2). Below 1120 px it is the conversation list under the page's h1; from 1120 px the list sits
 * in the layout's left pane (`MessagesLayout`), so this is the right pane: "Pick a conversation".
 */
export function MessagesPage() {
  const { t } = useTranslation()
  const panes = useThreeColumns()
  if (panes) return <PickConversation />
  return (
    <div data-slot="messages" className="mx-auto flex w-full max-w-[760px] flex-col gap-4 max-sm:gap-2">
      <div className="flex items-center justify-between gap-3 max-sm:px-1.5">
        <PageHeader title={t('nav.messages')} placeholder={false} />
        <NewGroupLink />
      </div>
      <ConversationList />
    </div>
  )
}
