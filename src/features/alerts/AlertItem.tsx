import { useEffect, useId, useRef } from 'react'
import { StarIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { NotificationWire } from '@shared/data-api.ts'
import { REACTION_GLYPH, type Reaction } from '@shared/rules/reactions.ts'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { MAIN_ID } from '@/app/layouts/SkipLink'
import { Avatar } from '@/components/Avatar'
import { MentionPreview } from '@/components/mentions/MentionText'
import { Card } from '@/components/ui/card'
import { useFriendState } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { commentAnchor } from '@/features/engagement/commentAnchor'
import { FriendButton } from '@/features/people/FriendButton'
import { BLEED } from '@/features/profile/styles'
import { isolate } from '@/lib/bidi'
import { shortAgoPhrase } from '@/lib/time'
import { useFocusHandover } from '@/lib/useFocusHandover'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { describeNotification } from './describe'

/** One person, or two of a group overlapping inside the same box, so every sentence starts at the same place. */
function Faces({ actors, ring }: { actors: User[]; ring: string }) {
  const [first, second] = actors
  const face = (person: User, size: 28 | 44, className?: string) => (
    <Avatar
      name={person.displayName}
      handle={person.handle || undefined}
      {...avatarSources(person)}
      size={size}
      className={className}
      decorative
    />
  )
  if (!first) return null
  if (!second) return face(first, 44)
  return (
    <span className="relative size-11 shrink-0">
      {face(second, 28, 'absolute end-0 bottom-0')}
      {face(first, 28, cn('absolute start-0 top-0 ring-2', ring))}
    </span>
  )
}

/**
 * Accept and Decline, only while there is something to answer. The state changes before the list does, and the button's
 * next state, Friends with Unfriend, has no place here.
 */
function Answer({ userId, name, blocked, onFocus }: { userId: string; name: string; blocked?: boolean; onFocus: () => void }) {
  const { data: friend } = useFriendState(userId)
  // Not read yet, or not readable: the button has its own skeleton and Retry.
  if (friend && friend.state !== 'incoming') return null
  return (
    <div className="relative z-10" onFocus={onFocus}>
      <FriendButton userId={userId} name={name} quiet blocked={blocked} />
    </div>
  )
}

/**
 * The post, or the person for the friend alerts (SPEC §6.10); a mention in a comment lands on that comment (IM-spec §5), a
 * mention in a chat message on that message of its conversation (`/messages/:id#m-<messageId>`, RC-spec §6).
 */
function pathOf(n: NotificationWire, actor: User | undefined): string {
  if (n.type === 'friend_request' || n.type === 'friend_accept') {
    return actor?.handle ? `/u/${encodeURIComponent(actor.handle)}` : '/people'
  }
  if (n.type === 'mention' && n.conversationId) {
    const thread = `/messages/${encodeURIComponent(n.conversationId)}`
    return n.messageId ? `${thread}#m-${encodeURIComponent(n.messageId)}` : thread
  }
  if (!n.postId) return '/'
  const post = `/p/${encodeURIComponent(n.postId)}`
  if (n.type === 'listing_reviewed') return `${post}#reviews`
  return n.type === 'mention' && n.commentId ? `${post}#${commentAnchor(n.commentId)}` : post
}

interface AlertItemProps {
  alert: NotificationWire
  /** The people of `alert.actorIds`, in its order; an unknown one has an empty handle. */
  actors: User[]
  onOpen: () => void
}

/** The stars of a rating (MK-spec §4): five outlines, the first `value` filled; the name says how many. Never mirrored. */
function Stars({ value, id }: { value: number; id: string }) {
  const { t } = useTranslation()
  return (
    <span id={id} role="img" aria-label={t('alerts.stars', { count: value })} dir="ltr" className="inline-flex items-center gap-0.5 text-brand-text">
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon key={n} aria-hidden className={cn('size-4', n <= value && 'fill-current')} />
      ))}
    </span>
  )
}

