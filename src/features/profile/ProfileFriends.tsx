import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { Skeleton } from '@/components/ui/skeleton'
import { useFriends } from '@/data'
import { FriendButton } from '@/features/people/FriendButton'
import { PersonCard } from '@/features/people/PersonCard'

const GRID = 'grid grid-cols-1 gap-3 sm:grid-cols-2'

/** The Friends tab (NETWORK §6): a grid of the person's friends. */
export function ProfileFriends({ userId, own }: { userId: string; own: boolean }) {
  const { t } = useTranslation()
  const { data: friends, status, refetch } = useFriends(userId)

  if (status === 'offline') return <OfflineState mascot="offline" inCard onRetry={refetch} />
  if (status === 'error') return <ErrorState mascot="error" inCard onRetry={refetch} />
  if (!friends) {
    return (
      <div role="status" aria-label={t('profile.loading')} className={GRID}>
        <Skeleton className="h-20 rounded-card" />
        <Skeleton className="h-20 rounded-card" />
      </div>
    )
  }
  if (!friends.length) {
    return (
      <EmptyState
        mascot="wave"
        inCard
        title={t('profile.noFriends')}
        action={
          own ? (
            <Link to="/people" className="inline-flex h-11 min-w-11 items-center text-label text-brand-text">
              {t('profile.findPeople')}
            </Link>
          ) : null
        }
      />
    )
  }
  return (
    <ul aria-label={t('profile.tab.friends')} className={GRID}>
      {friends.map((person) => (
        <li key={person.id} className="min-w-0">
          <PersonCard person={person} action={<FriendButton userId={person.id} name={person.displayName} quiet blocked={person.blocked} />} />
        </li>
      ))}
    </ul>
  )
}
