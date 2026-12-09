// What a post holds, by type (NETWORK §4). In the feed the prompt and the output are clamped; `full` (the post page) shows
// everything.
import { lazy, Suspense } from 'react'
import type { Post, RepoRef } from '@shared/domain/types.ts'
import { Skeleton } from '@/components/ui/skeleton'
import { RepoAttachment } from '@/features/github/RepoAttachment'
import { RepoCard } from '@/features/github/RepoCard'
import { LinkCard } from '@/features/link-preview/LinkCard'
import { openExternal } from '@/lib/openExternal'
import { parseVideoUrl } from '@/lib/urls'
import { OutputBlock } from './OutputBlock'
import { PromptBlock } from './PromptBlock'
import { VideoEmbed } from './VideoEmbed'

// If the chunk does not arrive, the output is still readable as plain text.
const OutputMarkdown = lazy(() =>
  import('./OutputMarkdown').catch(() => ({
    default: ({ markdown }: { markdown: string }) => <div className="whitespace-pre-wrap">{markdown}</div>,
  })),
)

const viewCode = (repo: RepoRef) => () => openExternal(repo.url)
const openLive = (repo: RepoRef) => () => openExternal(repo.liveUrl!)

export function PostBody({ post, full = false, now }: { post: Post; full?: boolean; now?: Date }) {
  switch (post.type) {
    case 'text':
      return null
    case 'prompt':
      return (
        <>
          <PromptBlock prompt={post.prompt} model={post.model} clamp={full ? 'none' : 'feed'} />
          {post.output ? (
            <OutputBlock output={post.output} clamp={!full}>
              <Suspense fallback={<Skeleton className="h-16" />}>
                <OutputMarkdown markdown={post.output} />
              </Suspense>
            </OutputBlock>
          ) : null}
          {post.repo ? <RepoAttachment repo={post.repo} onViewCode={viewCode(post.repo)} onOpenLive={openLive(post.repo)} /> : null}
        </>
      )
    case 'video': {
      // The stored URL has the key of an unlisted Vimeo video; the id is the validated one.
      const hash = parseVideoUrl(post.video.url)?.hash
      return <VideoEmbed source={post.video.source} id={post.video.id} hash={hash} />
    }
    case 'link': {
      if (post.repo) return <RepoCard repo={post.repo} now={now} onViewCode={viewCode(post.repo)} onOpenLive={openLive(post.repo)} />
      const video = parseVideoUrl(post.url)
      if (video) return <VideoEmbed {...video} title={post.preview?.title} image={post.preview?.image} />
      return <LinkCard url={post.url} preview={post.preview} />
    }
  }
}
