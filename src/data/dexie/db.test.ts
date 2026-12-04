import { afterEach, describe, expect, it } from 'vitest'
import { DB_NAME, PromptPitDB } from './db'

describe('PromptPitDB', () => {
  let db: PromptPitDB | undefined
  afterEach(async () => {
    db?.close()
    await db?.delete()
    db = undefined
  })

  it('opens database promptpit-mock at version 1', async () => {
    db = new PromptPitDB()
    await db.open()
    expect(db.name).toBe('promptpit-mock')
    expect(DB_NAME).toBe('promptpit-mock')
    expect(db.verno).toBe(1)
  })

  it('has exactly the planned tables with the planned keys and indexes', async () => {
    db = new PromptPitDB('promptpit-test-schema')
    await db.open()
    const schema = Object.fromEntries(
      db.tables.map((t) => [
        t.name,
        {
          primKey: t.schema.primKey.src,
          indexes: t.schema.indexes.map((i) => i.src).sort(),
        },
      ]),
    )
    expect(schema).toEqual({
      users: { primKey: 'id', indexes: ['&handle'] },
      posts: { primKey: 'id', indexes: ['[authorId+createdAt]', 'authorId', 'createdAt', 'type'].sort() },
      comments: { primKey: 'id', indexes: ['[postId+createdAt]', 'authorId', 'postId'].sort() },
      likes: { primKey: '[postId+userId]', indexes: ['postId', 'userId'] },
      friendRequests: { primKey: 'id', indexes: ['[fromId+toId]', 'fromId', 'status', 'toId'].sort() },
      friendships: { primKey: '[userA+userB]', indexes: ['userA', 'userB'] },
      notifications: { primKey: 'id', indexes: ['[recipientId+updatedAt]', 'groupKey', 'recipientId'].sort() },
      media: { primKey: 'id', indexes: [] },
      drafts: { primKey: 'userId', indexes: [] },
      alertPrefs: { primKey: 'userId', indexes: [] },
      meta: { primKey: 'key', indexes: [] },
    })
  })

  it('enforces the unique handle index and the compound primary keys', async () => {
    db = new PromptPitDB('promptpit-test-constraints')
    const user = (id: string, handle: string) => ({
      id,
      handle,
      displayName: handle,
      role: 'member' as const,
      locale: 'en' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    await db.users.add(user('u1', 'dana'))
    await expect(db.users.add(user('u2', 'dana'))).rejects.toThrow()
    await db.likes.add({ postId: 'p1', userId: 'u1', createdAt: '2026-01-01T00:00:00.000Z' })
    await expect(db.likes.add({ postId: 'p1', userId: 'u1', createdAt: 'x' })).rejects.toThrow()
    expect(await db.likes.get(['p1', 'u1'])).toMatchObject({ postId: 'p1' })
  })
})
