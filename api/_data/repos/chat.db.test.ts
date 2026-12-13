// The SQL predicate that decides which messages a person sees (`visibleToSql`) against the rule it mirrors (`visibleIn`,
// shared/rules/chat.ts): the SAME table of cases runs against both, so they cannot drift (PLAN RC.6, review focus 1).
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { newId } from '../../../shared/domain/ids.ts'
import { visibleIn } from '../../../shared/rules/chat.ts'
import { VISIBILITY_CASES } from '../../../shared/rules/__fixtures__/visibility-cases.ts'
import { conversationMembers, conversations, messages } from '../../_db/schema.ts'
import { createTestDb } from '../../_test/db.ts'
import { makeUser } from '../../_test/factories.ts'
import { visibleToSql } from './chat.ts'

let handle: Awaited<ReturnType<typeof createTestDb>>
let me: string
let other: string

beforeAll(async () => {
  handle = await createTestDb()
  me = (await makeUser(handle.db)).id
  other = (await makeUser(handle.db)).id
})
afterAll(async () => {
  await handle.drop()
})

describe('visibleToSql mirrors visibleIn', () => {
  it.each(VISIBILITY_CASES)('%s', async (_name, periods, at, expected) => {
    const db = handle.db
    const conversationId = newId()
    await db.insert(conversations).values({ id: conversationId, kind: 'group', name: 'G', createdBy: other, createdAt: new Date('2026-01-01T00:00:00Z') })
    await db.insert(conversationMembers).values({ id: newId(), conversationId, userId: other, role: 'owner', joinedAt: new Date('2026-01-01T00:00:00Z') })
    for (const p of periods) {
      await db.insert(conversationMembers).values({
        id: newId(),
        conversationId,
        userId: me,
        role: 'member',
        joinedAt: new Date(p.joinedAt),
        leftAt: p.leftAt ? new Date(p.leftAt) : null,
      })
    }
    const id = newId()
    await db.insert(messages).values({ id, conversationId, authorId: other, clientId: id, body: 'x', createdAt: new Date(at) })

    const rows = await db.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, conversationId), visibleToSql(me)))
    expect(rows.length === 1, 'SQL').toBe(expected)
    expect(visibleIn(periods, at), 'visibleIn').toBe(expected)
    // the other person, who has one open period from the start, sees everything
    expect(await db.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, conversationId), visibleToSql(other)))).toHaveLength(1)
    await db.delete(conversations).where(eq(conversations.id, conversationId))
  })

  it('lists a message once, however many periods cover it (an overlapping data error does not duplicate)', async () => {
    const db = handle.db
    const conversationId = newId()
    await db.insert(conversations).values({ id: conversationId, kind: 'group', name: 'G', createdBy: other })
    await db.insert(conversationMembers).values(
      [0, 1].map(() => ({ id: newId(), conversationId, userId: me, role: 'member', joinedAt: new Date('2026-01-01T00:00:00Z'), leftAt: new Date('2027-01-01T00:00:00Z') })),
    )
    const id = newId()
    await db.insert(messages).values({ id, conversationId, authorId: other, clientId: id, createdAt: new Date('2026-06-01T00:00:00Z') })
    expect(await db.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, conversationId), visibleToSql(me)))).toHaveLength(1)
  })
})
