// What a post holds, by type (NETWORK §4). In the feed the prompt and the output are clamped; `full` (the post page) shows
// everything.
import { lazy, Suspense } from 'react'
import type { Post, RepoRef, User } from '@shared/domain/types.ts'
import { Skeleton } from '@/components/ui/skeleton'
import { RepoAttachment } from '@/features/github/RepoAttachment'
import { RepoCard } from '@/features/github/RepoCard'
import { LinkCard } from '@/features/link-preview/LinkCard'
import { openExternal } from '@/lib/openExternal'
import { parseVideoUrl } from '@/lib/urls'
import { CodeBlock } from './CodeBlock'
import { CodeSource } from './CodeSource'
import { OutputBlock } from './OutputBlock'
import { PromptBlock } from './PromptBlock'
import type { MarketSlots } from './types'
import { ImageGrid } from './ImageGrid'
import { imagesOf } from './post-images'
import { VideoEmbed } from './VideoEmbed'

// If the chunk does not arrive, the output is still readable as plain text.
const OutputMarkdown = lazy(() =>
  import('./OutputMarkdown').catch(() => ({
    default: ({ markdown }: { markdown: string }) => <div className="whitespace-pre-wrap">{markdown}</div>,
  })),
)

const viewOnGitHub = (repo: RepoRef) => () => openExternal(repo.url)

/**
 * `live`: an attached repo is read from GitHub and a stale stored snapshot refreshed (PLAN M6.5). `onViewCode` opens the
 * code viewer (M6.6) and `onOpenLive` the live-app viewer (M6.7); without them View code opens the repo on GitHub and
 * Open live app opens the site in a new tab. `author` names the person in the description of an image that has none;
 * `onOpenImage` opens the image viewer at an image (without it the images are plain pictures); `eager` loads the images
 * at once (the first card of a page).
 */
export function PostBody({
  post,
  full = false,
  now,
  live = false,
  onViewCode,
  onOpenLive,
  author,
  onOpenImage,
  eager = false,
  market,
}: {
  post: Post
  full?: boolean
  now?: Date
  live?: boolean
  onViewCode?: () => void
  onOpenLive?: () => void
  author: Pick<User, 'displayName'>
  onOpenImage?: (index: number) => void
  eager?: boolean
  /** On a listing's page the panel holds the one violet button: the repo's Open app is secondary, and a template repo adds its link. */
  market?: Pick<MarketSlots, 'template'>
}) {
  const mode = live ? 'live' : 'static'
  const viewCode = (repo: RepoRef) => onViewCode ?? viewOnGitHub(repo)
  const openLive = onOpenLive ? () => onOpenLive() : openExternal
  const images = imagesOf(post)
  const grid = (label?: 'screenshots') =>
    images.length ? <ImageGrid images={images} author={author} eager={eager} label={label} onOpen={onOpenImage} /> : null
  switch (post.type) {
    case 'text':
      return null
    case 'image':
      return grid()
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
          {grid('screenshots')}
          {post.repo ? (
            <RepoAttachment
              mode={mode}
              postId={post.id}
              repo={post.repo}
              onViewCode={viewCode(post.repo)}
              onOpenLive={openLive}
              liveVariant={market ? 'secondary' : undefined}
              template={market?.template}
            />
          ) : null}
        </>
      )
    case 'code':
      return (
        <>
          <CodeBlock code={post.code} language={post.language} clamp={full ? 'none' : 'feed'} />
          {grid('screenshots')}
          {post.sourceUrl ? <CodeSource url={post.sourceUrl} /> : null}
        </>
      )
    case 'video': {
      // The stored URL has the key of an unlisted Vimeo video; the id is the validated one.
      const hash = parseVideoUrl(post.video.url)?.hash
      return <VideoEmbed source={post.video.source} id={post.video.id} hash={hash} />
    }
    case 'link': {
      const video = post.repo ? null : parseVideoUrl(post.url)
      return (
        <>
          {grid('screenshots')}
          {post.repo ? (
            <RepoCard
              mode={mode}
              postId={post.id}
              repo={post.repo}
              now={now}
              onViewCode={viewCode(post.repo)}
              onOpenLive={openLive}
              liveVariant={market ? 'secondary' : undefined}
            />
          ) : video ? (
            <VideoEmbed {...video} title={post.preview?.title} image={post.preview?.image} />
          ) : (
            <LinkCard url={post.url} preview={post.preview} />
          )}
        </>
      )
    }
  }
}
