import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams, useSearchParams } from 'react-router'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser, useOnline } from '@/data'
import { useUserByHandle } from '@/data/screen-hooks'
import { cn } from '@/lib/utils'
import { ProfileFriends } from './ProfileFriends'
import { ProfileHeader } from './ProfileHeader'
import { ProfilePosts } from './ProfilePosts'
import { BLEED } from './styles'

function HeaderSkeleton() {
  const { t } = useTranslation()
  return (
    <div
      role="status"
      aria-label={t('profile.loading')}
      className={cn('overflow-hidden rounded-card border border-line bg-bg', BLEED, 'max-sm:-mt-3 max-sm:border-t-0')}
    >
      <Skeleton className="h-28 rounded-none" />
      <div className="-mt-[60px] flex flex-col items-start gap-3 px-4 pb-4 sm:px-6">
        <span className="flex rounded-pill bg-bg p-1">
          <Skeleton className="size-28 rounded-pill" />
        </span>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-full" />
      </div>
    </div>
  )
}

/**
 * `/u/:handle` (SPEC §6.9, NETWORK §6): one centred column of at most 760 px, the header card with its tabs
 * (`?tab=posts|friends`) and the tab's content. `/u/me` is your own profile.
 */
function ProfileView({ handle }: { handle: string }) {
  const { t } = useTranslation()
  const online = useOnline()
  const me = useCurrentUser()
  const [search] = useSearchParams()
  const tab = search.get('tab') === 'friends' ? 'friends' : 'posts'
  const mine = handle === 'me' || handle === me?.handle
  const found = useUserByHandle(mine ? undefined : handle)
  const person = mine ? me : (found.data ?? undefined)

  let content: ReactNode
  if (!online || (!mine && found.status === 'offline')) {
    content = <OfflineState mascot="offline" onRetry={mine ? undefined : found.refetch} />
  }
  else if (person) {
    const own = person.id === me?.id
    content = (
      <>
        <ProfileHeader person={person} own={own} tab={tab} />
        {tab === 'friends' ? <ProfileFriends userId={person.id} own={own} /> : <ProfilePosts userId={person.id} />}
      </>
    )
  } else if (!mine && found.data === null) {
    content = (
      <EmptyState
        mascot="lost"
        title={t('profile.notFound')}
        action={
          <>
            <Link to="/" className={buttonVariants()}>
              {t('notFound.backToFeed')}
            </Link>
            <Link to="/people" className="inline-flex h-11 min-w-11 items-center text-label text-brand-text">
              {t('profile.findPeople')}
            </Link>
          </>
        }
      />
    )
  } else if (!mine && found.status === 'error') content = <ErrorState mascot="error" onRetry={found.refetch} />
  else content = <HeaderSkeleton />

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 max-sm:gap-2">
      <title>{`${person?.displayName ?? t('profile.title')} | ${t('app.name')}`}</title>
      <h1 className="sr-only">{t('profile.title')}</h1>
      {content}
    </div>
  )
}

/** Keyed by handle, so nothing carries over to another person. */
export function ProfilePage() {
  const { handle = '' } = useParams()
  return <ProfileView key={handle} handle={handle} />
}
