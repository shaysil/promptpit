import { avatarSources } from '@shared/rules/avatar.ts'
import { Avatar, type AvatarSize } from '@/components/Avatar'
import { useCurrentUser } from '@/data'

/**
 * The signed-in person's avatar, decorative: its link carries the name. Offline the person is unknown and the circle
 * is blank.
 */
export function MyAvatar({ size, className }: { size: AvatarSize; className?: string }) {
  const me = useCurrentUser()
  return (
    <Avatar
      name={me?.displayName ?? ''}
      handle={me?.handle ?? 'me'}
      {...(me && avatarSources(me))}
      size={size}
      className={className}
      decorative
    />
  )
}
