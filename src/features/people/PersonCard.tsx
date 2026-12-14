import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { Card } from '@/components/ui/card'
import { useIsOnline } from '@/data'
import type { User } from '@/data/types'
import { MessageButton } from '@/features/messages/MessageButton'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

interface PersonCardProps {
  person: User
  /** Sits above the card's link: at the inline-end, or under the text where the card is narrow. */
  action?: ReactNode
  className?: string
}

/**
 * A person in a list or grid (NETWORK §7: like a cohort row, wider). The whole card opens the profile, through the name.
 * A friend's card also has Message (RC-spec §1), after the card's own action.
 */
export function PersonCard({ person, action, className }: PersonCardProps) {
  const uiDir = useUiDir()
  const online = useIsOnline(person.id)
  return (
    <Card className={cn('relative flex h-full min-w-0 items-start gap-3', className)}>
      <Avatar name={person.displayName} handle={person.handle} {...avatarSources(person)} size={44} decorative online={online} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_220px] flex-col items-start">
          <Link
            to={`/u/${encodeURIComponent(person.handle)}`}
            dir={textDirection(person.displayName, uiDir)}
            className="max-w-full text-label break-words after:absolute after:inset-0 after:rounded-card"
          >
            {person.displayName}
          </Link>
          <span dir="ltr" className="max-w-full truncate font-mono text-code text-muted">
            @{person.handle}
          </span>
          {person.bio ? (
            <p dir={textDirection(person.bio, uiDir)} className="m-0 self-stretch truncate text-meta">
              {person.bio}
            </p>
          ) : null}
        </div>
        {action ? (
          <div data-slot="person-action" className="relative z-10 flex max-w-full flex-wrap items-center gap-2">
            {action}
            <MessageButton userId={person.id} handle={person.handle} name={person.displayName} blocked={person.blocked} />
          </div>
        ) : null}
      </div>
    </Card>
  )
}
