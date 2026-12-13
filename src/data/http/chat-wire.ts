// Response schemas for the chat routes (shapes: shared/chat-api.ts). Loose, like wire.ts: unknown keys pass through, a missing
// or mistyped field fails the response. A message is `messageWireSchema` (shared), which the live frames use too.
import { z } from 'zod'
import { chatSystemSchema, messageWireSchema, privacyPrefsSchema, type ChatPreview, type ConversationRowWire, type ConversationWire, type MemberWire } from '@shared/chat-api.ts'
import { user } from './wire'

const str = z.string()
const opt = z.string().optional()

export { messageWireSchema as message, privacyPrefsSchema as privacy }

const preview: z.ZodType<ChatPreview> = z.looseObject({
  key: z.enum([
    'chat.preview.deleted',
    'chat.preview.photo',
    'chat.preview.code',
    'chat.preview.sharedPost',
    'chat.preview.text',
    'chat.preview.system',
  ]),
  text: opt,
  system: chatSystemSchema.optional(),
  users: z.array(user).optional(),
})

const rowShape = {
  id: str,
  kind: z.enum(['direct', 'group']),
  name: opt,
  other: user.optional(),
  avatars: z.array(user),
  preview,
  lastMessageAt: opt,
  unread: z.number(),
  muted: z.boolean(),
  online: z.boolean().optional(),
}

export const conversationRow: z.ZodType<ConversationRowWire> = z.looseObject(rowShape)

const member: z.ZodType<MemberWire> = z.looseObject({
  userId: str,
  user,
  role: z.enum(['owner', 'member']),
  active: z.boolean(),
  blocked: z.boolean(),
  lastReadMessageId: opt,
})

export const conversation: z.ZodType<ConversationWire> = z.looseObject({
  ...rowShape,
  members: z.array(member),
  myRole: z.enum(['owner', 'member']),
  readOnly: z.enum(['not_friends', 'blocked', 'left']).optional(),
})

/** `nextCursor` is left out on the last page. */
export const conversationPage = z.looseObject({ items: z.array(conversationRow), nextCursor: z.string().nullish() })
export const directConversation = conversation.nullable()
export const messagePage = z.looseObject({ items: z.array(messageWireSchema), hasMore: z.boolean() })
export const unreadConversations = z.looseObject({ count: z.number() })
export const sendResult = z.looseObject({ conversationId: str, message: messageWireSchema })
export const presence = z.looseObject({ online: z.array(str) })
