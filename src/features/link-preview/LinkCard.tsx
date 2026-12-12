import { useState } from 'react'
import type { LinkPreview } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { hostOf } from '@/lib/urls'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

/** An image from its own address (nothing is copied); it disappears when it does not load. */
function RemoteImage({ src, width, height, className }: { src: string; width: number; height: number; className: string }) {
  const [broken, setBroken] = useState(false)
  if (broken) return null
  return (
    <img
      src={src}
      alt=""
      width={width}
      height={height}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className={className}
    />
  )
}

/**
 * A link (SPEC §6.6): the stored preview as a card, or without one a plain row with the domain. It always goes to the
 * post's own URL, whatever the preview says.
 */
export function LinkCard({ url, preview, className }: { url: string; preview?: LinkPreview; className?: string }) {
  const uiDir = useUiDir()
  const host = hostOf(url)
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      data-slot="link-card"
      className={cn('flex min-h-11 min-w-0 flex-col overflow-hidden rounded-panel bg-surface text-ink', className)}
    >
      {preview?.image ? <RemoteImage src={preview.image} width={600} height={315} className="aspect-[600/315] h-auto w-full object-cover" /> : null}
      <span className="flex min-w-0 flex-col gap-1 p-3">
        {preview?.title ? (
          <span dir={textDirection(preview.title, uiDir)} className="text-label break-words">
            {preview.title}
          </span>
        ) : null}
        {preview?.description ? (
          <span dir={textDirection(preview.description, uiDir)} className="line-clamp-2 text-meta break-words">
            {preview.description}
          </span>
        ) : null}
        <span className="flex min-w-0 items-center gap-1.5 text-meta text-muted">
          {preview?.favicon ? <RemoteImage src={preview.favicon} width={16} height={16} className="size-4 shrink-0" /> : null}
          {preview?.siteName && preview.siteName.trim().toLowerCase() !== host ? (
            <span dir={textDirection(preview.siteName, uiDir)} className="min-w-0 truncate">
              {preview.siteName}
            </span>
          ) : null}
          {/* The real address of the post is always shown: a site name is the page's own claim, never proof of where the link goes. */}
          <span dir="ltr" className="min-w-0 truncate">
            {host}
          </span>
        </span>
        {preview ? null : (
          <span dir="ltr" className="line-clamp-2 self-start font-mono text-code break-all text-muted">
            {url}
          </span>
        )}
      </span>
    </a>
  )
}
