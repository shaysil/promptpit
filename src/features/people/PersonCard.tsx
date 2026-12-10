import { Link } from 'react-router'
import { avatarSrc } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { Card } from '@/components/ui/card'
import type { User } from '@/data/types'
import { useUiDir } from '@/lib/useUiDir'

/** A person in a grid (NETWORK §7: like a cohort row, wider). The whole card opens the profile, through the name. */
export function PersonCard({ person }: { person: User }) {
  const uiDir = useUiDir()
  return (
    <Card className="relative flex h-full min-w-0 items-start gap-3">
      <Avatar name={person.displayName} handle={person.handle} src={avatarSrc(person)} size={44} decorative />
      <div className="flex min-w-0 flex-1 flex-col items-start">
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
    </Card>
  )
}
