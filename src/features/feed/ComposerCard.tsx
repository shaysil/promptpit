import type { ReactNode } from 'react'
import { CodeXmlIcon, ImageIcon, TerminalIcon, VideoIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { MyAvatar } from '@/app/layouts/MyAvatar'
import { useOverlay } from '@/app/overlay'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Card } from '@/components/ui/card'
import type { PostType } from '@/data/types'
import { cn } from '@/lib/utils'

const SHORTCUTS: { type: PostType; label: 'prompt' | 'repo' | 'video' | 'image' | 'code'; tint: string; icon: ReactNode }[] = [
  { type: 'prompt', label: 'prompt', tint: 'bg-brand-soft text-brand-text', icon: <TerminalIcon aria-hidden className="size-4" /> },
  { type: 'link', label: 'repo', tint: 'bg-tint-sky text-on-tint', icon: <GitHubLogo className="size-4" /> },
  { type: 'video', label: 'video', tint: 'bg-tint-blush text-on-tint', icon: <VideoIcon aria-hidden className="size-4" /> },
  { type: 'image', label: 'image', tint: 'bg-tint-mint text-on-tint', icon: <ImageIcon aria-hidden className="size-4" /> },
  { type: 'code', label: 'code', tint: 'bg-tint-butter text-on-tint', icon: <CodeXmlIcon aria-hidden className="size-4" /> },
]

/** The composer card above the feed, from 640 px (NETWORK §3): the pill and five shortcuts (Prompt, Repo, Video, Image, Code) that preselect a type. */
export function ComposerCard() {
  const { t } = useTranslation()
  const { overlay, open } = useOverlay()
  const compose = (type?: PostType) => {
    if (overlay?.view === 'compose') return
    open({ view: 'compose', ...(type ? { type } : {}) })
  }
  return (
    <Card as="section" aria-label={t('feed.composer.label')} className="mb-3 flex flex-col gap-1 px-4 pt-3 pb-1">
      <div className="flex items-center gap-3">
        <MyAvatar size={48} />
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => compose()}
          className="flex h-12 min-w-0 flex-1 items-center rounded-pill border border-line-strong px-4 text-start text-body text-muted hover:bg-surface"
        >
          <span className="truncate">{t('feed.composer.share')}</span>
        </button>
      </div>
      <div className="grid grid-cols-5 gap-1">
        {SHORTCUTS.map(({ type, label, tint, icon }) => (
          <button
            key={type}
            type="button"
            aria-haspopup="dialog"
            onClick={() => compose(type)}
            className="flex h-11 min-w-0 items-center justify-center gap-2.5 rounded-panel px-2 text-label text-ink hover:bg-surface"
          >
            <span aria-hidden className={cn('flex size-7 shrink-0 items-center justify-center rounded-panel', tint)}>
              {icon}
            </span>
            <span className="truncate">{t(`feed.composer.${label}`)}</span>
          </button>
        ))}
      </div>
    </Card>
  )
}
