import type { ComponentProps } from 'react'
import { LIMITS } from '@shared/domain/limits.ts'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { COUNTER_FROM, commentLength } from './commentText'

interface CommentFieldProps extends Omit<ComponentProps<typeof Textarea>, 'value' | 'onChange' | 'dir'> {
  value: string
  onChange(value: string): void
  /** Read-only, not disabled, while sending: focus stays in the field. */
  sending?: boolean
}

/**
 * The one comment input, for writing and for editing (it becomes the mention input later). `dir="auto"` while typing
 * (SPEC §9); marked invalid past the limit.
 */
export function CommentField({ value, onChange, sending, className, ...props }: CommentFieldProps) {
  return (
    <Textarea
      dir="auto"
      rows={1}
      value={value}
      readOnly={sending}
      aria-busy={sending || undefined}
      aria-invalid={commentLength(value).tooLong || undefined}
      onChange={(event) => onChange(event.target.value)}
      className={cn('min-w-0 flex-1', className)}
      {...props}
    />
  )
}

/** "1801 / 2000", from 1,800 characters; red past the limit. */
export function CommentCounter({ value }: { value: string }) {
  const { length, tooLong } = commentLength(value)
  if (length < COUNTER_FROM) return null
  return (
    <p className={tooLong ? 'm-0 text-meta text-danger' : 'm-0 text-meta text-muted'}>
      <bdi dir="ltr">
        {length} / {LIMITS.comment}
      </bdi>
    </p>
  )
}
