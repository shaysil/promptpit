import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { textDirection } from '@shared/rules/direction.ts'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

interface OutputBlockProps {
  /** The raw output; it sets the direction and is shown as it is when there are no children. */
  output: string
  /** The rendered output (M3.3's sanitized Markdown). */
  children?: ReactNode
  className?: string
}

/** The output block (SPEC §6.4.3, CLEAN-PASS §2): the prompt block's shape on `--surface`. Wide content scrolls inside. */
export function OutputBlock({ output, children, className }: OutputBlockProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  return (
    <div
      role="group"
      aria-label={t('postCard.output')}
      data-slot="output-block"
      className={cn('min-w-0 rounded-panel bg-surface px-3.5 pb-3 text-ink', className)}
    >
      <div className="flex h-11 items-center">
        <span className="text-small font-semibold text-muted">{t('postCard.output')}</span>
      </div>
      <div
        dir={textDirection(output, uiDir)}
        className={cn('overflow-x-auto text-body break-words', children === undefined && 'whitespace-pre-wrap')}
      >
        {children ?? output}
      </div>
    </div>
  )
}
