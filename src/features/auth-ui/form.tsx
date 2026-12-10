import { Eye, EyeOff } from 'lucide-react'
import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { AuthErrorKey } from './auth-error'

/**
 * Which control a message is about. `errorId` goes on FormError; `on` returns it for a failing control: one named by
 * the message, or an empty one when the message asks for what is missing.
 */
export function useFieldErrors(error: AuthErrorKey | undefined) {
  const errorId = useId()
  const on = (empty: boolean, ...about: AuthErrorKey[]) =>
    error && (about.includes(error) || (empty && (error === 'auth.error.missing' || error === 'auth.error.inviteMissing')))
      ? errorId
      : undefined
  return { errorId, on }
}

/** A labelled control with an optional hint under it. `children` gets the attributes to put on the control. */
export function Labelled({
  label,
  hint,
  errorId,
  children,
}: {
  label: string
  hint?: ReactNode
  /** Set when this control is the failing one: the id of the message about it. */
  errorId?: string
  children: (ids: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined }) => ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-label">
        {label}
      </label>
      {children({
        id,
        'aria-describedby': [hint ? hintId : undefined, errorId].filter(Boolean).join(' ') || undefined,
        'aria-invalid': errorId ? true : undefined,
      })}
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
  errorId,
  value,
  onValue,
  dir = 'auto',
  ...props
}: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  label: string
  hint?: ReactNode
  errorId?: string
  value: string
  onValue: (value: string) => void
}) {
  return (
    <Labelled label={label} hint={hint} errorId={errorId}>
      {(ids) => <Input {...props} {...ids} dir={dir} value={value} onChange={(e) => onValue(e.target.value)} />}
    </Labelled>
  )
}

/**
 * A password field with a show/hide button inside it at its end (SPEC §6.2, SIGN-IN.md §3): 44 px, named for what a press
 * does next ("Show password" / "Hide password") and so with no `aria-pressed` (owner decision 2026-12-10, WAI-ARIA APG).
 * The field is left to right in both languages, and so is the box around it: the button's `end` and the field's room
 * for it (`pe-13`) are then the same side, the right, also in Hebrew. The button is `type="button"`, so pressing it
 * never sends the form, and the focus stays on it.
 */
export function PasswordField({
  label,
  hint,
  errorId,
  value,
  onValue,
  autoComplete,
}: {
  label: string
  hint?: ReactNode
  errorId?: string
  value: string
  onValue: (value: string) => void
  autoComplete: 'current-password' | 'new-password'
}) {
  const { t } = useTranslation()
  const [shown, setShown] = useState(false)
  const Icon = shown ? EyeOff : Eye
  return (
    <Labelled label={label} hint={hint} errorId={errorId}>
      {(ids) => (
        <div dir="ltr" className="relative">
          <Input
            {...ids}
            type={shown ? 'text' : 'password'}
            dir="ltr"
            autoComplete={autoComplete}
            autoCapitalize="none"
            spellCheck={false}
            value={value}
            onChange={(e) => onValue(e.target.value)}
            className="pe-13"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-controls={ids.id}
            aria-label={t(shown ? 'auth.hidePassword' : 'auth.showPassword')}
            onClick={() => setShown(!shown)}
            className="absolute end-0.5 top-0.5 rounded-panel text-muted-foreground"
          >
            <Icon className="size-5" />
          </Button>
        </div>
      )}
    </Labelled>
  )
}

/**
 * The form's own button. While `pending` it is held with `aria-disabled`, not `disabled`, so the focus stays on it when
 * the press is refused. Held, it also stops Enter in a field from submitting.
 */
export function SubmitButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <Button
      type="submit"
      size="lg"
      disabled={pending}
      focusableWhenDisabled
      className="aria-disabled:opacity-50 aria-disabled:hover:bg-brand"
    >
      {children}
    </Button>
  )
}

/**
 * Always mounted, so a message that arrives is announced; empty it is out of sight and out of the layout, but not out
 * of the accessibility tree. `children` stands in for the plain text of the message.
 */
export function FormError({
  id,
  message,
  children,
}: {
  id?: string
  message: AuthErrorKey | undefined
  children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div id={id} role="alert" className="text-meta text-danger empty:sr-only">
      {children ?? (message ? t(message) : null)}
    </div>
  )
}
