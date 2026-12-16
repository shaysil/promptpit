// "List in the market" and "Edit listing" (MK-spec §2): a dialog over the current page (`?view=listing&post=<id>`), so Back
// closes it. The author lists a prompt, a Code post or a project, edits the listing, or lists it again after removing it.
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListingDraft, Post } from '@shared/domain/types.ts'
import { canEditPost } from '@shared/rules/permissions.ts'
import { isListable, templateRepoOf } from '@shared/rules/market.ts'
import type { OverlayState } from '@/app/overlay'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useRepoInfo, usePost, useSession } from '@/data'
import { useListing, usePutListing } from '@/data/market-hooks'
import type { ListingWire } from '@shared/market-api.ts'
import { listingErrors, listingInput } from '@/features/composer/validate'
import { refusalKey } from '@/features/post-card/refusal'
import { toast } from '@/lib/toast'
import { ListingFields, type ListingFieldName } from './ListingFields'

const FIELD = { title: 'listingTitle', category: 'listingCategory', tags: 'listingTags', notes: 'listingNotes' } as const

type Failure =
  | 'market.listing.postChanged'
  | 'market.listing.templateOnly'
  | 'market.listing.cantList'
  | 'market.listing.removeFirst'
  | 'composer.error.listingRate'
  | 'states.offline'
  | 'market.listing.failed'

/** What to tell the person when the server refuses the listing (the repository told the cause in `reason`). */
function failureOf(error: unknown): Failure {
  if (!(error instanceof DataError)) return 'market.listing.failed'
  if (error.code === 'offline') return 'states.offline'
  if (error.reason === 'post_changed') return 'market.listing.postChanged'
  if (error.reason === 'template_only') return 'market.listing.templateOnly'
  if (error.reason === 'not_listable') return 'market.listing.cantList'
  if (error.reason === 'listed') return 'market.listing.removeFirst'
  if (error.reason === 'listing_rate') return 'composer.error.listingRate'
  return 'market.listing.failed'
}

function draftOf(listing: ListingWire | undefined): ListingDraft {
  return {
    on: true,
    title: listing?.title ?? '',
    category: listing?.category ?? '',
    tags: listing?.tags ?? [],
    notes: listing?.notes ?? '',
  }
}

interface FormProps {
  post: Post
  listing: ListingWire | undefined
  busyRef: React.RefObject<boolean>
  onClose(): void
}

function ListingForm({ post, listing, busyRef, onClose }: FormProps) {
  const { t } = useTranslation()
  const putListing = usePutListing()
  const [initial] = useState(() => draftOf(listing))
  const [draft, setDraft] = useState(initial)
  const [touched, setTouched] = useState<ReadonlySet<ListingFieldName>>(new Set())
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<Failure>()
  const repo = templateRepoOf(post)
  const info = useRepoInfo(repo?.owner ?? '', repo?.name ?? '')
  // GitHub's answer when there is one (it is fresh); the flag the server stored while GitHub is out of reach.
  const isTemplate = repo !== null && (info.data ? info.data.isTemplate === true : listing?.isTemplate === true)
  const errors = useMemo(() => listingErrors(draft, { isTemplate }), [draft, isTemplate])
  const valid = Object.keys(errors).length === 0
  const shown = Object.fromEntries((Object.keys(FIELD) as ListingFieldName[]).filter((name) => touched.has(name)).map((name) => [name, errors[FIELD[name]]]))
  const editing = post.listing?.listed === true

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!valid || busyRef.current) return
    busyRef.current = true
    setSaving(true)
    setFailure(undefined)
    try {
      await putListing(post.id, listingInput(draft))
    } catch (error) {
      busyRef.current = false
      const refused = error instanceof DataError ? refusalKey(error.code) : undefined
      if (refused) {
        toast.error(t(refused))
        return onClose()
      }
      setSaving(false)
      return setFailure(failureOf(error))
    }
    busyRef.current = false
    toast.success(t(editing ? 'market.listing.saved' : 'market.listing.listed'))
    onClose()
  }

  return (
    <form onSubmit={(event) => void save(event)} noValidate aria-busy={saving || undefined} className="flex min-w-0 flex-col gap-4">
      <ListingFields
        bare
        value={draft}
        onChange={(next) => {
          setFailure(undefined)
          setDraft(next)
        }}
        isTemplate={isTemplate}
        errors={shown}
        touch={(name) => setTouched((current) => new Set(current).add(name))}
      />
      {failure ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t(failure)}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-3">
        <Button type="button" variant="secondary" onClick={() => !busyRef.current && onClose()}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={!valid} aria-disabled={saving || undefined} className="aria-disabled:opacity-50">
          {t(editing ? 'market.listing.submitEdit' : 'market.listing.submitNew')}
        </Button>
      </div>
    </form>
  )
}

