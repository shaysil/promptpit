import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'
import { useLinkPreview, type LinkPreview } from '@/data'
import { LinkCard } from '@/features/link-preview/LinkCard'
import { VideoEmbed } from '@/features/post-card/VideoEmbed'
import { isHttpUrl, parseGitHubRepoUrl, parseVideoUrl } from '@/lib/urls'

/** The address is read this long after the last keystroke (SPEC §6.4.2). */
export const LINK_DEBOUNCE_MS = 400

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

// A dark dialog is `--surface` too, so there the card gets the inputs' border.
const CARD = 'dark:border dark:border-line-strong'

interface LinkPreviewBoxProps {
  /** What is typed in the Link field. */
  value: string
  /** Called with the preview the server read for the address now shown, or null while there is none. */
  onPreview(preview: LinkPreview | null): void
}

/**
 * What the Link address will become (SPEC §6.4.2, §6.6), read 400 ms after typing stops. A YouTube or Vimeo video shows
 * its player (the repo card of a GitHub address is the repository field's). Any other address is read by the server:
 * a skeleton while it answers, then the link card the post will store. When the page cannot be read, or the device is
 * offline, the card is the plain row with the domain, and the post carries no preview.
 */
export function LinkPreviewBox({ value, onPreview }: LinkPreviewBoxProps) {
  const { t } = useTranslation()
  const typed = useDebounced(value.trim(), LINK_DEBOUNCE_MS)
  const valid = isHttpUrl(typed)
  const video = valid ? parseVideoUrl(typed) : null
  const url = valid && !video && !parseGitHubRepoUrl(typed) ? new URL(typed).href : undefined
  const query = useLinkPreview(url)
  const preview = query.data ?? null
  useEffect(() => {
    onPreview(preview)
  }, [preview, onPreview])

  if (video) return <VideoEmbed key={`${video.source}:${video.id}`} {...video} />
  if (!url) return null
  if (query.data) return <LinkCard url={url} preview={query.data} className={CARD} />
  // A query that cannot run offline waits ("paused") with no error.
  if (query.isPending && query.fetchStatus !== 'paused') {
    return (
      <div data-slot="link-preview-loading" aria-busy="true">
        <span className="sr-only" role="status">
          {t('composer.link.loading')}
        </span>
        <Skeleton className="h-24 w-full rounded-panel" />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <LinkCard url={url} className={CARD} />
      {query.fetchStatus === 'paused' ? (
        <p role="status" className="m-0 text-meta text-muted">
          {t('composer.link.offline')}
        </p>
      ) : null}
    </div>
  )
}
