import type { ReactNode } from 'react'
import { CodeXmlIcon, ImageIcon, LinkIcon, TerminalIcon, TypeIcon, VideoIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PostType } from '@/data'
import { cn } from '@/lib/utils'
import { POST_TYPES, type ComposerType } from './type-param'

interface TypeSwitcherProps {
  value: PostType
  onChange(type: PostType): void
  /** Types on offer; defaults to all six. */
  types?: readonly ComposerType[]
}

/** The tinted square of each type, as on the home composer card's shortcuts (NETWORK §3): Prompt violet, Link sky, Video blush, Image mint. */
const MARKS: Record<ComposerType, { tint: string; icon: ReactNode }> = {
  text: { tint: 'border border-line-strong bg-bg text-ink', icon: <TypeIcon aria-hidden className="size-4" /> },
  image: { tint: 'bg-tint-mint text-on-tint', icon: <ImageIcon aria-hidden className="size-4" /> },
  video: { tint: 'bg-tint-blush text-on-tint', icon: <VideoIcon aria-hidden className="size-4" /> },
  link: { tint: 'bg-tint-sky text-on-tint', icon: <LinkIcon aria-hidden className="size-4" /> },
  prompt: { tint: 'bg-brand-soft text-brand-text', icon: <TerminalIcon aria-hidden className="size-4" /> },
  code: { tint: 'bg-tint-butter text-on-tint', icon: <CodeXmlIcon aria-hidden className="size-4" /> },
}

/**
 * The type buttons (SPEC §6.4.2): a 28 px tinted icon square and the name, in a pill. The current one has an ink border
 * with a 1 px inner ink ring and the `--surface` fill, so it never competes with Post, the one violet button. Switching keeps the caption.
 */
export function TypeSwitcher({ value, onChange, types = POST_TYPES }: TypeSwitcherProps) {
  const { t } = useTranslation()
  return (
    <div role="group" aria-label={t('composer.type.label')} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {types.map((type) => (
        <button
          key={type}
          type="button"
          aria-pressed={type === value}
          onClick={() => onChange(type)}
          className={cn(
            'flex h-11 items-center gap-2 rounded-pill border ps-2 pe-4 text-label text-ink transition-colors hover:bg-surface',
            type === value ? 'border-ink bg-surface ring-1 ring-inset ring-ink' : 'border-line-strong bg-bg font-medium',
          )}
        >
          <span aria-hidden className={cn('flex size-7 shrink-0 items-center justify-center rounded-panel', MARKS[type].tint)}>
            {MARKS[type].icon}
          </span>
          {t(`composer.type.${type}`)}
        </button>
      ))}
    </div>
  )
}
