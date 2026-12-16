// Wire contract of the chat routes (RC-spec "HTTP routes", PLAN RC.4). Shared by api/ (which serves them) and src/data (which
// calls them). Relative imports with extensions: api/ is type-checked with nodenext. The domain shapes are in
// domain/types.ts, the rules in rules/chat.ts, the live events in realtime/events.ts.
import { z } from 'zod'
import { LIMITS } from './domain/limits.ts'
import {
  conversationNameSchema,
  messageBodySchema,
  messageCodeSchema,
  messageImagesSchema,
} from './domain/schemas.ts'
import type { ID, MessageImageView, PostImageView, PostType, User } from './domain/types.ts'
import { CHAT_LIMITS, messageHasContent, type ChatSystem, type PreviewKey } from './rules/chat.ts'

// --- What the server sends ---------------------------------------------------------------------------------------

/** The one-line preview of a conversation's newest message: an i18n key (`previewOf`, shared/rules/chat.ts) and its values. */
export interface ChatPreview {
  key: PreviewKey
  /** For `chat.preview.text`. */
  text?: string
  /** For `chat.preview.system`: the UI renders it with `chat.system.<kind>`. */
  system?: ChatSystem
  /** For `chat.preview.system`: the people it names (the actor, then each target) so the UI can show their names. */
  users?: User[]
}

/** One row of the conversation list (`GET conversations`). */
export interface ConversationRowWire {
  id: ID
  kind: 'direct' | 'group'
  name?: string
  /** The other person of a direct conversation. */
  other?: User
  /** At most 2 members for the group avatar (a direct conversation: `[other]`). */
  avatars: User[]
  preview: ChatPreview
  lastMessageAt?: string
  /** Unread messages for the caller. The Messages badge counts the conversations with `unread > 0` that are not muted. */
  unread: number
  muted: boolean
  /** Why the caller cannot send: no longer friends (direct), the other account is blocked, or they left. Missing when they can. */
  readOnly?: 'not_friends' | 'blocked' | 'left'
  /** The other person of a direct conversation is online and both people show it (RC-spec §4 Presence). */
  online?: boolean
}

/** One person's seat in a conversation, as the caller may see it. */
export interface MemberWire {
  userId: ID
  /** The person's public profile, former members included (their old messages and system lines still name them). */
  user: User
  role: 'owner' | 'member'
  /** In the conversation now (false: a former member, listed so old messages have an author). */
  active: boolean
  /** An admin blocked the account: listed as "Blocked", counts nowhere. */
  blocked: boolean
  lastReadMessageId?: ID
}

/** `GET conversations/:id`. */
export interface ConversationWire extends ConversationRowWire {
  members: MemberWire[]
  myRole: 'owner' | 'member'
}

/** What a message that shares a post shows: the post, or that it is gone. */
export type SharedPostWire =
  | { id: ID; available: false }
  | { id: ID; available: true; author: User; kind: PostType; firstLine: string; image?: Omit<PostImageView, 'thumbReady'> }

export interface MessageWire {
  id: ID
  conversationId: ID
  /** Missing for a system line, and after the author's account is deleted. */
  authorId?: ID
  clientId: string
  /** Missing for a deleted message. */
  body?: string
  code?: { text: string; label?: string }
  images: MessageImageView[]
  sharedPost?: SharedPostWire
  system?: ChatSystem
  createdAt: string
  editedAt?: string
  deletedAt?: string
}

/** `GET conversations/:id/messages`. */
export interface MessagePageWire {
  items: MessageWire[]
  hasMore: boolean
}

/** `GET conversations?cursor`. */
export interface ConversationPageWire {
  items: ConversationRowWire[]
  nextCursor?: string
}

/** `GET conversations/unread`: how many conversations are unread and not muted (the Messages badge). */
export interface UnreadConversationsWire {
  count: number
}

/** `GET presence`: the friends who are online and shown (the polling fallback of the `presence` event). */
export interface PresenceWire {
  online: ID[]
}

