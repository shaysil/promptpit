import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { Card } from '@/components/ui/card'
import { useCurrentUser, useFriends, usePostCounts } from '@/data'
import { useFirstContentShown } from '@/lib/first-content'
import { useUiDir } from '@/lib/useUiDir'

/** The inline-start column (NETWORK §5): who you are, and how much of it is on your profile. */
export function ProfileSummary() {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const me = useCurrentUser()
  // After the first feed page (src/lib/first-content.ts).
  const id = useFirstContentShown() ? me?.id : undefined
  const counts = usePostCounts(id).data
  const friends = useFriends(id ?? '').data
  if (!me) return null

  const profile = `/u/${encodeURIComponent(me.handle)}`
  // Prompts and projects are both on the profile's Posts tab: the posts list and the Projects card.
  const rows = [
    { label: t('feed.filter.prompts'), count: counts?.prompts, to: `${profile}?tab=posts#posts` },
    { label: t('feed.filter.projects'), count: counts?.projects, to: `${profile}?tab=posts#projects` },
    { label: t('feed.tab.friends'), count: friends?.length, to: `${profile}?tab=friends` },
  ]

  return (
    <aside aria-label={t('feed.side.profileLabel')}>
      <Card className="overflow-hidden p-0">
        <div aria-hidden className="h-14 bg-brand-soft" />
        <div className="-mt-9 flex flex-col items-start gap-0.5 px-4 pb-3.5">
          <span className="flex rounded-pill bg-bg p-[3px]">
            <Avatar name={me.displayName} handle={me.handle} {...avatarSources(me)} size={64} decorative />
          </span>
          <Link
            to={profile}
            dir={textDirection(me.displayName, uiDir)}
            className="relative mt-1.5 max-w-full text-heading break-words hit-area"
          >
            {me.displayName}
          </Link>
          <span dir="ltr" className="max-w-full truncate font-mono text-code text-muted">
            @{me.handle}
          </span>
          {me.bio ? (
            <p dir={textDirection(me.bio, uiDir)} className="mt-1.5 self-stretch text-meta break-words">
              {me.bio}
            </p>
          ) : null}
        </div>
        <ul className="border-t border-line px-4 pt-1 pb-2">
          {rows.map(({ label, count, to }) => (
            <li key={label}>
              <Link to={to} className="relative flex h-10 items-center justify-between gap-2 text-meta text-muted hit-area">
                <span>{label}</span>{' '}
                {count === undefined ? null : <span className="text-label text-brand-text">{count.toLocaleString(i18n.language)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </aside>
  )
}