function Notice({ message }: { message: 'post.cantChange' | 'post.notFound' | 'market.listing.cantList' }) {
  const { t } = useTranslation()
  return <p className="m-0 py-4 text-center text-muted">{t(message)}</p>
}

/** Loads the post (and its listing, to fill the form), then opens the form once, so a refresh does not touch what is typed. */
function ListingEditor({ postId, busyRef, onClose }: { postId: string; busyRef: React.RefObject<boolean>; onClose(): void }) {
  const { t } = useTranslation()
  const session = useSession()
  const me = session.data?.user
  const { data: post, status, error, refetch } = usePost(postId)
  const hasListing = post?.listing !== undefined
  const existing = useListing(hasListing ? postId : undefined)
  const [opened, setOpened] = useState<{ post: Post; listing: ListingWire | undefined }>()
  // A listing that cannot be read is not replaced by an empty form: saving it would drop the notes.
  const ready = post && me && (!hasListing || existing.status === 'ready')
  if (!opened && ready && canEditPost(me, post) && isListable(post)) setOpened({ post, listing: existing.data })

  if (opened) return <ListingForm {...opened} busyRef={busyRef} onClose={onClose} />
  if (status === 'offline' || existing.status === 'offline') return <OfflineState />
  if (post && me && !canEditPost(me, post)) return <Notice message="post.cantChange" />
  if (post && me && !isListable(post)) return <Notice message="market.listing.cantList" />
  if (hasListing && existing.status === 'error') return <ErrorState onRetry={existing.refetch} />
  if (session.status === 'ready' && !me) return <Notice message="post.cantChange" />
  if (error?.code === 'not_found') return <Notice message="post.notFound" />
  if (status === 'error') return <ErrorState onRetry={refetch} />
  return (
    <div role="status" aria-label={t('post.loading')} className="flex flex-col gap-3">
      <Skeleton className="h-11" />
      <Skeleton className="h-11" />
      <Skeleton className="h-24" />
    </div>
  )
}

/** The title says Edit once the post is known to be listed. */
function HeadingFor({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const editing = usePost(postId).data?.listing?.listed === true
  return <DialogTitle>{t(editing ? 'market.listing.titleEdit' : 'market.listing.titleNew')}</DialogTitle>
}

export function ListingDialog({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  const busyRef = useRef(false)
  const body = useRef<HTMLDivElement>(null)
  const { postId } = overlay
  return (
    <Dialog open disablePointerDismissal onOpenChange={(open) => !open && !busyRef.current && onClose()}>
      <DialogContent initialFocus={() => body.current?.querySelector<HTMLElement>('input') ?? true} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          {postId ? <HeadingFor postId={postId} /> : <DialogTitle>{t('market.listing.titleNew')}</DialogTitle>}
          <DialogDescription className="sr-only">{t('market.listing.description')}</DialogDescription>
        </DialogHeader>
        <div ref={body}>
          {postId ? <ListingEditor key={postId} postId={postId} busyRef={busyRef} onClose={onClose} /> : <Notice message="post.notFound" />}
        </div>
      </DialogContent>
    </Dialog>
  )
}
