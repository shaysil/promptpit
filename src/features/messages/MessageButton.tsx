import { MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useData, useFriendState, useUser } from '@/data'
import { isolate } from '@/lib/bidi'
import { useOpenChat } from './openChat'

/**
 * "Message" (RC-spec §1): a secondary button for a friend, on their profile, People card and likers row; nothing for anyone
 * else (chats are between friends). It opens the direct conversation when there is one, else the unsent thread, which makes
 * the conversation with its first message. `handle` and `name` are the person's; without them they are read from the id.
 */
export function MessageButton({ userId, handle, name }: { userId: string; handle?: string; name?: string }) {
  const { t } = useTranslation()
  const data = useData()
  const open = useOpenChat()
  const friend = useFriendState(userId)
  const person = useUser(handle && name ? undefined : userId)
  const shownHandle = handle ?? person.data?.handle
  const shownName = name ?? person.data?.displayName
  if (friend.data?.state !== 'friends') return null

  async function start() {
    // A failed lookup is not a failure here: the unsent thread looks again, and redirects when the conversation exists.
    const existing = await data.chat.directWith(userId).catch(() => null)
    if (existing) return open({ conversationId: existing.id })
    const handleToUse = shownHandle ?? (await data.users.get(userId).catch(() => undefined))?.handle
    if (handleToUse) open({ handle: handleToUse })
  }

  return (
    <Button
      variant="secondary"
      aria-label={shownName ? t('chat.start.messageTo', { name: isolate(shownName) }) : undefined}
      onClick={() => void start()}
    >
      <MessageCircleIcon aria-hidden className="rtl:-scale-x-100" />
      {t('chat.start.message')}
    </Button>
  )
}
