import { useTranslation } from 'react-i18next'
import type { PostType } from '@/data'
import { cn } from '@/lib/utils'
import { POST_TYPES } from './type-param'

interface TypeSwitcherProps {
  value: PostType
  onChange(type: PostType): void
  /** Types on offer; defaults to all four. */
  types?: readonly PostType[]
}

/** The type pills (SPEC §6.4.2): one is current (`--ink`, like the feed's filter chips). Switching keeps the caption. */
export function TypeSwitcher({ value, onChange, types = POST_TYPES }: TypeSwitcherProps) {
  const { t } = useTranslation()
  return (
    <div role="group" aria-label={t('composer.type.label')} className="flex flex-wrap gap-2">
      {types.map((type) => (
        <button
          key={type}
          type="button"
          aria-pressed={type === value}
          onClick={() => onChange(type)}
          className={cn(
            'h-11 rounded-pill border px-4 text-label transition-colors',
            type === value
              ? 'border-ink bg-ink text-bg'
              : 'border-line-strong bg-bg font-medium text-ink hover:bg-surface',
          )}
        >
          {t(`composer.type.${type}`)}
        </button>
      ))}
    </div>
  )
}
