// The likers list (SPEC §6.7): who likes a post, newest first, each with their friend button (§6.8). It is an overlay
// (`?view=likers&post=<id>`), so Back closes it (§6.1).
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import type { OverlayState } from '@/app/overlay'
import { Avatar } from '@/components/Avatar'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/data'
import { useLikers } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { MessageButton } from '@/features/messages/MessageButton'
import { FriendButton } from '@/features/people/FriendButton'
import { useUiDir } from '@/lib/useUiDir'

/**
 * One person: avatar 44, name (the whole row opens the profile, through the name) and handle; at the inline-end the
 * row's actions, which wrap under the text where the dialog is narrow. Nothing to do about yourself.
 */
function LikerRow({ person, own }: { person: User; own: boolean }) {
  const uiDir = useUiDir()
  return (
    <li className="relative flex min-w-0 items-center gap-3 py-2">
      <Avatar name={person.displayName} handle={person.handle} {...avatarSources(person)} size={44} decorative />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_140px] flex-col items-start">
          <Link
            to={`/u/${encodeURIComponent(person.handle)}`}
            dir={textDirection(person.displayName, uiDir)}
            className="max-w-full text-label break-words after:absolute after:inset-0 after:rounded-panel"
          >
            {person.displayName}
          </Link>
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

function Likers({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const me = useCurrentUser()
  const { data: likers, status, error, refetch } = useLikers(postId)

  if (likers) {
    // The reactions and tabs are UX.8's; until then the list shows the people.
    const people = likers.items.map((item) => item.user)
    if (people.length === 0) return <EmptyState title={t('likers.empty')} />
    return (
      <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
        {people.map((person) => (
          <LikerRow key={person.id} person={person} own={person.id === me?.id} />
        ))}
      </ul>
    )
  }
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
