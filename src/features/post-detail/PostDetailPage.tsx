import { lazy, Suspense, useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser, usePost } from '@/data'
import { useListing } from '@/data/market-hooks'
import { templateUrl } from '@/features/market/template-url'
import type { Post } from '@/data/types'
import { CommentComposer } from '@/features/engagement/CommentComposer'
import { CommentList } from '@/features/engagement/CommentList'
import { PostCard, PostCardSkeleton } from '@/features/post-card/PostCard'

// A listed post's market panel, usage notes and Comments | Reviews tabs are their own chunks, fetched with the market strings
// only for a listed post (MK-spec §5); the feed and a plain post never load them.
const MarketPanel = lazy(() => import('@/features/market/load').then((m) => m.loadMarketPanel()))
const ListingNotes = lazy(() => import('@/features/market/load').then((m) => m.loadListingNotes()))
const MarketTabs = lazy(() => import('@/features/market/load').then((m) => m.loadMarketTabs()))

/** Back to where the person came from; opened directly, to the feed. */
function BackLink() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const inApp = useLocation().key !== 'default'
  function back(event: MouseEvent) {
    if (!inApp || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    void navigate(-1)
  }
  return (
    <Link to="/" onClick={back} className="mb-1 inline-flex h-11 min-w-11 items-center gap-2 text-label text-brand-text">
      <ArrowLeftIcon aria-hidden className="size-4 rtl:-scale-x-100" />
      {t('common.back')}
    </Link>
  )
}

interface PostWithCommentsProps {
  post: Post
  draft: string
  onDraft(value: string): void
}

/** On phones the card is full-bleed: it reaches past the page's 10 px gutter (AppLayout). */
const BLEED = 'max-sm:-mx-2.5'

/** The post card with nothing clamped, every comment and the comment field; "Comment" in the card focuses the field. */
function PostWithComments({ post, draft, onDraft }: PostWithCommentsProps) {
  const field = useRef<HTMLTextAreaElement | null>(null)
  const focused = useRef(false)
  const [arrived, setArrived] = useState(false)
  const navigate = useNavigate()
  const { pathname, search, hash, state } = useLocation()
  const focusComment = (state as { focusComment?: boolean } | null)?.focusComment === true
  const me = useCurrentUser()
  const listed = post.listing?.listed === true
  const isTemplate = useListing(listed ? post.id : undefined).data?.isTemplate === true
  // A listing's page has Comments and Reviews (`#reviews` opens Reviews, MK-spec §5).
  const [tab, setTab] = useState<'comments' | 'reviews'>(hash === '#reviews' ? 'reviews' : 'comments')
  const [seenHash, setSeenHash] = useState(hash)
  if (seenHash !== hash) {
    setSeenHash(hash)
    if (hash === '#reviews') setTab('reviews')
  }
  // Arriving from a feed card's Comment: the field gets focus once, when it first appears (after the author loads).
  const setField = useCallback(
    (el: HTMLTextAreaElement | null) => {
      field.current = el
      if (el && focusComment && !focused.current) {
        focused.current = true
        el.focus()
        setArrived(true)
      }
    },
    [focusComment],
  )
  // The request is used up: Back, Forward or a reload must not pull the focus into the field again.
  useEffect(() => {
    if (arrived && focusComment) void navigate({ pathname, search, hash }, { replace: true, state: null, preventScrollReset: true })
  }, [arrived, focusComment, navigate, pathname, search, hash])

  // Comment with the Reviews tab open shows the comments first, then the field.
  function comment() {
    if (tab === 'comments') return field.current?.focus()
    setTab('comments')
    requestAnimationFrame(() => field.current?.focus())
  }
  const comments = (
    <>
      <CommentList postId={post.id} onRemoved={() => field.current?.focus()} />
      <CommentComposer postId={post.id} value={draft} onChange={onDraft} fieldRef={setField} />
    </>
  )

  return (
    <PostCard
      post={post}
      full
      market={
        listed
          ? {
              // A prompt's attached repository that is a template gets its own Use this template link (MK-spec §2).
              template: isTemplate && post.type === 'prompt' && post.repo ? { href: templateUrl(post.repo) } : undefined,
              panel: (
                <Suspense fallback={<Skeleton className="h-32" />}>
                  <MarketPanel post={post} />
                </Suspense>
              ),
              notes: (
                <Suspense fallback={null}>
                  <ListingNotes postId={post.id} />
                </Suspense>
              ),
            }
          : undefined
      }
      onComment={comment}
      onDeleted={() => void navigate('/', { replace: true })}
      className={BLEED}
    >
      {listed ? (
        <Suspense fallback={comments}>
          <MarketTabs postId={post.id} isAuthor={me?.id === post.authorId} tab={tab} onTab={setTab} comments={comments} />
        </Suspense>
      ) : (
        comments
      )}
    </PostCard>
  )
}

/** One post, whole (SPEC §6.4.3, CLEAN-PASS §5). Keyed by id, so nothing carries over to another post. */
function PostView({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const { data: post, status, error, refetch } = usePost(postId)
  const [draft, setDraft] = useState('')

  let content: ReactNode
  if (post) content = <PostWithComments post={post} draft={draft} onDraft={setDraft} />
  else if (status === 'offline') content = <OfflineState mascot="offline" onRetry={refetch} />
  else if (error?.code === 'not_found') {
    content = (
      <EmptyState
        mascot="lost"
        title={t('post.notFound')}
        action={
          <Link to="/" className={buttonVariants()}>
            {t('notFound.backToFeed')}
          </Link>
        }
      />
    )
  } else if (status === 'error') content = <ErrorState mascot="error" onRetry={refetch} />
  else content = <PostCardSkeleton className={BLEED} />

  return (
    <div className="mx-auto w-full max-w-[720px]">
      <h1 className="sr-only">{t('postDetail.title')}</h1>
      <BackLink />
      {content}
    </div>
  )
}

export function PostDetailPage() {
  const { postId = '' } = useParams()
  return <PostView key={postId} postId={postId} />
}