/** `POST conversations/direct/messages`: the conversation the first send created or found, and the message. */
export interface DirectSendResultWire {
  conversationId: ID
  message: MessageWire
}

// --- What the server sends, as zod (the client checks live frames; shared/realtime/events.ts) ------------------------

const isoTime = z.string().min(1)
const idText = z.string().min(1).max(128)

const userWireSchema: z.ZodType<User> = z.object({
  id: idText,
  handle: z.string(),
  displayName: z.string(),
  role: z.enum(['member', 'admin']),
  bio: z.string().optional(),
  githubUsername: z.string().optional(),
  website: z.string().optional(),
  locale: z.enum(['en', 'he']),
  avatarMediaId: idText.optional(),
  createdAt: isoTime,
})

export const chatSystemSchema: z.ZodType<ChatSystem> = z.object({
  kind: z.enum(['created', 'added', 'removed', 'left', 'renamed']),
  actorId: idText,
  targetIds: z.array(idText).optional(),
  name: z.string().optional(),
})

const imageViewShape = {
  mediaId: idText,
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  mime: z.enum(['image/webp', 'image/gif']),
}
const imageViewSchema: z.ZodType<MessageImageView> = z.object(imageViewShape)

const sharedPostSchema: z.ZodType<SharedPostWire> = z.union([
  z.object({ id: idText, available: z.literal(false) }),
  z.object({
    id: idText,
    available: z.literal(true),
    author: userWireSchema,
    kind: z.enum(['text', 'video', 'link', 'prompt', 'code', 'image']),
    firstLine: z.string(),
    image: z.object({ ...imageViewShape, alt: z.string().optional() }).optional(),
  }),
])

export const messageWireSchema: z.ZodType<MessageWire> = z.object({
  id: idText,
  conversationId: idText,
  authorId: idText.optional(),
  clientId: z.string().min(1),
  body: z.string().optional(),
  code: z.object({ text: z.string(), label: z.string().optional() }).optional(),
  images: z.array(imageViewSchema),
  sharedPost: sharedPostSchema.optional(),
  system: chatSystemSchema.optional(),
  createdAt: isoTime,
  editedAt: isoTime.optional(),
  deletedAt: isoTime.optional(),
})

// --- What the client sends ---------------------------------------------------------------------------------------

/** A ULID made on the client for each send: unique per author, so a retry returns the message that exists. */
export const clientIdSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'invalid_client_id' })

const sendFields = {
  clientId: clientIdSchema,
  body: messageBodySchema.optional(),
  code: messageCodeSchema.optional(),
  images: messageImagesSchema.optional(),
  sharedPostId: idText.optional(),
}

type SendFields = { body?: string; code?: { text: string; label?: string }; images?: { mediaId: string }[]; sharedPostId?: string }

/** Leaves out a blank text or blank code (a message may be only code, or only images), so a stored message never holds one. */
function dropBlank<T extends SendFields>(m: T): T {
  const { body, code, ...rest } = m
  return {
    ...rest,
    ...(body !== undefined && body !== '' ? { body } : {}),
    ...(code !== undefined && code.text.trim() !== '' ? { code: { text: code.text, ...(code.label ? { label: code.label } : {}) } } : {}),
  } as T
}

const hasContent = (m: SendFields) => messageHasContent(m)

/** `POST conversations/:id/messages`: at least one of text, code, images or a shared post. */
export const sendMessageSchema = z
  .strictObject(sendFields)
  .transform(dropBlank)
  .refine(hasContent, { message: 'message_empty' })
export type SendMessageInput = z.infer<typeof sendMessageSchema>

/** `POST conversations/direct/messages`: the first send to a friend; the same parts and `userId`. */
export const directMessageSchema = z
  .strictObject({ ...sendFields, userId: idText })
  .transform(dropBlank)
  .refine(hasContent, { message: 'message_empty' })
