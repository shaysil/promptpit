// The seeded chats (RC-spec "Data model", PLAN RC.21): three direct conversations and one group of five among the seeded
// people and the demo student (Dana), written as plain data and turned into rows by `buildChat`. They are shaped like the rows
// the chat server writes (RC.6, RC.7, RC.8): a direct conversation is keyed like a real one and has no system line; a group
// starts with a "created" system line stamped like its seats; `last_message_at` is the newest message; a read pointer is a
// message of the conversation; a mention in a message has its `mentions` row and an alert for the mentioned member. Dana has
// unread messages in two conversations (one holds a code block and the mention), a shared post in another, and everybody else
// has read everything.
//
// IDS. A message id is the paging cursor and the read pointer (`id > last_read_message_id`), and real ids are ULIDs made now.
// Seed ids must therefore sort BEFORE every real one: `00SEEDMSG0` + a 16-digit counter is a valid 26-character ULID whose
// time part is far in the past, in the order the messages are declared (the builder checks the times agree). The `01SEED` ids
// of the seed people would sort after the real ones, so messages do not use them. Conversation and seat ids have no order to
// keep and use the same fixed shape. A mention token is `<@USER_ID>` of a seed person (ULID-shaped ids, `users.ts`).
import { mentionIds } from '../../../shared/rules/mentions.ts'
import { directKey, type ChatSystem } from '../../../shared/rules/chat.ts'
import type { conversationMembers, conversations, mentions, messages, notifications } from '../schema.ts'
import { mention } from './posts.ts'
import { DEMO_USER_ID, SEED_USERS, U } from './users.ts'

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert']

const MINUTE = 60_000

interface SeedMessage {
  /** The author; for a system line, the actor. */
  from: string
  /** Minutes before `now`. Never later than the message before it. */
  ago: number
  body?: string
  code?: { text: string; label?: string }
  sharedPostId?: string
  /** A system line (no author, no content). */
  system?: Omit<ChatSystem, 'actorId'>
  /** Minutes after sending that the author edited it. */
  editedAfter?: number
}

interface SeedChat {
  kind: 'direct' | 'group'
  name?: string
  /** The first is the creator (a group's owner). */
  members: readonly string[]
  messages: readonly SeedMessage[]
  /**
   * The index (in `messages`) of the newest message each person has read. A member who is not listed has read them all; `-1`
   * is "nothing read". A person who is last to speak has read up to their own message either way.
   */
  readThrough?: Readonly<Record<string, number>>
}

const MAYA = U.maya
const OMAR = U.omar
const YAEL = U.yael
const LIAM = U.liam

/** The post Maya shares with Dana: a prompt post without images, so it exists with and without a blob store. */
export const CHAT_SHARED_POST = 'p-01'

const SCALE_HELPER = `export function scale(amount: number, from: number, to: number): number {
  // Keep two decimals so 1/3 of a cup does not show up as 1.3333333.
  return Math.round(((amount * to) / from) * 100) / 100
}`

