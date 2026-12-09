import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface FieldProps {
  label: string
  /** The message that says how to fix the field, already translated. */
  error?: string
  /** Quiet help under the field (a limit, an example). */
  hint?: string
  /** Shown at the end of the label row (a character count). */
  aside?: ReactNode
  className?: string
  children(props: { id: string; 'aria-invalid': true | undefined; 'aria-describedby': string | undefined }): ReactNode
}

/** A labelled field with its message next to it (SPEC §6.4.2). The control receives the ids that tie them together. */
export function Field({ label, error, hint, aside, className, children }: FieldProps) {
  const id = useId()
  const messageId = `${id}-message`
  const message = error ?? hint
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-label text-ink">
          {label}
        </label>
        {aside}
      </div>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': message ? messageId : undefined })}
      {message ? (
        <p id={messageId} className={cn('m-0 text-meta', error ? 'text-danger' : 'text-muted')}>
          {message}
        </p>
      ) : null}
    </div>
  )
}

/** "1,200 / 5,000", always left to right, red past the limit. */
export function Counter({ count, max, className }: { count: number; max: number; className?: string }) {
  return (
    <span className={cn('text-small', count > max ? 'font-semibold text-danger' : 'text-muted', className)}>
      <bdi dir="ltr">
        {count} / {max}
      </bdi>
    </span>
  )
}
