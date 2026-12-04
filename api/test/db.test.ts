import { sql } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appMeta } from '../_db/schema.ts'
import { createTestDb } from './db.ts'

const open: Array<{ drop(): Promise<void> }> = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(open.splice(0).map((handle) => handle.drop()))
})

async function track() {
  const handle = await createTestDb()
  open.push(handle)
  return handle
}

describe('createTestDb', () => {
  it('returns isolated, migrated databases', async () => {
    const [a, b] = [await track(), await track()]
    expect(a.url).not.toBe(b.url)

    await a.db.insert(appMeta).values({ key: 'seed_version', value: 'a' })
    expect(await a.db.select().from(appMeta)).toHaveLength(1)
    expect(await b.db.select().from(appMeta)).toHaveLength(0)
  })

  it('only ever connects to the local container', async () => {
    const { url } = await track()
    expect(new URL(url).hostname).toBe('127.0.0.1')
    expect(new URL(url).pathname).toMatch(/^\/pp_test_\d+_\d+_[0-9a-f]{6}$/)
  })

  it('drop() removes the database and is safe to repeat', async () => {
    const keep = await track()
    const gone = await createTestDb()
    const names = async () =>
      (await keep.db.execute(sql`SELECT datname FROM pg_database WHERE datname LIKE 'pp\_test\_%'`)).rows.map(
        (row) => String(row.datname),
      )
    const goneName = new URL(gone.url).pathname.slice(1)
    expect(await names()).toContain(goneName)
    await gone.drop()
    await gone.drop()
    expect(await names()).not.toContain(goneName)
  })

  it('rejects a non-local admin URL without connecting', async () => {
    // 192.0.2.0/24 is reserved for documentation: a connection attempt would hang, not reject quickly.
    vi.stubEnv('PP_TEST_ADMIN_URL', 'postgres://u:secretpw@192.0.2.1:5432/postgres')
    const started = Date.now()
    const error = await createTestDb().then(
      () => undefined,
      (e: Error) => e,
    )
    expect(error?.name).toBe('ConfigError')
    expect(error?.message).not.toContain('secretpw')
    expect(Date.now() - started).toBeLessThan(500)

    vi.stubEnv('PP_TEST_ADMIN_URL', 'postgres://u:p@ep-x.neon.tech/db')
    await expect(createTestDb()).rejects.toThrow(/not a local database/)
  })
})