export const SEED_CHATS: readonly SeedChat[] = [
  // Dana and Maya, in English: two unread messages from Maya, one of them a shared post.
  {
    kind: 'direct',
    members: [MAYA, DEMO_USER_ID],
    readThrough: { [DEMO_USER_ID]: 3 },
    messages: [
      { from: MAYA, ago: 1500, body: 'Hey Dana! Did the recipe scaling finally work with fractions?' },
      { from: DEMO_USER_ID, ago: 1490, body: 'Mostly. A third of a cup times four still shows 1.3333333. Working on it.' },
      { from: MAYA, ago: 1480, body: 'Round to two decimals at the very end, not in between. Saved me a lot of pain.' },
      { from: DEMO_USER_ID, ago: 1470, body: 'Oh, that makes sense. I will try it tonight, thank you!', editedAfter: 2 },
      { from: MAYA, ago: 95, body: 'I found a prompt that helped me with exactly this kind of bug. Sharing it.' },
      { from: MAYA, ago: 94, sharedPostId: CHAT_SHARED_POST },
    ],
  },
  // Dana and Yael, in Hebrew and English mixed (a right-to-left message next to a left-to-right one): one unread message.
  {
    kind: 'direct',
    members: [YAEL, DEMO_USER_ID],
    readThrough: { [DEMO_USER_ID]: 1 },
    messages: [
      { from: YAEL, ago: 3000, body: 'היי דנה, ראיתי את הפוסט על אפליקציית המתכונים. נראה מעולה!' },
      { from: DEMO_USER_ID, ago: 2990, body: 'Thanks Yael! Fractions are winning for now.' },
      { from: YAEL, ago: 200, body: 'אפשר לעבור על זה ביחד מחר אחרי השיעור? אני אביא את הפרומפט לבדיקת נגישות.' },
    ],
  },
  // Maya and Omar: Dana is not in it (it shows when acting as Maya or Omar). One message was edited.
  {
    kind: 'direct',
    members: [OMAR, MAYA],
    messages: [
      { from: OMAR, ago: 4000, body: 'Maya, are you coming to the Thursday session?' },
      { from: MAYA, ago: 3995, body: 'Yes! I will bring the review prompt.', editedAfter: 3 },
      { from: OMAR, ago: 3990, body: 'Great, see you there.' },
    ],
  },
  // The study group Dana started with four friends: unread are Omar's code, Liam's question to Dana (the mention) and Yael.
  {
    kind: 'group',
    name: 'Cohort study group',
    members: [DEMO_USER_ID, MAYA, OMAR, LIAM, YAEL],
    readThrough: { [DEMO_USER_ID]: 4 },
    messages: [
      { from: DEMO_USER_ID, ago: 2000, system: { kind: 'created' } },
      { from: DEMO_USER_ID, ago: 1995, body: 'Welcome everyone! This is the place for our Thursday study sessions.' },
      { from: MAYA, ago: 1990, body: 'Great idea. I will post the schedule here.' },
      { from: YAEL, ago: 1985, body: 'מעולה, תודה דנה! אני בעניין.' },
      { from: LIAM, ago: 1970, body: 'Count me in. I will bring snacks and bad puns.' },
      { from: OMAR, ago: 75, body: 'This is the helper I use to scale recipe amounts.', code: { text: SCALE_HELPER, label: 'scale.ts' } },
      { from: LIAM, ago: 60, body: `${mention(DEMO_USER_ID)} can you share the link to your recipe app before Thursday?` },
      { from: YAEL, ago: 40, body: 'אני אגיע קצת מאוחר, מקווה שזה בסדר.' },
    ],
  },
]

export interface ChatRows {
  conversations: Insert<typeof conversations>[]
  conversationMembers: Insert<typeof conversationMembers>[]
  messages: Insert<typeof messages>[]
  /** A message's mentions, as the server stores them. */
  messageMentions: Insert<typeof mentions>[]
  /** An alert for each mentioned person: unread when they have not read the message. */
  mentionAlerts: Insert<typeof notifications>[]
}

/** The fixed 26-character id of the n-th thing of a kind: `<10-character prefix><16 digits>`. Crockford letters only. */
const fixedId = (prefix: string, n: number) => `${prefix}${String(n).padStart(16, '0')}`
export const seedMessageId = (n: number) => fixedId('00SEEDMSG0', n)
const conversationId = (n: number) => fixedId('00SEEDCNV0', n)
const memberId = (n: number) => fixedId('00SEEDMEM0', n)

/** The two handles of a seeded chat's people, `maya-rosen and dana-levi`, for the line that says a pair was skipped. */
export function seedChatPair(id: string): string {
  const chat = SEED_CHATS.find((_, c) => conversationId(c + 1) === id)
  const handle = (userId: string) => SEED_USERS.find((u) => u.id === userId)?.handle ?? userId
  return (chat?.members ?? []).map(handle).join(' and ')
}

