// The Posts tab (NETWORK §6): the Projects card, then the person's posts as post cards.
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { useOverlay } from '@/app/overlay'
import type { Post, RepoRef } from '@shared/domain/types.ts'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { Card } from '@/components/ui/card'
import { useUserPosts, useUserProjects, type PagedState } from '@/data'
import { FeedSkeleton, LoadMore } from '@/features/feed/FeedParts'
import { RepoCard } from '@/features/github/RepoCard'
import { PostCard } from '@/features/post-card/PostCard'
import { openExternal } from '@/lib/openExternal'
import { cn } from '@/lib/utils'
import { BLEED } from './styles'
import { useAnchor } from './useAnchor'

/** A repository and the post it came from (the code viewer opens on that post). */
interface Project {
  repo: RepoRef
  postId: string
}

/** One card per repository: the newest post about it wins. */
function reposOf(posts: Post[]): Project[] {
  const found = new Map<string, Project>()
  for (const post of posts) {
    const repo = 'repo' in post ? post.repo : undefined
    if (!repo) continue
    const key = `${repo.owner}/${repo.name}`.toLowerCase()
    if (!found.has(key)) found.set(key, { repo, postId: post.id })
  }
  return [...found.values()]
}

function ProjectsCard({ repos }: { repos: Project[] }) {
  const { t } = useTranslation()
  const { open } = useOverlay()
  const titleId = useId()
  const ref = useAnchor<HTMLDivElement>('projects')
  return (
    <Card
      as="section"
      id="projects"
      ref={ref}
      aria-labelledby={titleId}
      className={cn('flex min-w-0 scroll-mt-20 flex-col gap-3 pb-5 sm:px-6', BLEED)}
    >
      <h2 id={titleId} className="m-0 text-heading">
        {t('profile.projects')}
      </h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {repos.map(({ repo, postId }) => (
          <li key={`${repo.owner}/${repo.name}`} className="flex min-w-0 flex-col">
            {/* Live (M6.5): GitHub's answer, no refresh here (no one post owns the card). The live viewer comes with M6.7. */}
            <RepoCard
              mode="live"
              repo={repo}
              compact
              className="flex-1"
              onViewCode={() => open({ view: 'code', postId })}
              onOpenLive={openExternal}
            />
          </li>
        ))}
      </ul>
    </Card>
  )
}

function PostList({ feed }: { feed: PagedState }) {
  const { t } = useTranslation()
  const ref = useAnchor<HTMLDivElement>('posts')
  const posts = feed.data ?? []
  // A deleted card takes its menu with it: focus moves on to the list's section.
  const focusSection = () => ref.current?.focus({ preventScroll: true })
  return (
    <div id="posts" ref={ref} tabIndex={-1} className="min-w-0 scroll-mt-20 outline-none">
      {posts.length ? (
        <ul aria-label={t('feed.postsLabel')} className="flex flex-col gap-3 max-sm:-mx-2.5 max-sm:gap-2">
          {posts.map((post) => (
            <li key={post.id} className="min-w-0">
              <PostCard post={post} onDeleted={focusSection} />
            </li>
          ))}
        </ul>
      ) : feed.hasMore ? null : (
        <EmptyState mascot="wave" inCard title={t('profile.noPosts')} />
      )}
      <LoadMore feed={feed} />
    </div>
  )
}

export function ProfilePosts({ userId }: { userId: string }) {
  const projects = useUserProjects(userId)
  const posts = useUserPosts(userId)

  if (posts.status === 'offline') return <OfflineState mascot="offline" inCard onRetry={posts.refetch} />
  // Both before either: a Projects card arriving late would push the posts down.
  if (posts.status === 'loading' || projects.status === 'loading') return <FeedSkeleton />
  if (posts.status === 'error') {
    return (
      <ErrorState
        mascot="error"
        inCard
        onRetry={() => {
          posts.refetch()
          projects.refetch()
        }}
      />
    )
  }
  const repos = reposOf(projects.data ?? [])
  return (
    <>
      {projects.status === 'error' ? <ErrorState onRetry={projects.refetch} /> : null}
      {repos.length ? <ProjectsCard repos={repos} /> : null}
      <PostList feed={posts} />
    </>
  )
}
