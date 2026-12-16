// `npm run db:befriend` (owner request 2026-12-16): its exported steps against a test database. The script's own `main` never
// runs here (it is guarded), so no test can reach a real database. The file is named `db-*` so the `db` Vitest project picks it up.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { unseed } from '../api/_db/unseed.ts'
import { makeUser } from '../api/_test/factories.ts'
import { createTestDb, resetTestDb } from '../api/_test/db.ts'
import { newId } from '../shared/domain/ids.ts'
import { pairOf } from '../shared/rules/friends.ts'
// @ts-expect-error plain .mjs without declarations
import { parseBefriendArgs, runBefriend } from './db-befriend.mjs'
// @ts-expect-error plain .mjs without declarations
import { runSeed } from './db-seed.mjs'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await resetTestDb(handle)
})

const EMAIL = 'owner@example.com'
const rows = async (sql: string, params: unknown[] = []) => (await handle.db.$client.query(sql, params)).rows
const count = async (table: string) => Number((await rows(`SELECT count(*) AS n FROM ${table}`))[0].n)
const seedId = (n: number) => `01SEED${'0'.repeat(18)}${String(n).padStart(2, '0')}`

async function world(seedCount = 4) {
  const real = await makeUser(handle.db, { email: EMAIL })
  const seeds = []
  for (let n = 1; n <= seedCount; n++) seeds.push(await makeUser(handle.db, { id: seedId(n), displayName: `Seed ${n}`, handle: `seed-${n}`, email: `seed-${n}@seed.promptpit.invalid`, isSeed: true }))
  return { real, seeds }
}
const run = async (o: { email?: string; count?: number } = {}) => {
  const lines: string[] = []
  const result = await runBefriend({ db: handle.db, email: o.email ?? EMAIL, count: o.count, label: 'test database', log: (l: string) => lines.push(l) })
  return { result, text: lines.join('\n') }
}

describe('parseBefriendArgs', () => {
  it('reads --email and --count, in both forms, and defaults the count to 5', () => {
    expect(parseBefriendArgs(['--email', 'a@b.co'])).toEqual({ email: 'a@b.co', count: 5 })
    expect(parseBefriendArgs(['--email=a@b.co', '--count=3', '--remote'])).toEqual({ email: 'a@b.co', count: 3 })
    expect(parseBefriendArgs(['--remote', '--count', '2', '--email', 'a@b.co'])).toEqual({ email: 'a@b.co', count: 2 })
  })

  it('refuses a missing email and a count that is not a positive whole number', () => {
    expect(() => parseBefriendArgs([])).toThrow('--email')
    expect(() => parseBefriendArgs(['--email'])).toThrow('--email')
    for (const bad of ['0', '-1', 'x', '2.5', '']) expect(() => parseBefriendArgs(['--email', 'a@b.co', '--count', bad])).toThrow('--count')
  })
})

