import type { ComponentProps } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The feed's one filter control (SPEC §6.3, §7.4): a 32 px pill with a 1 px `--line-strong` border that shows the
 * current filter ("All posts") and a chevron, at every width. It is only the trigger: the feed (M3.5) wraps it in the
 * DropdownMenu that offers All, Prompts, Projects. Pass the visible current-filter label as children. The 44 px
 * target comes from the shared `hit-area` utility.
 */
export function FilterPill({ className, children, ...props }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      data-slot="filter-pill"
      className={cn(
        'relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-pill border border-line-strong bg-bg px-3 text-small font-medium text-ink transition-colors hit-area hover:bg-surface disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {children}
      <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted" />
    </button>
  )
}
