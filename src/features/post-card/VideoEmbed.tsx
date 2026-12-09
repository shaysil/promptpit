import { useEffect, useRef, useState } from 'react'
import { PlayIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { siVimeo, siYoutube } from 'simple-icons'
import { tintFor } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { TINT_BG } from '@/lib/tints'
import { vimeoEmbedUrl, youtubeEmbedUrl, type VideoRef } from '@/lib/urls'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

const PROVIDERS = { youtube: { name: 'YouTube', icon: siYoutube }, vimeo: { name: 'Vimeo', icon: siVimeo } } as const

interface VideoEmbedProps extends VideoRef {
  /** From the stored link preview, when there is one. */
  title?: string
  image?: string
}

/**
 * A YouTube or Vimeo video (SPEC §6.4.3). Before play nothing is loaded from the provider: a poster (the stored image,
 * else a tint), the title and a play button. Play puts the privacy-friendly player in its place.
 */
export function VideoEmbed({ source, id, hash, title, image }: VideoEmbedProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const [playing, setPlaying] = useState(false)
  const [broken, setBroken] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  // The button that was pressed is gone, so keyboard focus goes to the player.
  useEffect(() => {
    if (playing) frame.current?.focus()
  }, [playing])
  const provider = PROVIDERS[source]
  const label = title || t('video.title', { provider: provider.name })
  const src = source === 'youtube' ? `${youtubeEmbedUrl(id)}?autoplay=1` : `${vimeoEmbedUrl(id, hash)}&autoplay=1`

  return (
    <div data-slot="video" className="overflow-hidden rounded-panel bg-surface">
      {playing ? (
        <iframe
          ref={frame}
          src={src}
          title={label}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          className="block aspect-video w-full border-0"
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label={t('video.play', { title: label })}
          className={cn('relative grid aspect-video w-full place-items-center focus-visible:-outline-offset-2', TINT_BG[tintFor(id)])}
        >
          {image && !broken ? (
            <img
              src={image}
              alt=""
              width={640}
              height={360}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setBroken(true)}
              className="absolute inset-0 size-full object-cover"
            />
          ) : null}
          <span className="relative grid size-14 place-items-center rounded-pill bg-bg text-ink">
            <PlayIcon aria-hidden className="size-6 fill-current" />
          </span>
        </button>
      )}
      <div className="flex items-center gap-2 p-3">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="size-5 shrink-0 fill-current">
          <path d={provider.icon.path} />
        </svg>
        <span dir={textDirection(label, uiDir)} className="min-w-0 text-label break-words">
          {label}
        </span>
      </div>
    </div>
  )
}
