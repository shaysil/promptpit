import { avatarSources } from '@shared/rules/avatar.ts'
import type { ConversationRowWire } from '@shared/chat-api.ts'
import { Avatar } from '@/components/Avatar'
import { PresenceDot } from '@/components/PresenceDot'
import type { User } from '@/data/types'
import { cn } from '@/lib/utils'

const face = (person: User, size: 28 | 44, className?: string) => (
  <Avatar name={person.displayName} handle={person.handle || undefined} {...avatarSources(person)} size={size} className={className} decorative />
)

/**
 * The face of a conversation row (RC-spec §2): the other person for a direct one, with a presence dot at the corner while
 * they are online; for a group the first two members overlapped in the same 44 px box. `name` is the fallback initials
 * when no member is known. `ring` is the colour class of the rings that cut the faces out of the row behind them.
 */
export function ConversationAvatar({
  row,
  name,
  online,
  ring = 'ring-bg',
  className,
}: {
  row: Pick<ConversationRowWire, 'kind' | 'avatars'>
  name: string
  online: boolean
  ring?: string
  className?: string
}) {
  const [first, second] = row.avatars
  if (row.kind === 'group' && first && second) {
    return (
      <span data-slot="conversation-avatar" className={cn('relative size-11 shrink-0', className)}>
        {face(second, 28, 'absolute end-0 bottom-0')}
        {face(first, 28, cn('absolute start-0 top-0 ring-2', ring))}
      </span>
    )
  }
  return (
    <span data-slot="conversation-avatar" className={cn('relative size-11 shrink-0', className)}>
      {first ? face(first, 44) : <Avatar name={name} size={44} decorative />}
      {row.kind === 'direct' && online ? <PresenceDot ring={ring} className="absolute end-0 bottom-0" /> : null}
    </span>
  )
}
