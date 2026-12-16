import { memo, useEffect, useRef, useState, type MouseEvent } from 'react'
import { EllipsisIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PostImageView } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { MentionText } from '@/components/mentions/MentionText'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DataError, useData } from '@/data'
import { type ThreadMessage } from '@/data/chat-hooks'
import type { User } from '@/data/types'
import { ImageGrid } from '@/features/post-card/ImageGrid'
import { toast } from '@/lib/toast'
import { useReducedMotion } from '@/lib/useReducedMotion'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { CodeBlockView } from './CodeBlockView'
import { MessageEditor } from './MessageEditor'
import { SharedPostCard } from './SharedPostCard'

interface MessageBubbleProps {
  message: ThreadMessage
  /** Written by the signed-in person: a `--brand-soft` bubble at the inline-end, with Edit and Delete. */
  own: boolean
  /** The author's name: read out before the text ("You" for my own), and the image descriptions name them. */
  author: string
  /** Show the author's name above the bubble (someone else's, first of a run, in a group). */
  showName: boolean
  /** First of a run by one sender: a little more space above it. */
  first: boolean
  /** The members the edit field's picker offers. */
  candidates: readonly User[]
  /** My message, with text or code, still inside the 15-minute edit window (the list decides, so only a bubble whose window closed re-renders). */
  editable: boolean
  /** Landed on from a `#m-<id>` link. */
  highlighted?: boolean
  /** Opens the image viewer at an image (not for a send that is still waiting). Keep it stable: the bubble is memoized. */
  onOpenImage?: (messageId: string, index: number) => void
}

