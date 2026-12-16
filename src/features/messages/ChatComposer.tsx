import { useCallback, useEffect, useId, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { CodeIcon, ImagePlusIcon, SendHorizontalIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { charCount } from '@shared/domain/limits.ts'
import type { MessageImageView } from '@shared/domain/types.ts'
import { CHAT_LIMITS } from '@shared/rules/chat.ts'
import { MEDIA_LIMITS } from '@shared/rules/media.ts'
import { displayLength } from '@shared/rules/mentions.ts'
import { useBreakpoint } from '@/app/useBreakpoint'
import { MentionInput } from '@/components/mentions/MentionInput'
import { useHandleOf } from '@/components/mentions/mention-people'
import { composingKey } from '@/components/mentions/useMentionState'
import { Button } from '@/components/ui/button'
import { useData, useOnline, type ChatDraft, type ChatSendInput, type SendTarget, type User } from '@/data'
import { Counter } from '@/features/composer/fields/Field'
import { IMAGE_ACCEPT } from '@/features/composer/fields/ImagesField'
import { useImages } from '@/features/composer/useImages'
import type { ComposerImage } from '@/features/composer/validate'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { CodeBlockField, type CodeDraft } from './CodeBlockField'
import { ComposerImages } from './ComposerImages'

/** A draft is written this long after the last change. */
const DRAFT_DELAY_MS = 400
/** Shows the character count from this share of the limit. */
const COUNT_FROM = 0.8

/** For a picture of a draft saved before drafts kept the size (the bubble shows the true size once delivered). */
const RESTORED_SIZE = { width: 1200, height: 900, mime: 'image/webp' } as const

/** The key of a thread's draft: its conversation, or the friend a first message goes to (RC-spec §4, `DraftsRepo`). */
const threadKeyOf = (target: SendTarget): string => ('conversationId' in target ? target.conversationId : `to:${target.userId}`)

const fromDraft = (image: NonNullable<ChatDraft['images']>[number], index: number): ComposerImage => ({
  key: `draft-${index}-${image.mediaId}`,
  status: 'ready',
  progress: 1,
  mediaId: image.mediaId,
  alt: '',
  width: image.width ?? RESTORED_SIZE.width,
  height: image.height ?? RESTORED_SIZE.height,
  mime: image.mime ?? RESTORED_SIZE.mime,
})

const imageFiles = (list: FileList | null | undefined) => Array.from(list ?? []).filter((file) => file.type.startsWith('image/'))
const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files')

export interface ChatComposerProps {
  /** Where a message goes: this conversation, or the friend of a thread with no conversation yet. */
  target: SendTarget
  /** The people the mention picker offers: the active, unblocked members of the conversation. */
  candidates: readonly User[]
  /** The signed-in person: the draft is theirs. */
  me: User
  /** Put the cursor in the box when it opens (the first message of a direct chat moves the person to the new conversation). */
  autoFocus?: boolean
  /**
   * The key of a thread this one replaces (`to:<friend>` of a thread with no conversation yet): a draft left there, newer than
   * this thread's own, is taken over. The first message of a direct chat moves the person to the new conversation, and what
   * they typed after sending it is still in the old thread's draft.
   */
  draftFrom?: string
}

/**
 * The composer of a chat thread (RC-spec §4, §8): a mention input limited to the conversation's members, Add images (1 to 4,
 * off while offline), Code block (one, with a label) and Send. On a wide screen Enter sends and Shift+Enter adds a line; on a
 * phone Enter adds a line and Send sends. A send goes to the queue at once: the message shows in the thread as "Sending…", so
 * the box empties and the person can write the next one. The draft is kept for this thread on this device.
 */
export function ChatComposer({ target, candidates, me, autoFocus = false, draftFrom }: ChatComposerProps) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  useEffect(() => {
    tRef.current = t
  })
  const { chat, drafts } = useData()
  const online = useOnline()
  const phone = useBreakpoint() === 'phone'
  const handleOf = useHandleOf()
  const hintId = useId()
  const threadKey = threadKeyOf(target)

  const [body, setBody] = useState('')
  const [code, setCode] = useState<CodeDraft | null>(null)
  const field = useRef<HTMLTextAreaElement | null>(null)
  const codeField = useRef<HTMLTextAreaElement | null>(null)
  const codeButton = useRef<HTMLButtonElement | null>(null)
  const picker = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    if (autoFocus) field.current?.focus()
  }, [autoFocus])

  // The draft: written shortly after a change, and at once when the thread closes. `edited` says the person has typed, so a
  // draft that is read late never replaces it.
  const edited = useRef(false)
  const dirty = useRef(false)
  const latest = useRef<{ body: string; code: CodeDraft | null; images: ComposerImage[] }>({ body: '', code: null, images: [] })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const writeDraft = useCallback(async () => {
    clearTimeout(timer.current)
    if (!dirty.current) return
    dirty.current = false
    const { body: text, code: block, images: list } = latest.current
    const ids = list.flatMap((image) =>
      image.status === 'ready' && image.mediaId
        ? [{ mediaId: image.mediaId, ...(image.width ? { width: image.width } : {}), ...(image.height ? { height: image.height } : {}), ...(image.mime ? { mime: image.mime } : {}) }]
        : [],
    )
    try {
      if (text.trim() === '' && !block?.text && ids.length === 0) {
        await drafts.clearChat(me.id, threadKey)
        return
      }
      const draft: ChatDraft = {
        body: text,
        ...(block ? { code: { text: block.text, ...(block.label ? { label: block.label } : {}) } } : {}),
        ...(ids.length > 0 ? { images: ids } : {}),
        savedAt: new Date().toISOString(),
      }
      await drafts.saveChat(me.id, threadKey, draft)
    } catch {
      // A full device or a refused draft: the message itself is not lost, only its copy for next time.
    }
  }, [drafts, me.id, threadKey])
  const schedule = useCallback(() => {
    edited.current = true
    dirty.current = true
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void writeDraft(), DRAFT_DELAY_MS)
  }, [writeDraft])

  const imgs = useImages({ kind: 'message', onChange: schedule })
  const { replace } = imgs
  const images = imgs.images
  useEffect(() => {
    latest.current = { body, code, images }
  })

  useEffect(() => {
    let live = true
    const read = async () => {
      if (draftFrom) {
        const moved = await drafts.getChat(me.id, draftFrom)
        if (moved) {
          const there = await drafts.getChat(me.id, threadKey)
          if (!there || there.savedAt < moved.savedAt) await drafts.saveChat(me.id, threadKey, moved).catch(() => undefined)
          await drafts.clearChat(me.id, draftFrom)
        }
      }
      return drafts.restoreChat(me.id, threadKey)
    }
    void read().then(
      ({ draft, expired }) => {
        if (!live || !draft || edited.current) return
        setBody(draft.body)
        setCode(draft.code ? { text: draft.code.text, label: draft.code.label ?? '' } : null)
        replace((draft.images ?? []).map(fromDraft))
        if (expired) toast(tRef.current('composer.images.expired'))
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [drafts, me.id, threadKey, draftFrom, replace])
  useEffect(
    () => () => {
      void writeDraft()
    },
    [writeDraft],
  )

  const bodyLength = displayLength(body, handleOf)
  const bodyTooLong = bodyLength > CHAT_LIMITS.bodyMax
  const codeTooLong = charCount(code?.text ?? '') > CHAT_LIMITS.codeMax
  const preparing = images.some((image) => image.status !== 'ready')
  const ready = images.filter((image) => image.status === 'ready' && image.mediaId)
  const hasContent = body.trim() !== '' || (code?.text.trim() ?? '') !== '' || ready.length > 0
  const canSend = hasContent && !bodyTooLong && !codeTooLong && !preparing
  const full = images.length >= MEDIA_LIMITS.maxImages

  function onBody(next: string) {
    setBody(next)
    schedule()
    // The layer sends it at most every 3 s. A thread with no conversation yet has nobody to tell.
    if (next.trim() !== '' && 'conversationId' in target) chat.typing(target.conversationId)
  }

  function onCode(next: CodeDraft) {
    setCode(next)
    schedule()
  }

  function submit(event?: FormEvent) {
    event?.preventDefault()
    if (!canSend) return
    const text = body.trim()
    const block = code && code.text.trim() !== '' ? code : null
    const views: MessageImageView[] = ready.map((image) => ({
      mediaId: image.mediaId!,
      width: image.width ?? RESTORED_SIZE.width,
      height: image.height ?? RESTORED_SIZE.height,
      mime: image.mime ?? RESTORED_SIZE.mime,
    }))
    const input: ChatSendInput = {
      ...(text ? { body: text } : {}),
      ...(block ? { code: { text: block.text, ...(block.label.trim() ? { label: block.label.trim() } : {}) } } : {}),
      ...(views.length > 0 ? { images: views } : {}),
    }
    // The queue shows the message as "Sending…" or "Not sent"; the answer is not needed here.
    void chat.send(target, input).catch(() => undefined)
    setBody('')
    setCode(null)
    imgs.reset()
    latest.current = { body: '', code: null, images: [] }
    dirty.current = true
    void writeDraft()
    field.current?.focus()
  }

  // Paste (Ctrl/Cmd+V) and drop of image files work anywhere in the composer, as in the post composer (IM-spec §1). Offline nothing
  // is added (the images could not upload), but a dropped file is still kept from the browser, which would leave the page with it.
  function paste(event: ClipboardEvent) {
    if (!online) return
    // Copied cells and rich text carry an image of themselves beside their text: in a field the text is what is pasted.
    const inField = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
    if (inField && event.clipboardData.getData('text/plain') !== '') return
    const files = imageFiles(event.clipboardData.files)
    if (files.length === 0) return
    event.preventDefault()
    if (full) return imgs.notifyFull()
    imgs.add(files)
  }
  function drop(event: DragEvent) {
    if (!hasFiles(event)) return
    event.preventDefault()
    setDragging(false)
    if (!online) return
    const files = imageFiles(event.dataTransfer.files)
    if (files.length === 0) return
    if (full) return imgs.notifyFull()
    imgs.add(files)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
    // A phone keeps Enter for a new line; an IME that is composing uses Enter for its own choice.
    if (phone || composingKey(event)) return
    event.preventDefault()
    submit()
  }

  const waiting = preparing && images.some((image) => image.status !== 'failed')
  const showCount = bodyLength >= CHAT_LIMITS.bodyMax * COUNT_FROM
  const notes = bodyTooLong || !online || waiting || imgs.limitHit || showCount

  return (
    <form
      data-slot="chat-composer"
      onSubmit={submit}
      onPaste={paste}
      onDragOver={(event) => {
        if (!hasFiles(event)) return
        event.preventDefault()
        setDragging(online)
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDragging(false)}
      onDrop={drop}
      noValidate
      data-dragging={dragging || undefined}
      className="@container flex min-w-0 flex-col gap-2 border-t border-line bg-surface px-3 py-2.5 data-dragging:outline-2 data-dragging:-outline-offset-2 data-dragging:outline-dashed data-dragging:outline-brand-line"
    >
      <ComposerImages images={images} onRemove={imgs.remove} onRetry={imgs.retry} />
      {code ? (
        <CodeBlockField
          value={code}
          onChange={onCode}
          codeRef={codeField}
          onRemove={() => {
            setCode(null)
            schedule()
            codeButton.current?.focus()
          }}
          onLabelEnter={() => codeField.current?.focus()}
        />
      ) : null}
      <div data-slot="chat-composer-row" className="flex items-end gap-1">
        <MentionInput
          ref={field}
          value={body}
          onChange={onBody}
          candidates={candidates}
          maxLength={CHAT_LIMITS.bodyMax}
          rows={1}
          placeholder={t('chat.composer.placeholder')}
          aria-label={t('chat.composer.label')}
          aria-describedby={bodyTooLong ? hintId : undefined}
          enterKeyHint={phone ? 'enter' : 'send'}
          onKeyDown={onKeyDown}
          wrapperClassName="min-w-0 flex-1"
          className="max-h-40 overflow-y-auto"
        />
        <input
          ref={picker}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          tabIndex={-1}
          aria-hidden
          className="sr-only"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            // The same file can be picked again after it was removed.
            event.target.value = ''
            if (files.length > 0) imgs.add(files)
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('chat.composer.addImages')}
          title={online ? t('chat.composer.addImages') : t('chat.composer.imagesOffline')}
          disabled={!online}
          onClick={() => (full ? imgs.notifyFull() : picker.current?.click())}
        >
          <ImagePlusIcon aria-hidden className="size-5" />
        </Button>
        <Button
          ref={codeButton}
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('chat.composer.codeBlock')}
          aria-pressed={code !== null}
          onClick={() => {
            if (code) return codeField.current?.focus()
            setCode({ text: '', label: '' })
            schedule()
            // The new field is in the page after this render.
            setTimeout(() => codeField.current?.focus(), 0)
          }}
        >
          <CodeIcon aria-hidden className="size-5" />
        </Button>
        <Button
          type="submit"
          aria-disabled={!canSend || undefined}
          // In a narrow window (the 328 px dock, a phone) only the icon stays, so the box keeps the row; the name is still its name.
          className={cn('aria-disabled:pointer-events-none aria-disabled:opacity-50 @max-md:w-11 @max-md:px-0')}
        >
          <SendHorizontalIcon aria-hidden className="size-4 rtl:-scale-x-100" />
          <span className="@max-md:sr-only">{t('chat.composer.send')}</span>
        </Button>
      </div>
      {notes ? (
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          {bodyTooLong ? (
            <p id={hintId} role="alert" className="m-0 text-meta text-danger">
              {t('chat.composer.tooLong', { max: CHAT_LIMITS.bodyMax })}
            </p>
          ) : null}
          {!online ? <p className="m-0 text-meta text-muted">{t('chat.composer.imagesOffline')}</p> : null}
          {waiting ? <p className="m-0 text-meta text-muted">{t('chat.composer.imagesWaiting')}</p> : null}
          {imgs.limitHit ? (
            <p role="status" className="m-0 text-meta text-danger">
              {t('chat.composer.imagesMax', { max: MEDIA_LIMITS.maxImages })}
            </p>
          ) : null}
        </div>
        {showCount ? <Counter count={bodyLength} max={CHAT_LIMITS.bodyMax} /> : null}
      </div>
      ) : null}
    </form>
  )
}
