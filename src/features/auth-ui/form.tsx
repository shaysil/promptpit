import { useId, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import type { AuthErrorKey } from './auth-error'

/** A labelled control with an optional hint under it. `children` gets the ids to put on the control. */
export function Labelled({
  label,
  hint,
  children,
}: {
  label: string
  hint?: ReactNode
  children: (ids: { id: string; 'aria-describedby': string | undefined }) => ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-label">
        {label}
      </label>
      {children({ id, 'aria-describedby': hint ? hintId : undefined })}
      {hint ? (
        <p id={hintId} className="text-meta text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

export function Field({
  label,
  hint,
  value,
  onValue,
  dir = 'auto',
  ...props
}: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  label: string
  hint?: ReactNode
  value: string
  onValue: (value: string) => void
}) {
  return (
    <Labelled label={label} hint={hint}>
      {(ids) => <Input {...props} {...ids} dir={dir} value={value} onChange={(e) => onValue(e.target.value)} />}
    </Labelled>
  )
}

export function FormError({ message }: { message: AuthErrorKey | undefined }) {
  const { t } = useTranslation()
  return (
    <div role="alert" className="text-meta text-danger empty:hidden">
      {message ? t(message) : null}
    </div>
  )
}
