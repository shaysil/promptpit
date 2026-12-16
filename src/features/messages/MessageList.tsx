import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { canEdit } from '@shared/rules/chat.ts'
import { MENTION_TOKEN_RE } from '@shared/rules/mentions.ts'
import { Button } from '@/components/ui/button'
import type { ThreadMessage } from '@/data/chat-hooks'
import type { User } from '@/data/types'
import { useReducedMotion } from '@/lib/useReducedMotion'
import { useUiDir } from '@/lib/useUiDir'
import { MessageBubble } from './MessageBubble'
import { NewMessagesPill } from './NewMessagesPill'
import { ReceiptLine } from './ReceiptLine'
import { SystemLine } from './SystemLine'
import { buildRows, dayKind, type Receipt } from './thread-model'

/** Within this many px of the end the list counts as "at the bottom": new messages keep it pinned there. */
export const PIN_PX = 24
/** Within this many px of the top an older page is asked for. */
const NEAR_TOP_PX = 80
/** How long a message reached by a `#m-<id>` link stays marked. */
export const HIGHLIGHT_MS = 2500

export interface MessageListProps {
  /** Oldest first, the messages that wait last. */
  messages: readonly ThreadMessage[]
  me: string
  kind: 'direct' | 'group'
  /** Everyone who wrote in the thread, former members included, by id. */
  people: ReadonlyMap<string, User>
  /** The members the edit field's picker offers. */
  candidates: readonly User[]
  /** The time now (ms). */
  now: number
  hasMore: boolean
  loadOlder(): void
  loadingOlder: boolean
  loadOlderError: boolean
  receipt: Receipt | null
  /** A message id from a `#m-<id>` link: the list scrolls to it (loading older pages if need be) and marks it. */
  anchor?: string
  /** Called when the list is at the bottom or leaves it. */
  onPinnedChange?(pinned: boolean): void
  /** Opens the viewer on a message's images. */
  onOpenImage?(messageId: string, index: number): void
}

/** What a screen reader hears for a message that arrives: the text (mentions as `@`), or what kind of message it is. */
function summary(message: ThreadMessage, t: TFunction): string {
  if (message.system) return ''
  if (message.body) return message.body.replace(new RegExp(MENTION_TOKEN_RE.source, 'g'), '@').slice(0, 140)
  if (message.images.length > 0) return t('chat.preview.photo')
  if (message.code) return t('chat.preview.code')
  return t('chat.preview.sharedPost')
}

function dayLabel(iso: string, now: Date, t: TFunction, lang: string): string {
  const kind = dayKind(iso, now)
  if (kind === 'today') return t('chat.day.today')
  if (kind === 'yesterday') return t('chat.day.yesterday')
  const date = new Date(iso)
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }).format(date)
}

/**
 * The messages of a thread (RC-spec §4), in a scroll area of their own. Grouped by sender and by day. It opens at the bottom,
 * stays pinned there while new messages arrive, and when the person has scrolled up it never moves: a message from someone
 * else then shows the "New messages" pill. Scrolling to the top loads older messages and keeps what was in view where it was.
 * A `#m-<id>` anchor scrolls to that message and marks it (no smooth scroll under reduced motion).
 */
