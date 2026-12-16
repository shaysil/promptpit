import { useTranslation } from 'react-i18next'
import { Link, useMatch } from 'react-router'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useOnlineFriends } from '@/data'
import { useConversations } from '@/data/chat-hooks'
import { BLEED } from '@/features/profile/styles'
import { cn } from '@/lib/utils'
import { ConversationRow } from './ConversationRow'

function Loading() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('messages.loading')} className="flex flex-col gap-3 max-sm:gap-2">
      {[0, 1, 2, 3].map((n) => (
        <Skeleton key={n} className={cn('h-[68px] rounded-card', BLEED)} />
      ))}
    </div>
  )
}

/**
 * The conversations, newest activity first, 20 at a time (RC-spec §2), with their states: skeletons, Pit waving when there
 * are none, offline and a failed read. The open conversation (`/messages/:id`) is the current row.
 */
export function ConversationList() {
  const { t } = useTranslation()
  const conversations = useConversations()
  const onlineFriends = useOnlineFriends()
  const open = useMatch('/messages/:conversationId/*')?.params.conversationId
  const { status, data: rows } = conversations

  if (status === 'offline') return <OfflineState mascot="offline" onRetry={conversations.refetch} />
  if (status === 'error') return <ErrorState mascot="error" onRetry={conversations.refetch} />
  if (!rows) return <Loading />
  if (rows.length === 0) {
    return (
      <EmptyState
        mascot="wave"
        title={t('messages.empty')}
        hint={t('messages.emptyHint')}
        action={
          <Link to="/people" className={buttonVariants({ variant: 'primary' })}>
            {t('messages.findFriends')}
          </Link>
        }
      />
    )
  }

  // The live list of online friends is fresher than the flag the row came with; until it is read, the flag stands.
  const onlineIds = onlineFriends.data
  return (
    <div className="flex flex-col gap-3">
      <Card as="div" className={cn('overflow-hidden p-0', BLEED)}>
        <ul aria-label={t('messages.list')} className="m-0 flex list-none flex-col divide-y divide-line p-0">
          {rows.map((row) => (
            <ConversationRow
              key={row.id}
              row={row}
              online={row.kind === 'direct' && (onlineIds && row.other ? onlineIds.includes(row.other.id) : row.online === true)}
              current={row.id === open}
            />
          ))}
        </ul>
      </Card>
      {conversations.loadMoreError ? (
        <p role="alert" className="m-0 self-center text-meta text-danger">
          {t('common.actionFailed')}
        </p>
      ) : null}
      {conversations.hasMore ? (
        <Button
          variant="secondary"
          className="self-center"
          aria-disabled={conversations.loadingMore || undefined}
          onClick={conversations.loadMore}
        >
          {conversations.loadingMore ? t('messages.loadingMore') : t('messages.loadMore')}
        </Button>
      ) : null}
    </div>
  )
}
