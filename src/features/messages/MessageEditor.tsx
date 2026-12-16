import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CHAT_LIMITS } from '@shared/rules/chat.ts'
import { displayLength } from '@shared/rules/mentions.ts'
import { MentionInput } from '@/components/mentions/MentionInput'
import { useHandleOf } from '@/components/mentions/mention-people'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { DataError, useData } from '@/data'
import { type ThreadMessage } from '@/data/chat-hooks'
import type { User } from '@/data/types'

/**
 * The text and code of one of my messages, edited in place (RC-spec §4; images cannot be edited). The text is a mention input
 * (the stored form, members only in the picker); the code is a plain left-to-right field. Save sends only what changed, and
 * an emptied text or code is removed (`''`). The server decides whether the 15 minutes are over; its answer is shown here.
 * Escape cancels. A message left with nothing in it is refused by the server and shows the error.
 */
export function MessageEditor({
  message,
  candidates,
  onClose,
}: {
  message: ThreadMessage
  candidates: readonly User[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { chat } = useData()
  const handleOf = useHandleOf()
  const [body, setBody] = useState(message.body ?? '')
  const [code, setCode] = useState(message.code?.text ?? '')
  const [failed, setFailed] = useState<'closed' | 'failed' | null>(null)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement | null>(null)
  useEffect(() => {
    const el = field.current
    el?.focus()
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [])

  const tooLong = displayLength(body, handleOf) > CHAT_LIMITS.bodyMax || code.length > CHAT_LIMITS.codeMax
  const patch = {
    ...(body.trim() !== (message.body ?? '') ? { body: body.trim() } : {}),
    ...(message.code && code !== message.code.text
      ? { code: { text: code.trim() === '' ? '' : code, ...(message.code.label ? { label: message.code.label } : {}) } }
      : {}),
  }
  const changed = Object.keys(patch).length > 0

  async function save(event?: FormEvent) {
    event?.preventDefault()
    if (busy || tooLong) return
    if (!changed) return onClose()
    setBusy(true)
    setFailed(null)
    try {
      await chat.edit(message.id, patch)
      onClose()
    } catch (error) {
      setFailed(error instanceof DataError && error.code === 'forbidden' && error.reason === 'edit_window' ? 'closed' : 'failed')
      setBusy(false)
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <form data-slot="message-editor" onSubmit={(event) => void save(event)} onKeyDown={onKeyDown} className="flex min-w-0 flex-col gap-2">
      <MentionInput
        ref={field}
        value={body}
        onChange={setBody}
        candidates={candidates}
        maxLength={CHAT_LIMITS.bodyMax}
        aria-label={t('chat.thread.editLabel')}
        readOnly={busy}
        rows={2}
        className="text-body"
      />
      {message.code ? (
        <Textarea
          dir="ltr"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          aria-label={t('chat.thread.editCodeLabel')}
          readOnly={busy}
          aria-invalid={code.length > CHAT_LIMITS.codeMax || undefined}
          className="font-mono text-code"
          rows={3}
        />
      ) : null}
      {failed ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t(failed === 'closed' ? 'chat.thread.editClosed' : 'chat.thread.editFailed')}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" aria-disabled={busy || tooLong || undefined} className="aria-disabled:pointer-events-none aria-disabled:opacity-50">
          {t('common.save')}
        </Button>
      </div>
    </form>
  )
}
