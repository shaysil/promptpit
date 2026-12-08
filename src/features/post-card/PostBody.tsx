// What a post holds, by type, as the post page shows it (SPEC §6.4.3, §6.6): nothing is clamped.
import { lazy, Suspense } from 'react'
import type { Post, RepoRef } from '@shared/domain/types.ts'
import { Skeleton } from '@/components/ui/skeleton'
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

function Repo({ repo }: { repo: RepoRef }) {
  return <RepoCard repo={repo} onViewCode={() => openExternal(repo.url)} onOpenLive={() => openExternal(repo.liveUrl!)} />
}

export function PostBody({ post }: { post: Post }) {
  switch (post.type) {
    case 'text':
      return null
    case 'prompt':
      return (
        <>
          <PromptBlock prompt={post.prompt} model={post.model} />
          {post.output ? (
            <OutputBlock output={post.output}>
              <Suspense fallback={<Skeleton className="h-16" />}>
                <OutputMarkdown markdown={post.output} />
              </Suspense>
            </OutputBlock>
          ) : null}
          {post.repo ? <Repo repo={post.repo} /> : null}
        </>
      )
    case 'video': {
      // The stored URL has the key of an unlisted Vimeo video; the id is the validated one.
      const hash = parseVideoUrl(post.video.url)?.hash
      return <VideoEmbed source={post.video.source} id={post.video.id} hash={hash} />
    }
    case 'link': {
      if (post.repo) return <Repo repo={post.repo} />
      const video = parseVideoUrl(post.url)
      if (video) return <VideoEmbed {...video} title={post.preview?.title} image={post.preview?.image} />
      return <LinkCard url={post.url} preview={post.preview} />
    }
  }
}