const timeFormats = new Map<string, Intl.DateTimeFormat>()
function formatTime(iso: string, lang: string): string {
  let format = timeFormats.get(lang)
  if (!format) timeFormats.set(lang, (format = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' })))
  return format.format(new Date(iso))
}

/**
 * One message (RC-spec §4). Own messages are `--brand-soft` bubbles at the inline-end, others' are `--surface` at the
 * inline-start. The direction of the text comes from the letter-counting rule (never from the first letter), code is always
 * left to right. The time shows on hover, keyboard focus (desktop) and on a tap (phones); "edited" always shows. A message
 * that is still waiting says "Sending…"; a failed one says "Not sent" with Retry and Delete. A deleted message is a muted line.
 * The row carries `id="m-<id>"`, the target of the `#m-<id>` links of mention alerts, and takes focus after a delete.
 */
export const MessageBubble = memo(function MessageBubble({
  message,
  own,
  author,
  showName,
  first,
  candidates,
  editable,
  highlighted = false,
  onOpenImage,
}: MessageBubbleProps) {
  const { t, i18n } = useTranslation()
  const { chat } = useData()
  const uiDir = useUiDir()
  const reduced = useReducedMotion()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [timeShown, setTimeShown] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const removed = useRef(false)

  // After Save, Cancel or Escape the editor is gone: focus goes back to the options button (or the row, if that is gone too).
  useEffect(() => {
    if (editing || !refocus.current) return
    refocus.current = false
    ;(trigger.current ?? row.current)?.focus()
  }, [editing])

  // After a confirmed Delete the options button is gone with the message's actions: the row takes the focus, once the dialog
  // (and the menu that opened it) have given theirs back.
  useEffect(() => {
    if (confirming || !removed.current) return
    removed.current = false
    const timer = setTimeout(() => row.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [confirming])

  const deleted = message.deletedAt !== undefined
  const pending = message.pending
  const canEditNow = editable && !deleted && !pending
  const removable = own && !deleted && !pending
  const body = message.body
  const bodyDir = body ? textDirection(body, uiDir) : uiDir
  const images: PostImageView[] = message.images.map((image) => ({ ...image, thumbReady: false }))

  async function remove() {
    try {
      await chat.remove(message.id)
      removed.current = true
    } catch (error) {
      // The dialog says "Something went wrong" for any failure; being offline also gets its own toast.
      if (error instanceof DataError && error.code === 'offline') toast.error(t('auth.error.offline'))
      throw error
    }
  }

  function toggleTime(event: MouseEvent) {
    // A tap on a link or a button does its own thing.
    if ((event.target as Element).closest('a, button')) return
    setTimeShown((on) => !on)
  }

  return (
    <li
      ref={row}
      id={`m-${message.id}`}
      tabIndex={-1}
      data-slot="message"
      data-own={own || undefined}
      data-highlighted={highlighted || undefined}
      data-pending={pending}
      className={cn('group/message flex min-w-0 scroll-mt-4 flex-col outline-none', own ? 'items-end' : 'items-start', first ? 'mt-3' : 'mt-0.5')}
    >
      {showName ? (
        <span aria-hidden dir={textDirection(author, uiDir)} className="max-w-full truncate px-3 pb-0.5 text-small font-semibold text-muted">
          {author}
        </span>
      ) : null}
      <div className="group/bubble flex max-w-[92%] min-w-0 items-center gap-1 sm:max-w-[80%]">
        {(canEditNow || removable) && !editing ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button ref={trigger} variant="ghost" size="icon" className="shrink-0 text-muted" aria-label={t('chat.thread.options')} />}>
              <EllipsisIcon aria-hidden className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {canEditNow ? (
                <DropdownMenuItem className="min-h-11" onClick={() => setEditing(true)}>
                  <PencilIcon aria-hidden />
                  {t('chat.thread.edit')}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem className="min-h-11 text-danger" onClick={() => setConfirming(true)}>
                <Trash2Icon aria-hidden />
                {t('chat.thread.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <div
          data-slot="bubble"
          onClick={toggleTime}
          className={cn(
            'flex min-w-0 flex-col gap-1.5 rounded-panel px-3 py-2 text-ink',
            own ? 'bg-brand-soft' : 'bg-surface',
            pending === 'sending' && 'opacity-70',
            highlighted && 'ring-2 ring-brand-mark',
            !reduced && 'transition-shadow duration-500',
          )}
        >
          {/* Who wrote it, for a reader that goes through the log: "You" for my own, else the name. */}
          <span className="sr-only">{own ? t('chat.thread.you') : author}: </span>
          {deleted ? (
            <p dir={uiDir} className="m-0 text-body text-muted italic">
              {t('chat.thread.deleted')}
            </p>
          ) : editing ? (
            <MessageEditor
              message={message}
              candidates={candidates}
              onClose={() => {
                refocus.current = true
                setEditing(false)
              }}
            />
          ) : (
            <>
              {body ? (
                <p dir={bodyDir} className="m-0 text-body break-words whitespace-pre-wrap">
                  <MentionText text={body} links />
                </p>
              ) : null}
              {images.length > 0 ? (
                <div className="w-[280px] max-w-full">
                  <ImageGrid
                    images={images}
                    author={{ displayName: author }}
                    onOpen={pending || !onOpenImage ? undefined : (index) => onOpenImage(message.id, index)}
                  />
                </div>
              ) : null}
              {message.code ? <CodeBlockView code={message.code} /> : null}
              {message.sharedPost || message.pendingSharedPostId ? <SharedPostCard post={message.sharedPost} pending={!message.sharedPost} /> : null}
            </>
          )}
          {!editing ? (
            <div className="flex flex-wrap items-center justify-end gap-x-2 text-small text-muted">
              {message.editedAt && !deleted ? <span>{t('chat.thread.edited')}</span> : null}
              {pending === 'sending' ? <span>{t('chat.thread.sending')}</span> : null}
              {pending === 'failed' ? (
                <>
                  <span role="alert">{t('chat.thread.notSent')}</span>
                  <button type="button" onClick={() => void chat.retry(message.clientId).catch(() => {})} className="min-h-11 rounded-pill px-2 text-label text-brand-text hover:underline">
                    {t('chat.thread.retry')}
                  </button>
                  <button type="button" onClick={() => chat.discard(message.clientId)} className="min-h-11 rounded-pill px-2 text-label text-danger hover:underline">
                    {t('chat.thread.delete')}
                  </button>
                </>
              ) : null}
              {pending ? null : (
                <time
                  dateTime={message.createdAt}
                  className={cn(!timeShown && 'sr-only group-focus/message:not-sr-only group-focus-within/bubble:not-sr-only group-hover/bubble:not-sr-only')}
                >
                  {formatTime(message.createdAt, i18n.language)}
                </time>
              )}
            </div>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('chat.thread.deleteTitle')}
        body={t('chat.thread.deleteBody')}
        confirmLabel={t('chat.thread.delete')}
        tone="danger"
        onConfirm={remove}
        finalFocus={() => row.current}
      />
    </li>
  )
})
