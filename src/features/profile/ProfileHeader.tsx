import { useId } from 'react'
import { GlobeIcon, PencilIcon, SettingsIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { GITHUB_LOGIN } from '@shared/domain/limits.ts'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useFriends, useIsOnline, usePostCounts } from '@/data'
import type { User } from '@/data/types'
import { MessageButton } from '@/features/messages/MessageButton'
import { FriendButton } from '@/features/people/FriendButton'
import { isHttpUrl } from '@/lib/urls'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { BLEED } from './styles'

export type ProfileTab = 'posts' | 'friends'
const TABS: readonly ProfileTab[] = ['posts', 'friends']

const OUT = 'inline-flex min-h-11 max-w-full items-center gap-1.5 text-meta text-brand-text'

/** GitHub and website (SPEC §6.9), in a new tab; only a real login and an http address become links. */
function OutLinks({ person }: { person: User }) {
  const { t } = useTranslation()
  const login = person.githubUsername && GITHUB_LOGIN.test(person.githubUsername) ? person.githubUsername : undefined
  const site = person.website && isHttpUrl(person.website) ? person.website : undefined
  if (!login && !site) return null
  const shownSite = site?.replace(/^https?:\/\//i, '').replace(/\/$/, '')
  return (
    <ul className="flex max-w-full flex-wrap gap-x-5">
      {login ? (
        <li className="min-w-0">
          <a
            href={`https://github.com/${login}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('profile.github', { name: login })}
            className={OUT}
          >
            <GitHubLogo />
            <span dir="ltr" className="truncate">
              {login}
            </span>
          </a>
        </li>
      ) : null}
      {site ? (
        <li className="min-w-0">
          <a
            href={site}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('profile.website', { url: shownSite })}
            className={OUT}
          >
            <GlobeIcon aria-hidden className="size-4 shrink-0" />
            <span dir="ltr" className="truncate">
              {shownSite}
            </span>
          </a>
        </li>
      ) : null}
    </ul>
  )
}

/** Prompts, projects and friends, each a link to that part of the profile. A count of 0 is hidden. */
function Counts({ userId }: { userId: string }) {
  const { t, i18n } = useTranslation()
  const posts = usePostCounts(userId).data
  const friends = useFriends(userId).data
  const items = (
    [
      { key: 'prompts', count: posts?.prompts ?? 0, to: '?tab=posts#posts' },
      { key: 'projects', count: posts?.projects ?? 0, to: '?tab=posts#projects' },
      { key: 'friends', count: friends?.length ?? 0, to: '?tab=friends' },
    ] as const
  ).filter((item) => item.count > 0)
  if (!items.length) return null
  return (
    <ul className="flex flex-wrap gap-x-5">
      {items.map(({ key, count, to }) => (
        <li key={key}>
          <Link to={to} className="inline-flex min-h-11 min-w-11 items-center gap-1.5 text-meta text-muted">
            <span className="text-label text-ink">{count.toLocaleString(i18n.language)}</span>{' '}
            <span>{t(`profile.count.${key}`, { count })}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Edit profile, and the one way to Settings (SPEC §6.1). */
function OwnActions() {
  const { t } = useTranslation()
  const secondary = cn(buttonVariants({ variant: 'secondary' }))
  return (
    <div className="flex flex-wrap gap-2">
      <Link to="/settings#profile" className={secondary}>
        <PencilIcon aria-hidden />
        {t('profile.edit')}
      </Link>
      <Link to="/settings" className={secondary}>
        <SettingsIcon aria-hidden />
        {t('settings.title')}
      </Link>
    </div>
  )
}

/**
 * The profile's header card (NETWORK §6): a brand-soft band, the avatar over it, name, handle, bio, links and counts,
 * the friend action (or Edit profile) at the inline-end, and the two tabs at the bottom.
 */
export function ProfileHeader({ person, own, tab }: { person: User; own: boolean; tab: ProfileTab }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const nameId = useId()
  const online = useIsOnline(person.id)
  return (
    <Card
      as="section"
      aria-labelledby={nameId}
      data-slot="profile-header"
      className={cn('min-w-0 overflow-hidden p-0', BLEED, 'max-sm:-mt-3 max-sm:border-t-0')}
    >
      <div aria-hidden data-slot="profile-band" className="h-28 bg-brand-soft" />
      <div className="-mt-[60px] flex flex-col items-start px-4 pb-2 sm:px-6">
        <span className="relative flex rounded-pill bg-bg p-1">
          <Avatar name={person.displayName} handle={person.handle} {...avatarSources(person)} size={112} decorative online={online} />
        </span>
        <div className="mt-2 flex w-full flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-[1_1_320px] flex-col items-start gap-1">
            <div className="flex max-w-full flex-wrap items-center gap-x-2">
              <h2 id={nameId} dir={textDirection(person.displayName, uiDir)} className="m-0 min-w-0 text-title break-words">
                {person.displayName}
              </h2>
              {person.role === 'admin' ? <Badge variant="outline">{t('profile.admin')}</Badge> : null}
            </div>
            <span dir="ltr" className="max-w-full truncate font-mono text-code text-muted">
              @{person.handle}
            </span>
            {person.bio ? (
              <p
                dir={textDirection(person.bio, uiDir)}
                className="m-0 mt-1.5 max-w-[56ch] self-stretch text-body break-words whitespace-pre-wrap"
              >
                {person.bio}
              </p>
            ) : null}
            <OutLinks person={person} />
            <Counts userId={person.id} />
          </div>
          {own ? (
            <OwnActions />
          ) : (
            <div data-slot="profile-actions" className="flex flex-wrap items-center gap-2">
              <FriendButton userId={person.id} name={person.displayName} blocked={person.blocked} />
              <MessageButton userId={person.id} handle={person.handle} name={person.displayName} blocked={person.blocked} />
            </div>
          )}
        </div>
      </div>
      <nav aria-label={t('profile.tabsLabel')} className="flex gap-7 border-t border-line px-4 sm:px-6">
        {TABS.map((value) => (
          <Link
            key={value}
            to={`?tab=${value}`}
            preventScrollReset
            aria-current={value === tab ? 'page' : undefined}
            className={cn(
              'relative flex h-12 min-w-11 items-center justify-center text-label font-medium text-muted -outline-offset-2',
              value === tab &&
                "font-semibold text-brand-text before:absolute before:inset-x-0 before:bottom-0 before:h-0.5 before:bg-brand-mark before:content-['']",
            )}
          >
            {t(`profile.tab.${value}`)}
          </Link>
        ))}
      </nav>
    </Card>
  )
}
