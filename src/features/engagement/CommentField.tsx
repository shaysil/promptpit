import { LIMITS } from '@shared/domain/limits.ts'
import { MentionInput, type MentionInputProps } from '@/components/mentions/MentionInput'
import { useHandleOf } from '@/components/mentions/useMentionState'
import { cn } from '@/lib/utils'
import { COUNTER_FROM, commentLength } from './commentText'

interface CommentFieldProps extends Omit<MentionInputProps, 'maxLength'> {
  /** Read-only, not disabled, while sending: focus stays in the field. */
  sending?: boolean
}

/**
 * The one comment input, for writing and for editing: a mention input (IM-spec §4), so `value` is the stored text. `dir="auto"`
 * while typing (SPEC §9); marked invalid past the limit.
 */
export function CommentField({ value, onChange, sending, wrapperClassName, ...props }: CommentFieldProps) {
  return (
    <MentionInput
      rows={1}
      value={value}
      onChange={onChange}
      maxLength={LIMITS.comment}
      readOnly={sending}
      aria-busy={sending || undefined}
      wrapperClassName={cn('flex-1', wrapperClassName)}
      {...props}
    />
  )
}

/** "1801 / 2000", from 1,800 characters; red past the limit. */
export function CommentCounter({ value }: { value: string }) {
  const { length, tooLong } = commentLength(value, useHandleOf())
  if (length < COUNTER_FROM) return null
  return (
    <p className={tooLong ? 'm-0 text-meta text-danger' : 'm-0 text-meta text-muted'}>
      <bdi dir="ltr">
        {length} / {LIMITS.comment}
      </bdi>
    </p>
  )
}
