import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface OutputBubbleProps {
  /** The model's name (free text, up to 60 characters). The row is left out when it is empty. */
  model?: string
  /** The output itself; M3.3's `OutputMarkdown` goes here. */
  children: ReactNode
  className?: string
}

/**
 * The model's output as a grey chat bubble under the model's name (SPEC §6.4.3, §7.3; static reference in the dev
 * gallery). The name has a small ink dot. The bubble is `--surface`, indented 28 px from the inline-end edge (56 px in
 * a container at least 33.75rem wide, `@post:`) with its 6 px tail corner at block-end / inline-start, so it mirrors
 * in Hebrew. With a model name the block is a group labelled by it; it is not a landmark.
 */
export function OutputBubble({ model, children, className }: OutputBubbleProps) {
  const nameId = useId()
  return (
    <div
      data-slot="output-bubble"
      {...(model ? { role: 'group', 'aria-labelledby': nameId } : {})}
      className={cn('mt-2 flex flex-col', className)}
    >
      {model ? (
        <div className="flex h-[22px] items-center gap-[7px] text-meta font-semibold text-muted">
          <span aria-hidden className="size-3.5 shrink-0 rounded-pill bg-ink" />
          <span id={nameId} dir="auto" className="min-w-0 truncate">
            {model}
          </span>
        </div>
      ) : null}
      <div
        dir="auto"
        className="mt-1 me-7 rounded-bubble rounded-es-tail bg-surface px-3.5 py-2.5 text-small break-words @post:me-14 @post:px-4 @post:text-base"
      >
        {children}
      </div>
    </div>
  )
}