describe('runBefriend', () => {
  it('makes the account friends with the first seed people, stored in pair order and flagged as seed', async () => {
    const { real, seeds } = await world()
    const { result, text } = await run({ count: 3 })
    expect(result.added).toEqual(['Seed 1', 'Seed 2', 'Seed 3'])
    const friendships = await rows('SELECT user_a, user_b, is_seed FROM friendships ORDER BY user_a, user_b')
    expect(friendships).toHaveLength(3)
    for (const row of friendships) {
      expect(row.is_seed).toBe(true)
      expect(row.user_a < row.user_b).toBe(true)
      expect([row.user_a, row.user_b]).toContain(real.id)
    }
    expect(friendships.map((r) => (r.user_a === real.id ? r.user_b : r.user_a)).sort()).toEqual(seeds.slice(0, 3).map((s) => s.id))
    expect(text).toContain('Seed 1, Seed 2, Seed 3')
    expect(text).not.toContain(EMAIL)
    expect(await count('notifications')).toBe(0)
  })

  it('uses the pair order of the friends rules whichever id is smaller', async () => {
    const big = await makeUser(handle.db, { id: 'ZZZZZZZZZZZZZZZZZZZZZZZZZZ', email: EMAIL })
    const seed = await makeUser(handle.db, { id: seedId(1), displayName: 'Seed 1', isSeed: true })
    await run({ count: 1 })
    expect(await rows('SELECT user_a, user_b FROM friendships')).toEqual([{ user_a: pairOf(big.id, seed.id).userA, user_b: pairOf(big.id, seed.id).userB }])
  })

  it('defaults to 5 and stops at the seed people that exist, saying so', async () => {
    await world(3)
    const { result, text } = await run()
    expect(result.added).toHaveLength(3)
    expect(text).toMatch(/Only 3 seed people/)
    expect(await count('friendships')).toBe(3)
  })

  it('is idempotent: a second run adds nothing and reports already friends', async () => {
    await world()
    await run({ count: 3 })
    const { result, text } = await run({ count: 3 })
    expect(result.added).toEqual([])
    expect(result.already).toEqual(['Seed 1', 'Seed 2', 'Seed 3'])
    expect(text).toMatch(/already friends/i)
    expect(await count('friendships')).toBe(3)
  })

  it('counts the seed friends the account already has (the welcome package), so the count is the total', async () => {
    const { real, seeds } = await world(5)
    await handle.db.$client.query(`INSERT INTO friendships (user_a, user_b, is_seed) VALUES ($1, $2, true)`, [seeds[1].id, real.id].sort())
    const { result } = await run({ count: 3 })
    expect(result.already).toEqual(['Seed 2'])
    expect(result.added).toEqual(['Seed 1', 'Seed 3'])
    expect(await count('friendships')).toBe(3)
  })

  it('clears a pending request between the pair, in either direction, with its alert, and keeps other requests', async () => {
    const { real, seeds } = await world()
    const other = await makeUser(handle.db)
    const q = `INSERT INTO friend_requests (id, from_id, to_id, status, is_seed) VALUES ($1, $2, $3, $4, $5)`
    await handle.db.$client.query(q, ['r-in', seeds[0].id, real.id, 'pending', true])
    await handle.db.$client.query(q, ['r-out', real.id, seeds[1].id, 'pending', false])
    await handle.db.$client.query(q, ['r-other', seeds[2].id, other.id, 'pending', true])
    await handle.db.$client.query(
      `INSERT INTO notifications (id, recipient_id, type, actor_ids, request_id, created_at, updated_at, is_seed) VALUES ('n1', $1, 'friend_request', $2, 'r-in', now(), now(), true)`,
      [real.id, [seeds[0].id]],
    )
    const { result, text } = await run({ count: 2 })
    expect(result.cleared).toBe(2)
    expect((await rows('SELECT id FROM friend_requests')).map((r) => r.id)).toEqual(['r-other'])
    expect(await count('notifications')).toBe(0)
    expect(text).toMatch(/2 pending/)
  })

  it('refuses an unknown address and changes nothing', async () => {
    await world()
    await expect(run({ email: 'nobody@example.com' })).rejects.toThrow(/No account/)
    expect(await count('friendships')).toBe(0)
  })

  it('matches the address without regard to case and spaces', async () => {
    await world()
    expect((await run({ email: `  ${EMAIL.toUpperCase()} `, count: 1 })).result.added).toEqual(['Seed 1'])
  })

  it('refuses a seed address', async () => {
    await world()
    await expect(run({ email: 'seed-2@seed.promptpit.invalid' })).rejects.toThrow(/seed person/)
    expect(await count('friendships')).toBe(0)
  })

  it('refuses an account with no profile', async () => {
    await world()
    await handle.db.$client.query(`INSERT INTO "user" (id, name, email) VALUES ($1, 'No Profile', 'bare@example.com')`, [newId()])
    await expect(run({ email: 'bare@example.com' })).rejects.toThrow(/profile/)
  })

  it('refuses when there is no seed data and names db:seed', async () => {
    await makeUser(handle.db, { email: EMAIL })
    await expect(run()).rejects.toThrow('npm run db:seed')
    expect(await count('friendships')).toBe(0)
  })

  it('skips blocked seed people', async () => {
    const { seeds } = await world()
    await handle.db.$client.query(`UPDATE "user" SET banned = true WHERE id = $1`, [seeds[0].id])
    expect((await run({ count: 2 })).result.added).toEqual(['Seed 2', 'Seed 3'])
  })

  it('works on the real seed, and db:unseed then removes the friendships and keeps the real account', async () => {
    const real = await makeUser(handle.db, { email: EMAIL })
    await runSeed({ db: handle.db, blobs: undefined, label: 'x', now: new Date('2026-12-07T12:00:00.000Z'), log: () => {} })
    const { result } = await run({ count: 6 })
    expect(result.added.length + result.already.length).toBe(6)
    expect(await count(`friendships WHERE user_a = '${real.id}' OR user_b = '${real.id}'`)).toBe(6)
    await unseed(handle.db)
    expect(await count('friendships')).toBe(0)
    expect(await rows('SELECT email FROM "user"')).toEqual([{ email: EMAIL }])
  })
})
