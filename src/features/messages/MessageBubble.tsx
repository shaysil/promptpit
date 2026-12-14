import { useState } from 'react'
import { EllipsisIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PostImageView } from '@shared/domain/types.ts'
import { canEdit } from '@shared/rules/chat.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { MentionText } from '@/components/mentions/MentionText'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DataError, useData, type ThreadMessage } from '@/data'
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
  /** The author's name above the bubble (someone else's, first of a run, in a group). */
  authorName?: string
  /** First of a run by one sender: a little more space above it. */
  first: boolean
  /** The members the edit field's picker offers. */
  candidates: readonly User[]
  /** The time now (ms): the 15-minute edit window is judged against it. */
  now: number
  /** Landed on from a `#m-<id>` link. */
  highlighted?: boolean
  /** Opens the image viewer at an image (not for a send that is still waiting). */
  onOpenImage?: (index: number) => void
}

/**
 * One message (RC-spec §4). Own messages are `--brand-soft` bubbles at the inline-end, others' are `--surface` at the
 * inline-start. The direction of the text comes from the letter-counting rule (never from the first letter), code is always
 * left to right. The time shows on hover or keyboard focus (desktop) and on a tap (phones); "edited" always shows. A message
 * that is still waiting says "Sending…"; a failed one says "Not sent" with Retry and Delete. A deleted message is a muted line.
 * The row carries `id="m-<id>"`, the target of the `#m-<id>` links of mention alerts.
 */
export function MessageBubble({ message, own, authorName, first, candidates, now, highlighted = false, onOpenImage }: MessageBubbleProps) {
  const { t, i18n } = useTranslation()
  const { chat } = useData()
  const uiDir = useUiDir()
  const reduced = useReducedMotion()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [timeShown, setTimeShown] = useState(false)

  const deleted = message.deletedAt !== undefined
  const pending = message.pending
  const editable = own && !deleted && !pending && (message.body !== undefined || message.code !== undefined) && canEdit(message, message.authorId ?? '', now) === null
  const removable = own && !deleted && !pending
  const body = message.body
  const bodyDir = body ? textDirection(body, uiDir) : uiDir
  const time = new Intl.DateTimeFormat(i18n.language, { hour: 'numeric', minute: '2-digit' }).format(new Date(message.createdAt))
  const images: PostImageView[] = message.images.map((image) => ({ ...image, thumbReady: false }))

  async function remove() {
    try {
      await chat.remove(message.id)
    } catch (error) {
      toast.error(t(error instanceof DataError && error.code === 'offline' ? 'auth.error.offline' : 'chat.thread.deleteFailed'))
      throw error
    }
  }

  return (
    <li
      id={`m-${message.id}`}
      data-slot="message"
      data-own={own || undefined}
      data-highlighted={highlighted || undefined}
      data-pending={pending}
      className={cn('flex min-w-0 scroll-mt-4 flex-col', own ? 'items-end' : 'items-start', first ? 'mt-3' : 'mt-0.5')}
    >
      {authorName ? (
        <span dir={textDirection(authorName, uiDir)} className="max-w-full truncate px-3 pb-0.5 text-small font-semibold text-muted">
          {authorName}
        </span>
      ) : null}
      <div className={'group/bubble flex max-w-[92%] min-w-0 items-center gap-1 sm:max-w-[80%]'}>
        {(editable || removable) && !editing ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="shrink-0 text-muted" aria-label={t('chat.thread.options')} />}>
              <EllipsisIcon aria-hidden className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {editable ? (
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
          onClick={() => setTimeShown((on) => !on)}
          className={cn(
            'flex min-w-0 flex-col gap-1.5 rounded-panel px-3 py-2 text-ink',
            own ? 'bg-brand-soft' : 'bg-surface',
            pending === 'sending' && 'opacity-70',
            highlighted && 'ring-2 ring-brand-mark',
            !reduced && 'transition-shadow duration-500',
          )}
        >
          {deleted ? (
            <p dir={uiDir} className="m-0 text-body text-muted italic">
              {t('chat.thread.deleted')}
            </p>
          ) : editing ? (
            <MessageEditor message={message} candidates={candidates} onClose={() => setEditing(false)} />
          ) : (
            <>
              {body ? (
                <p dir={bodyDir} className="m-0 text-body break-words whitespace-pre-wrap">
                  <MentionText text={body} links />
                </p>
              ) : null}
              {images.length > 0 ? (
                <div className="w-[280px] max-w-full">
                  <ImageGrid images={images} author={{ displayName: authorName ?? '' }} onOpen={pending ? undefined : onOpenImage} />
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
                  className={cn(!timeShown && 'sr-only group-focus-within/bubble:not-sr-only group-hover/bubble:not-sr-only')}
                >
                  {time}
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
      />
    </li>
  )
}
