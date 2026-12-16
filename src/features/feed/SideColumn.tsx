import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { ChevronRightIcon, PlayIcon, UserPlusIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from '@/lib/toast'
import { avatarSources, tintFor } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import type { LiveTileEntry } from '@shared/rules/feed.ts'
import { MAIN_ID } from '@/app/layouts/SkipLink'
import { Avatar } from '@/components/Avatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { DataError, useCurrentUser, useData, useLiveThisWeek } from '@/data'
import { useSuggestions } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { useAuthor } from '@/features/post-card/useAuthor'
import { isolate } from '@/lib/bidi'
import { useFirstContentShown } from '@/lib/first-content'
import { openExternal } from '@/lib/openExternal'
import { TINT_BG } from '@/lib/tints'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { NewMemberCard, useShowNewMemberCard } from './NewMemberCard'
import { homeHref } from './params'

const LIVE_ROWS = 3
const SUGGESTED = 3

/** "Maya Rosen" -> "Maya". */
const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? ''

interface SideCardProps {
  title: string
  headingRef?: Ref<HTMLHeadingElement>
  /** The text link at the foot. */
  more: { to: string; label: string }
  children: ReactNode
}

function SideCard({ title, headingRef, more, children }: SideCardProps) {
  const id = useId()
  return (
    <Card as="section" aria-labelledby={id} className="flex flex-col gap-2 py-3.5">
      <h2 id={id} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-name">
        {title}
      </h2>
      {children}
      <Link to={more.to} className="-mb-2.5 inline-flex h-11 min-w-11 items-center gap-0.5 self-start text-label text-brand-text">
        {more.label}
        <ChevronRightIcon aria-hidden className="size-4 rtl:-scale-x-100" />
      </Link>
    </Card>
  )
}

/** The live-app viewer is not built yet (M6), so a row opens the app in a new tab, as the post card does. */
function LiveItem({ post, repo }: LiveTileEntry) {
  const { t } = useTranslation()
  const author = useAuthor(post.authorId)
  return (
    <button
      type="button"
      onClick={() => openExternal(repo.liveUrl!)}
      className="flex min-h-14 w-full items-center gap-3 rounded-panel text-start hover:bg-surface"
    >
      <span
        aria-hidden
        className={cn('flex size-10 shrink-0 items-center justify-center rounded-panel text-on-tint', TINT_BG[tintFor(repo.name)])}
      >
        <PlayIcon className="size-3.5 fill-current" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col items-start">
        <span dir="ltr" className="max-w-full truncate font-mono text-code">
          {repo.name}
        </span>{' '}
        {author ? (
          <span className="text-small text-muted">{t('postCard.by', { name: isolate(firstNameOf(author.displayName)) })}</span>
        ) : null}
      </span>{' '}
      <span className="sr-only">{t('feed.side.openLive')}</span>
      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
    </button>
  )
}

function LiveThisWeek({ entries }: { entries: LiveTileEntry[] }) {
  const { t } = useTranslation()
  return (
    <SideCard title={t('feed.side.live')} more={{ to: homeHref('everyone', 'projects'), label: t('feed.side.allProjects') }}>
      <ul className="flex flex-col gap-1">
        {entries.map(({ post, repo }) => (
          <li key={post.id}>
            <LiveItem post={post} repo={repo} />
          </li>
        ))}
      </ul>
    </SideCard>
  )
}

function Suggestion({ person, onSent }: { person: User; onSent: () => void }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const data = useData()
  const me = useCurrentUser()
  const busy = useRef(false)
  const [sending, setSending] = useState(false)

  // One request however fast the taps are. Once sent it stays off: the refreshed list drops the person.
  async function add() {
    if (!me || busy.current) return
    busy.current = true
    setSending(true)
    try {
      await data.friends.send(me.id, person.id)
      toast.success(t('feed.side.requestSent'))
      onSent()
    } catch (error) {
      const offline = error instanceof DataError && error.code === 'offline'
      toast.error(t(offline ? 'auth.error.offline' : 'common.actionFailed'))
      busy.current = false
      setSending(false)
    }
  }

  return (
    <li className="flex items-start gap-3">
      <Avatar name={person.displayName} handle={person.handle} {...avatarSources(person)} size={44} decorative />
      <div className="flex min-w-0 flex-1 flex-col items-start">
        <Link
          to={`/u/${encodeURIComponent(person.handle)}`}
          dir={textDirection(person.displayName, uiDir)}
          className="relative max-w-full text-label break-words hit-area"
        >
          {person.displayName}
        </Link>
        <span dir="ltr" className="max-w-full truncate font-mono text-code text-muted">
          @{person.handle}
        </span>
        <Button
          variant="secondary"
          size="sm"
          className="mt-1.5 h-8 px-3.5"
          aria-label={t('feed.side.addFriendNamed', { name: isolate(person.displayName) })}
          disabled={sending}
          onClick={() => void add()}
        >
          <UserPlusIcon aria-hidden className="size-4" />
          {t('feed.side.addFriend')}
        </Button>
      </div>
    </li>
  )
}

function Cohort({ people }: { people: User[] }) {
  const { t } = useTranslation()
  const heading = useRef<HTMLHeadingElement>(null)
  // The last suggestion takes the card (and maybe the column) with it: focus on its heading goes on to the feed.
  useLayoutEffect(() => {
    const node = heading.current
    return () => {
      if (node && document.activeElement === node) document.getElementById(MAIN_ID)?.focus({ preventScroll: true })
    }
  }, [])
  return (
    <SideCard title={t('feed.side.cohort')} headingRef={heading} more={{ to: '/people', label: t('feed.side.seeEveryone') }}>
      <ul className="flex flex-col gap-3.5">
        {people.map((person) => (
          // The row goes once the request is in, so focus moves to the card's heading.
          <Suggestion key={person.id} person={person} onSent={() => heading.current?.focus({ preventScroll: true })} />
        ))}
      </ul>
    </SideCard>
  )
}

/** The inline-end column (NETWORK §5): each card is hidden when empty, and so is the column. */
export function SideColumn() {
  const { t } = useTranslation()
  // After the first feed page (src/lib/first-content.ts).
  const shown = useFirstContentShown()
  const live = useLiveThisWeek({ enabled: shown }).data?.slice(0, LIVE_ROWS) ?? []
  const people = useSuggestions(SUGGESTED, { enabled: shown }).data ?? []
  const welcome = useShowNewMemberCard()
  if (!welcome && !live.length && !people.length) return null
  return (
    <aside aria-label={t('feed.side.label')} className="flex flex-col gap-3">
      <NewMemberCard layout="side" />
      {live.length ? <LiveThisWeek entries={live} /> : null}
      {people.length ? <Cohort people={people} /> : null}
    </aside>
  )
}