export function MessageList({
  messages,
  me,
  kind,
  people,
  candidates,
  now,
  hasMore,
  loadOlder,
  loadingOlder,
  loadOlderError,
  receipt,
  anchor,
  onPinnedChange,
  onOpenImage,
}: MessageListProps) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const reduced = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLOListElement>(null)
  // With a `#m-<id>` anchor the list does not start at the bottom: it is not "read to the end" until the person gets there.
  const pinned = useRef(!anchor)
  const seen = useRef<{ first?: string; last?: string; lastClient?: string } | null>(null)
  // The list's height as the last paint left it: read while rendering, before this update reaches the DOM.
  const heightBefore = useRef(0)
  heightBefore.current = box.current?.scrollHeight ?? 0
  const done = useRef<string | undefined>(undefined)
  const [pill, setPill] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const rows = useMemo(() => buildRows(messages, me, kind), [messages, me, kind])
  const nowDate = new Date(now)

  const setPinned = useCallback(
    (value: boolean) => {
      if (pinned.current === value) return
      pinned.current = value
      onPinnedChange?.(value)
    },
    [onPinnedChange],
  )

  // Opens at the bottom; keeps the view where it was when older messages come in above; follows new ones only while pinned.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const first = messages[0]?.id
    const newest = messages.at(-1)
    const before = seen.current
    if (!before) {
      el.scrollTop = el.scrollHeight
    } else {
      if (first !== before.first && before.first !== undefined && messages.some((m) => m.id === before.first)) {
        el.scrollTop += el.scrollHeight - heightBefore.current
      }
      // The same message under a new id (a queued send the server has now stored) is not a new message.
      if (newest && newest.id !== before.last && newest.clientId !== before.lastClient) {
        const fromOthers = newest.authorId !== me
        if (fromOthers) setAnnouncement(`${(newest.authorId !== undefined && people.get(newest.authorId)?.displayName) || t('feed.unknownAuthor')}: ${summary(newest, t)}`)
        if (pinned.current || newest.pending) {
          el.scrollTop = el.scrollHeight
          setPinned(true)
        } else {
          setPill(true)
        }
      } else if (newest && newest.id !== before.last && pinned.current) {
        el.scrollTop = el.scrollHeight
      }
    }
    seen.current = { first, last: newest?.id, lastClient: newest?.clientId }
  })

  // A thread that grows (an image, the typing line, the composer) keeps its bottom while pinned.
  useEffect(() => {
    const el = box.current
    const inner = content.current
    if (!el || !inner || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [])

  function onScroll() {
    const el = box.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= PIN_PX
    setPinned(atBottom)
    if (atBottom) setPill(false)
    if (el.scrollTop <= NEAR_TOP_PX && hasMore && !loadingOlder && !loadOlderError) loadOlder()
  }

  function toBottom() {
    const el = box.current
    if (!el) return
    if (!reduced && typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    else el.scrollTop = el.scrollHeight
    setPinned(true)
    setPill(false)
  }

  // The `#m-<id>` anchor: once the message is in the list, scroll to it and mark it for a moment; while it is not and older
  // messages remain, load them.
  useEffect(() => {
    if (!anchor || done.current === anchor) return
    const target = Array.from(box.current?.querySelectorAll<HTMLElement>('li[data-slot="message"]') ?? []).find((li) => li.id === `m-${anchor}`)
    if (target) {
      done.current = anchor
      target.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
      setPinned(false)
      setHighlighted(anchor)
      return
    }
    if (hasMore && !loadingOlder && !loadOlderError) loadOlder()
    else if (!hasMore) {
      // Not in this thread: nothing to jump to, so the list is simply at the bottom, where it opened.
      done.current = anchor
      setPinned(true)
    }
  }, [anchor, messages, hasMore, loadingOlder, loadOlderError, loadOlder, reduced, setPinned])

  useEffect(() => {
    if (highlighted === null) return
    const timer = setTimeout(() => setHighlighted(null), HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [highlighted])

  const nameOf = (id: string | undefined) => (id !== undefined ? people.get(id)?.displayName : undefined) ?? t('feed.unknownAuthor')
  const members = useMemo(() => [...people.values()], [people])

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={box}
        role="log"
        aria-live="off"
        tabIndex={0}
        aria-label={t('chat.thread.messages')}
        data-slot="message-list"
        onScroll={onScroll}
        className="absolute inset-0 overflow-y-auto overscroll-contain px-4 py-3 [overflow-anchor:none]"
      >
        {hasMore ? (
          <div className="flex flex-col items-center gap-1 pb-2">
            {loadOlderError ? (
              <p role="alert" className="m-0 text-small text-danger">
                {t('chat.thread.loadOlderFailed')}
              </p>
            ) : null}
            <Button variant="secondary" size="sm" aria-disabled={loadingOlder || undefined} onClick={() => !loadingOlder && loadOlder()}>
              {loadingOlder ? t('chat.thread.loadingOlder') : t('chat.thread.loadOlder')}
            </Button>
          </div>
        ) : null}
        <ol ref={content} className="m-0 flex list-none flex-col p-0">
          {rows.map((row) => {
            if (row.type === 'day') {
              return (
                <li key={row.key} data-slot="day-separator" dir={uiDir} className="my-3 flex justify-center">
                  <span className="rounded-pill bg-surface px-3 py-0.5 text-small text-muted">{dayLabel(row.at, nowDate, t, i18n.language)}</span>
                </li>
              )
            }
            if (row.type === 'system') {
              return (
                <li key={row.key} id={`m-${row.message.id}`} className="my-2">
                  {row.message.system ? <SystemLine system={row.message.system} people={members} /> : null}
                </li>
              )
            }
            const { message } = row
            return (
              <Fragment key={row.key}>
                <MessageBubble
                  message={message}
                  own={row.own}
                  author={row.own ? (people.get(me)?.displayName ?? '') : nameOf(message.authorId)}
                  showName={row.showName}
                  first={row.first}
                  candidates={candidates}
                  editable={row.own && (message.body !== undefined || message.code !== undefined) && canEdit(message, message.authorId ?? '', now) === null}
                  highlighted={highlighted === message.id}
                  onOpenImage={onOpenImage}
                />
                {receipt?.messageId === message.id ? (
                  <li>
                    <ReceiptLine receipt={receipt} kind={kind} />
                  </li>
                ) : null}
              </Fragment>
            )
          })}
        </ol>
      </div>
      {/* Only messages that arrive are read out, not the older ones loaded above (the log itself is silent). */}
      <div role="status" className="sr-only">
        {announcement}
      </div>
      {pill ? <NewMessagesPill onClick={toBottom} /> : null}
    </div>
  )
}
