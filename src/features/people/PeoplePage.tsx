import { useId, useState } from 'react'
import { SearchIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { PageHeader } from '@/components/PageHeader'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser, useUsers } from '@/data'
import { useIncomingRequests } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { BLEED } from '@/features/profile/styles'
import { isolate } from '@/lib/bidi'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { FriendButton } from './FriendButton'
import { PersonCard } from './PersonCard'
import { RequestsList } from './RequestsList'

const LIST = 'flex flex-col gap-3 max-sm:gap-2'

/** Name or GitHub username, whatever the case (SPEC §6.8). `needle` is already lower case. */
const matches = (person: User, needle: string) =>
  [person.displayName, person.githubUsername].some((text) => text?.toLocaleLowerCase().includes(needle))

function Loading() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('people.loading')} className={LIST}>
      {[0, 1, 2].map((n) => (
        <Skeleton key={n} className={cn('h-24 rounded-card', BLEED)} />
      ))}
    </div>
  )
}

/** The search and everyone it finds. Whoever is waiting for an answer is at the top already, unless searched for. */
function Directory({ others, waiting }: { others: User[]; waiting: Set<string> }) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const id = useId()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLocaleLowerCase()
  const listed = needle ? others.filter((p) => matches(p, needle)) : others.filter((p) => !waiting.has(p.id))
  let found = ''
  if (listed.length) found = t('people.count', { count: listed.length, formatted: listed.length.toLocaleString(i18n.language) })
  else if (needle) found = t('people.noMatch', { query: isolate(query.trim()) })
  const heading = (
    <h2 id={id} className="sr-only">
      {t('people.directory')}
    </h2>
  )

  // Everyone else is up in Requests: there is nothing here to search.
  if (!query && !listed.length) {
    return (
      <>
        {heading}
        <p className="m-0 text-meta text-muted max-sm:px-1.5">{t('people.allWaiting')}</p>
      </>
    )
  }

  return (
    <>
      {heading}
      <div className="relative">
        <SearchIcon aria-hidden className="pointer-events-none absolute inset-y-0 start-4 my-auto size-4 text-muted" />
        {/* Padded on both sides: what is typed may run the other way from the page. Empty, the hint follows the page. */}
        <Input
          type="search"
          dir={query ? 'auto' : uiDir}
          aria-label={t('people.search')}
          placeholder={t('people.searchPlaceholder')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="px-11"
        />
      </div>
      <p role="status" className="m-0 text-meta text-muted max-sm:px-1.5">
        {found}
      </p>
      {listed.length ? (
        <ul aria-labelledby={id} className={LIST}>
          {listed.map((person) => (
            <li key={person.id} className="min-w-0">
              <PersonCard
                person={person}
                className={BLEED}
                action={<FriendButton userId={person.id} name={person.displayName} quiet />}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

/** `/people` (SPEC §6.8, NETWORK §7): one centred column with the waiting requests, a search and the cohort. */
export function PeoplePage() {
  const { t } = useTranslation()
  const me = useCurrentUser()
  const users = useUsers()
  const incoming = useIncomingRequests()
  const requests = incoming.data ?? []

  let content
  if (users.status === 'offline' || incoming.status === 'offline') {
    content = (
      <OfflineState
        mascot="offline"
        onRetry={() => {
          users.refetch()
          incoming.refetch()
        }}
      />
    )
  } else if (users.status === 'error') content = <ErrorState mascot="error" onRetry={users.refetch} />
  else if (!users.data || incoming.status === 'loading') content = <Loading />
  else {
    // A blocked account (SPEC §6.12) is not offered here; it stays in the list the data layer returns, so names and mentions resolve.
    const others = users.data.filter((p) => p.id !== me?.id && !p.blocked)
    content = (
      <>
        {requests.length ? <RequestsList requests={requests} /> : null}
        {incoming.status === 'error' ? <ErrorState onRetry={incoming.refetch} /> : null}
        {others.length ? (
          <Directory others={others} waiting={new Set(requests.map((r) => r.from.id))} />
        ) : (
          <EmptyState mascot="wave" title={t('people.empty')} />
        )}
      </>
    )
  }

  return (
    <div data-slot="people" className="mx-auto flex w-full max-w-[760px] flex-col gap-4 max-sm:gap-2">
      <div className="max-sm:px-1.5">
        <PageHeader title={t('people.title')} placeholder={false} />
      </div>
      {content}
    </div>
  )
}