/** The chat rows for `now`, without touching a database. Pure and deterministic: the ids never depend on `now`. */
export function buildChat(now: Date): ChatRows {
  const out: ChatRows = { conversations: [], conversationMembers: [], messages: [], messageMentions: [], mentionAlerts: [] }
  const at = (ago: number) => new Date(now.getTime() - ago * MINUTE)
  let nextMessage = 1
  let nextMember = 1
  let nextAlert = 1

  SEED_CHATS.forEach((chat, c) => {
    const id = conversationId(c + 1)
    const first = chat.messages[0]
    if (!first) throw new Error(`Seed chat ${c} has no messages`)
    const creator = chat.members[0] as string
    const ids = chat.messages.map(() => seedMessageId(nextMessage++))
    chat.messages.forEach((m, i) => {
      if (i > 0 && m.ago > (chat.messages[i - 1] as SeedMessage).ago) throw new Error(`Seed chat ${c}: message ${i} is older than the one before it`)
      if (!m.system && !chat.members.includes(m.from)) throw new Error(`Seed chat ${c}: message ${i} is from a person outside it`)
    })
    const createdAt = at(first.ago)
    const newest = chat.messages.at(-1) as SeedMessage

    out.conversations.push({
      id,
      kind: chat.kind,
      ...(chat.kind === 'group' ? { name: chat.name as string } : { directKey: directKey(chat.members[0] as string, chat.members[1] as string) }),
      createdBy: creator,
      createdAt,
      lastMessageAt: at(newest.ago),
      isSeed: true,
    })
    for (const userId of chat.members) {
      const read = chat.readThrough?.[userId] ?? chat.messages.length - 1
      out.conversationMembers.push({
        id: memberId(nextMember++),
        conversationId: id,
        userId,
        role: chat.kind === 'group' && userId === creator ? 'owner' : 'member',
        joinedAt: createdAt,
        ...(read >= 0 ? { lastReadMessageId: ids[read] as string } : {}),
        isSeed: true,
      })
    }

    chat.messages.forEach((m, i) => {
      const messageId = ids[i] as string
      const createdAt = at(m.ago)
      out.messages.push({
        id: messageId,
        conversationId: id,
        authorId: m.system ? null : m.from,
        clientId: messageId,
        ...(m.system ? { system: { ...m.system, actorId: m.from } } : {}),
        ...(m.body !== undefined ? { body: m.body } : {}),
        ...(m.code ? { codeText: m.code.text, ...(m.code.label ? { codeLabel: m.code.label } : {}) } : {}),
        ...(m.sharedPostId ? { sharedPostId: m.sharedPostId } : {}),
        createdAt,
        ...(m.editedAfter !== undefined ? { editedAt: new Date(createdAt.getTime() + m.editedAfter * MINUTE) } : {}),
        isSeed: true,
      })
      // Each token is a member of the conversation (checked here, so the seed never holds a token the server would have turned to text).
      for (const userId of new Set(mentionIds(m.body ?? ''))) {
        if (!chat.members.includes(userId) || userId === m.from) throw new Error(`Seed chat ${c}: message ${i} mentions a person who cannot be mentioned`)
        out.messageMentions.push({ sourceType: 'message', sourceId: messageId, userId })
        const seen = chat.readThrough?.[userId] === undefined || i <= (chat.readThrough[userId] as number)
        out.mentionAlerts.push({
          id: `n-chat-m${nextAlert++}`,
          recipientId: userId,
          type: 'mention',
          actorIds: [m.from],
          conversationId: id,
          messageId,
          createdAt,
          updatedAt: createdAt,
          ...(seen ? { readAt: new Date(Math.min(createdAt.getTime() + 5 * MINUTE, now.getTime())) } : {}),
          isSeed: true,
        })
      }
    })
  })
  return out
}
