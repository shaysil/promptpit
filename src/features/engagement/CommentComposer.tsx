import { useRef, useState, type FormEvent, type KeyboardEvent, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { useBreakpoint } from '@/app/useBreakpoint'
import { useHandleOf } from '@/components/mentions/useMentionState'
import { Button } from '@/components/ui/button'
import { useCurrentUser, useData } from '@/data'
import { CommentCounter, CommentField } from './CommentField'
import { commentErrorKey, commentLength } from './commentText'

interface CommentComposerProps {
  postId: string
  /** Held by the page, so what was typed survives going offline. */
  value: string
  onChange(value: string): void
  fieldRef?: Ref<HTMLTextAreaElement>
}

/** The comment field. From 640 px Enter sends (Shift+Enter breaks the line); a failed send keeps the text. */
export function CommentComposer({ postId, value, onChange, fieldRef }: CommentComposerProps) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const handleOf = useHandleOf()
  const phone = useBreakpoint() === 'phone'
  const [sending, setSending] = useState(false)
  // Set at once, before React re-renders: a double click or double Enter sends one comment.
  const inFlight = useRef(false)
  const [failure, setFailure] = useState<ReturnType<typeof commentErrorKey>>()
  const ready = Boolean(me) && value.trim().length > 0 && !commentLength(value, handleOf).tooLong && !sending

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
      setFailure(commentErrorKey(error))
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
        <CommentField
          ref={fieldRef}
          value={value}
          onChange={onChange}
          sending={sending}
          aria-label={t('comments.field')}
          placeholder={t('comments.field')}
          onKeyDown={onKeyDown}
        />
        {/* Secondary: the card's one primary action may be Open live app. */}
        <Button type="submit" variant="secondary" disabled={!ready}>
          {t('comments.send')}
        </Button>
      </div>
      <CommentCounter value={value} />
      {failure ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t(failure)}
        </p>
      ) : null}
    </form>
  )
}
