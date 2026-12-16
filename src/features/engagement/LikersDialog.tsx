// The likers list (SPEC §6.7): who likes a post, newest first, each with their friend button (§6.8). It is an overlay
// (`?view=likers&post=<id>`), so Back closes it (§6.1).
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { LikersWire } from '@shared/data-api.ts'
import { REACTIONS, type Reaction } from '@shared/rules/reactions.ts'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import type { OverlayState } from '@/app/overlay'
import { Avatar } from '@/components/Avatar'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCurrentUser } from '@/data'
import { useLikers } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { MessageButton } from '@/features/messages/MessageButton'
import { FriendButton } from '@/features/people/FriendButton'
import { ReactionGlyph } from '@/features/post-card/ReactionGlyph'
import { ReactionCircle } from '@/features/post-card/ReactionStack'
import { useUiDir } from '@/lib/useUiDir'

/**
 * One person: avatar 44, name (the whole row opens the profile, through the name) and handle; at the inline-end the
 * row's actions, which wrap under the text where the dialog is narrow. Nothing to do about yourself.
 */
function LikerRow({ person, reaction, own }: { person: User; reaction: Reaction; own: boolean }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const said = useId()
  return (
    <li className="relative flex min-w-0 items-center gap-3 py-2">
      {/* The reaction badge sits on the avatar's inline-end bottom corner (UX-spec §8.6). */}
      <span className="relative shrink-0">
        <Avatar name={person.displayName} handle={person.handle} {...avatarSources(person)} size={44} decorative />
        <ReactionCircle reaction={reaction} className="absolute -end-1 -bottom-1 ring-panel dark:ring-surface" />
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_140px] flex-col items-start">
          <Link
            to={`/u/${encodeURIComponent(person.handle)}`}
            aria-describedby={said}
            dir={textDirection(person.displayName, uiDir)}
            className="max-w-full text-label break-words after:absolute after:inset-0 after:rounded-panel"
          >
            {person.displayName}
          </Link>
          <span id={said} hidden>
            {t('likers.reactedWith', { name: t(`reactions.name.${reaction}`) })}
          </span>
          <span dir="ltr" className="max-w-full truncate font-mono text-code text-muted">
            @{person.handle}
          </span>
        </div>
        {/* The friend button, and Message for a friend. */}
        <div data-slot="liker-actions" className="relative z-10 flex max-w-full flex-wrap items-center gap-2">
          {own ? null : (
            <>
              <FriendButton userId={person.id} name={person.displayName} quiet blocked={person.blocked} />
              <MessageButton userId={person.id} handle={person.handle} name={person.displayName} blocked={person.blocked} />
            </>
          )}
        </div>
      </div>
    </li>
  )
}

function Notice() {
  const { t } = useTranslation()
  return <p className="m-0 py-4 text-center text-muted">{t('post.notFound')}</p>
}

/** The tab's total, from the server (right past the 500 rows it sends); a reply without counts is tallied from its rows. */
function totals(likers: LikersWire): Partial<Record<Reaction, number>> {
  if (Object.values(likers.counts).some((n) => (n ?? 0) > 0)) return likers.counts
  const tally: Partial<Record<Reaction, number>> = {}
  for (const { reaction } of likers.items) tally[reaction] = (tally[reaction] ?? 0) + 1
  return tally
}

/** The people, and above them (when more than one reaction has people) the tabs: All, then one per reaction (UX-spec §8.6). */
function LikerList({ likers, meId }: { likers: LikersWire; meId: string | undefined }) {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState<'all' | Reaction>('all')
  const counts = totals(likers)
  const present = REACTIONS.filter((reaction) => (counts[reaction] ?? 0) > 0)
  if (likers.items.length === 0) return <EmptyState title={t('likers.empty')} />
  // A reaction that lost its last person (live) is not a tab any more: show everyone.
  const tab = chosen !== 'all' && present.includes(chosen) ? chosen : 'all'
  const list = (items: LikersWire['items']) => (
    <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
      {items.map(({ user, reaction }) => (
        <LikerRow key={user.id} person={user} reaction={reaction} own={user.id === meId} />
      ))}
    </ul>
  )
  if (present.length < 2) return list(likers.items)
  const total = present.reduce((sum, reaction) => sum + (counts[reaction] ?? 0), 0)
  return (
    <Tabs value={tab} onValueChange={(value) => setChosen(value as 'all' | Reaction)} className="gap-2">
      <div className="sticky top-0 z-20 -mx-5 bg-panel px-5 dark:bg-surface">
        <TabsList aria-label={t('likers.tabs')} className="w-full gap-4 overflow-x-auto overflow-y-hidden">
          <TabsTrigger value="all" className="gap-1.5 px-1">
            {t('likers.all')} <span className="tabular-nums">{total}</span>
          </TabsTrigger>
          {present.map((reaction) => (
            <TabsTrigger
              key={reaction}
              value={reaction}
              className="gap-1.5 px-1"
            >
              {/* The glyph is for the eyes; the name is what is read: "Fire 4". */}
              <ReactionGlyph reaction={reaction} size={16} />
              <span className="sr-only">{t(`reactions.name.${reaction}`)}</span> <span className="tabular-nums">{counts[reaction]}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value={tab}>{list(tab === 'all' ? likers.items : likers.items.filter((item) => item.reaction === tab))}</TabsContent>
    </Tabs>
  )
}

function Likers({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const me = useCurrentUser()
  const { data: likers, status, error, refetch } = useLikers(postId)

  if (likers) return <LikerList likers={likers} meId={me?.id} />
  if (error?.code === 'not_found') return <Notice />
  if (status === 'offline') return <OfflineState />
  if (status === 'error') return <ErrorState onRetry={refetch} />
  return (
    <div role="status" aria-label={t('likers.loading')} className="flex flex-col gap-4 py-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-11 rounded-pill" />
          <Skeleton className="h-4 w-40" />
        </div>
      ))}
    </div>
  )
}

/** A dialog over the current page (SPEC §6.1, §6.7): Back, Escape, the close button or a press outside close it. */
export function LikersDialog({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  const { postId } = overlay
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)] sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t('likers.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('likers.description')}</DialogDescription>
        </DialogHeader>
        <div className="-mx-5 min-h-0 overflow-y-auto px-5">
          {postId ? <Likers key={postId} postId={postId} /> : <Notice />}
        </div>
      </DialogContent>
    </Dialog>
  )
}