export type DirectMessageInput = z.infer<typeof directMessageSchema>

/**
 * `PATCH messages/:id`: the text and/or the code (images cannot be edited). A text that is blank after trimming (`''`) and a
 * code whose text is blank mean "remove it". The schema cannot tell whether that leaves the message empty, so RC.6 must run
 * `messageHasContent` (shared/rules/chat.ts) on the MERGED message (stored parts, images and shared post, plus this edit) and
 * answer `invalid_input` when nothing is left.
 */
export const editMessageSchema = z
  .strictObject({ body: messageBodySchema.optional(), code: messageCodeSchema.optional() })
  .refine((m) => m.body !== undefined || m.code !== undefined, { message: 'nothing_to_edit' })
export type EditMessageInput = z.infer<typeof editMessageSchema>

/** `POST conversations`: a group. The creator takes the 20th seat at most, so 2 to 19 friends. */
export const newGroupSchema = z.strictObject({
  name: conversationNameSchema,
  memberIds: z
    .array(idText)
    .min(CHAT_LIMITS.groupMinFriends)
    .max(CHAT_LIMITS.groupMax - 1)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'duplicate_member' }),
})
export type NewGroupInput = z.infer<typeof newGroupSchema>

/** `PATCH conversations/:id`: the owner renames the group. */
export const renameSchema = z.strictObject({ name: conversationNameSchema })

/** `POST conversations/:id/members`: add one of your friends. */
export const addMemberSchema = z.strictObject({ userId: idText })

/** `PUT conversations/:id/read`: the newest message the caller has seen. */
export const readSchema = z.strictObject({ messageId: idText })

/** `GET` and `PUT prefs/privacy`: "Show when I'm online". */
export const privacyPrefsSchema = z.strictObject({ showOnline: z.boolean() })
export type PrivacyPrefs = z.infer<typeof privacyPrefsSchema>

// Query strings. The Fetch layer hands over strings, so these take strings and check them.

export const conversationsQuerySchema = z.strictObject({ cursor: z.string().min(1).max(LIMITS.cursorMax).optional() })

/** `before` pages back from a message, `after` catches up from one; not both. */
export const messagesQuerySchema = z
  .strictObject({ before: idText.optional(), after: idText.optional() })
  .refine((q) => q.before === undefined || q.after === undefined, { message: 'before_or_after' })

export const directQuerySchema = z.strictObject({ userId: idText })

// --- Paths -------------------------------------------------------------------------------------------------------

function qs(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, value)
  const text = search.toString()
  return text ? `?${text}` : ''
}
const id = encodeURIComponent

/** Path builders for the chat routes (everything is under /api/data). `unread` and `direct` are not conversation ids. */
export const CHAT_ROUTES = {
  conversations: (cursor?: string) => `/api/data/conversations${qs({ cursor })}`,
  unread: () => '/api/data/conversations/unread',
  direct: (userId: string) => `/api/data/conversations/direct${qs({ userId })}`,
  directMessages: () => '/api/data/conversations/direct/messages',
  conversation: (conversationId: string) => `/api/data/conversations/${id(conversationId)}`,
  members: (conversationId: string) => `/api/data/conversations/${id(conversationId)}/members`,
  member: (conversationId: string, userId: string) => `/api/data/conversations/${id(conversationId)}/members/${id(userId)}`,
  mute: (conversationId: string) => `/api/data/conversations/${id(conversationId)}/mute`,
  messages: (conversationId: string, q: { before?: string; after?: string } = {}) =>
    `/api/data/conversations/${id(conversationId)}/messages${qs({ before: q.before, after: q.after })}`,
  read: (conversationId: string) => `/api/data/conversations/${id(conversationId)}/read`,
  message: (messageId: string) => `/api/data/messages/${id(messageId)}`,
  presence: () => '/api/data/presence',
  privacyPrefs: () => '/api/data/prefs/privacy',
} as const