/** Stands for the glyph while the sentence is built, so the glyph can be drawn apart from the words. */
const GLYPH_MARK = '\uE000'

/**
 * The sentence of a reaction alert (UX-spec §8.7): the glyph is decoration for the eyes (`font-emoji`, `aria-hidden`) and the
 * reaction's name, "Haha", is what a screen reader reads in its place, so the link's name is "Omar reacted Haha to your post".
 */
function ReactionSentence({ text, reaction }: { text: string; reaction: Exclude<Reaction, 'like'> }) {
  const { t } = useTranslation()
  const [before = '', after = ''] = text.split(GLYPH_MARK)
  return (
    <>
      {before}
      <span aria-hidden className="font-emoji">
        {REACTION_GLYPH[reaction]}
      </span>
      <span className="sr-only">{t(`reactions.name.${reaction}`)}</span>
      {after}
    </>
  )
}

/** One row of Alerts (SPEC §7.4). The whole card opens what the alert is about, through its sentence. */
export function AlertItem({ alert, actors, onOpen }: AlertItemProps) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const link = useRef<HTMLAnchorElement>(null)
  const starsId = useId()
  const { key, values, reaction } = describeNotification(alert, actors, { requestStatus: alert.requestStatus, conversationName: alert.conversationName })
  const unread = !alert.readAt
  const stars = alert.type === 'listing_reviewed' ? alert.stars : undefined
  const answerable = alert.type === 'friend_request' && alert.requestStatus === 'pending'
  const actor = actors[0]
  // A declined request takes its row with it; a row that is opened or read moves, and the page keeps the focus.
  const handover = useFocusHandover<HTMLLIElement>(() => document.getElementById(MAIN_ID))

  // Accepting takes the buttons out of a row that stays: the focus goes on to its sentence.
  const answering = useRef(false)
  useEffect(() => {
    if (answerable || !answering.current) return
    answering.current = false
    if (!document.activeElement || document.activeElement === document.body) link.current?.focus({ preventScroll: true })
  }, [answerable])

  return (
    <li {...handover} className="min-w-0">
      <Card className={cn('relative flex min-w-0 items-start gap-3', unread && 'bg-unread', BLEED)}>
        {/* The ring cuts the front face out of the one behind, so it takes the card's fill. */}
        <Faces actors={actors.slice(0, 2)} ring={unread ? 'ring-unread' : 'ring-bg'} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <div className="flex min-w-0 flex-col items-start self-stretch">
            <Link
              ref={link}
              to={pathOf(alert, actor)}
              aria-describedby={stars ? starsId : undefined}
              onClick={onOpen}
              className="max-w-full text-body break-words after:absolute after:inset-0 after:rounded-card"
            >
              {reaction ? <ReactionSentence text={t(key as never, { ...values, glyph: isolate(GLYPH_MARK) })} reaction={reaction} /> : t(key as never, values)}
            </Link>
            <time dateTime={alert.updatedAt} className="text-meta text-muted">
              {shortAgoPhrase(alert.updatedAt, t, i18n.language)}
            </time>
          </div>
          {stars ? <Stars value={stars} id={starsId} /> : null}
          {alert.quote ? (
            <p
              data-slot="alert-quote"
              dir={textDirection(alert.quote, uiDir)}
              className="m-0 line-clamp-2 self-stretch rounded-panel border border-line bg-bg px-3 py-2 text-meta break-words"
            >
              <MentionPreview text={alert.quote} />
            </p>
          ) : null}
          {answerable && actor ? (
            <Answer
              userId={alert.actorIds[0]!}
              name={actor.displayName}
              blocked={actor.blocked}
              onFocus={() => {
                answering.current = true
              }}
            />
          ) : null}
        </div>
        {unread ? (
          <span data-slot="unread-dot" aria-hidden className="size-2.5 shrink-0 self-center rounded-pill bg-brand-mark" />
        ) : null}
      </Card>
    </li>
  )
}
