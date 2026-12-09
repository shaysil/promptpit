import { useRef, useState, type FormEvent, type KeyboardEvent, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { charCount, LIMITS } from '@shared/domain/limits.ts'
import { useBreakpoint } from '@/app/useBreakpoint'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { DataError, useCurrentUser, useData } from '@/data'

/** The counter shows from here (the limit is LIMITS.comment). */
const COUNTER_FROM = 1800

interface CommentComposerProps {
  postId: string
  /** Held by the page, so what was typed survives going offline. */
  value: string
  onChange(value: string): void
  fieldRef?: Ref<HTMLTextAreaElement>
}

function errorKey(error: unknown) {
  const code = error instanceof DataError ? error.code : undefined
  if (code === 'rate_limited') return 'comments.rateLimited'
  return code === 'offline' ? 'auth.error.offline' : 'common.actionFailed'
}

/** The comment field. From 640 px Enter sends (Shift+Enter breaks the line); a failed send keeps the text. */
export function CommentComposer({ postId, value, onChange, fieldRef }: CommentComposerProps) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const phone = useBreakpoint() === 'phone'
  const [sending, setSending] = useState(false)
  // Set at once, before React re-renders: a double click or double Enter sends one comment.
  const inFlight = useRef(false)
  const [failure, setFailure] = useState<ReturnType<typeof errorKey>>()
  const length = charCount(value)
  const tooLong = length > LIMITS.comment
  const ready = Boolean(me) && value.trim().length > 0 && !tooLong && !sending

  async function send(event?: FormEvent) {
    event?.preventDefault()
    if (!ready || inFlight.current) return
    inFlight.current = true
    setSending(true)
    setFailure(undefined)
    try {
      await data.comments.add(me!.id, postId, value.trim())
      onChange('')
    } catch (error) {
      setFailure(errorKey(error))
    }
    inFlight.current = false
    setSending(false)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (phone || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void send()
  }

  return (
    <form onSubmit={(event) => void send(event)} className="flex flex-col gap-1">
      <div className="flex items-end gap-2">
        <Textarea
          ref={fieldRef}
          dir="auto"
          rows={1}
          value={value}
          // Read-only, not disabled, while sending: focus stays in the field.
          readOnly={sending}
          aria-busy={sending || undefined}
          aria-invalid={tooLong || undefined}
          aria-label={t('comments.field')}
          placeholder={t('comments.field')}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1"
        />
        {/* Secondary: the card's one primary action may be Open live app. */}
        <Button type="submit" variant="secondary" disabled={!ready}>
          {t('comments.send')}
        </Button>
      </div>
      {length >= COUNTER_FROM ? (
        <p className={tooLong ? 'm-0 text-meta text-danger' : 'm-0 text-meta text-muted'}>
          <bdi dir="ltr">
            {length} / {LIMITS.comment}
          </bdi>
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t(failure)}
        </p>
      ) : null}
    </form>
  )
}
