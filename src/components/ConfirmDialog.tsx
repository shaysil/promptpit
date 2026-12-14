import { useRef, useState, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface ConfirmDialogProps {
  open: boolean
  title: string
  body?: string
  confirmLabel: string
  tone?: 'danger' | 'default'
  onConfirm(): void | Promise<void>
  onOpenChange(open: boolean): void
  /** The inline line shown when `onConfirm` fails, from the error (default: "Something went wrong"). */
  errorText?(error: unknown): string
  /** Where focus goes on close, for a caller whose trigger is gone by then. */
  finalFocus?: ComponentProps<typeof DialogContent>['finalFocus']
}

/**
 * Confirm/cancel dialog (SPEC §7.4, §10.1). Focus starts on Cancel so a stray Enter never
 * confirms a destructive action; the dialog traps focus and returns it on close. The dialog
 * closes after `onConfirm` settles; if it throws or rejects, the dialog stays open and shows an
 * inline error so the person can retry or cancel. While pending the buttons are `aria-disabled`
 * (not `disabled`) so focus stays put, and Escape / outside clicks are ignored.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  tone = 'default',
  onConfirm,
  onOpenChange,
  errorText,
  finalFocus,
}: ConfirmDialogProps) {
  const { t } = useTranslation()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  // Forget a previous failure when the dialog closes (state adjusted during render, not in an effect).
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (!open) setFailed(null)
  }

  async function handleConfirm() {
    if (pending) return
    setPending(true)
    setFailed(null)
    try {
      await onConfirm()
    } catch (error) {
      setFailed(errorText?.(error) ?? t('common.actionFailed'))
      setPending(false)
      return
    }
    setPending(false)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent showCloseButton={false} initialFocus={cancelRef} finalFocus={finalFocus} aria-busy={pending || undefined}>
        <DialogHeader>
          <DialogTitle dir="auto">{title}</DialogTitle>
          {body ? <DialogDescription dir="auto">{body}</DialogDescription> : null}
        </DialogHeader>
        {failed !== null ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {failed}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            ref={cancelRef}
            variant="secondary"
            aria-disabled={pending || undefined}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={() => !pending && onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant={tone === 'danger' ? 'destructive' : 'primary'}
            aria-disabled={pending || undefined}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={handleConfirm}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
