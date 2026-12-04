import { sql } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appMeta } from '../_db/schema.ts'
import {
  createdAt,
  createTestDb,
  databasePrefix,
  dropRunDatabases,
  dropStaleTestDatabases,
  holdRunMarker,
  isConnectionError,
  markerName,
  newRunId,
  resetTestDb,
  runIdOf,
  STALE_AFTER_MS,
  templateName,
  testAdminUrl,
  withAdmin,
  withDatabase,
} from './db.ts'

const open: Array<{ drop(): Promise<void> }> = []
const extraDatabases: string[] = []
const markers: Array<() => Promise<void>> = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(markers.splice(0).map((release) => release()))
  await Promise.all(open.splice(0).map((handle) => handle.drop()))
  const names = extraDatabases.splice(0)
  if (names.length > 0) await withAdmin(async (admin) => {
    for (const name of names) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  })
})

async function track() {
  const handle = await createTestDb()
  open.push(handle)
  return handle
}

const pgNames = (like = 'pp\\_test\\_%') =>
  withAdmin(async (admin) =>
    (await admin.query<{ datname: string }>('SELECT datname FROM pg_database WHERE datname LIKE $1 ORDER BY 1', [like])).rows.map(
      (row) => row.datname,
    ),
  )

/** An empty database named like a run's, to stand in for another (or a crashed) run. */
async function fakeRunDatabase(runId: string, suffix: string) {
  const name = `${databasePrefix(runId)}${suffix}`
  extraDatabases.push(name)
  await withAdmin((admin) => admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`))
  return name
}

const markerSessions = (runId: string) =>
  withAdmin(
    async (admin) =>
      (await admin.query<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = $1', [markerName(runId)]))
        .rows[0].n,
  )

/**
 * Marks a fake run as alive, so a concurrent test run's setup sweep cannot drop its databases while a test is still
 * using them. Released after the test; `stopHolding` ends it earlier, once the backend is really gone.
 */
async function holdFakeRun(runId: string) {
  const release = await holdRunMarker(runId)
  markers.push(release)
  return async function stopHolding() {
    await release()
    await vi.waitFor(async () => expect(await markerSessions(runId)).toBe(0))
  }
}

describe('createTestDb', () => {
  it('returns isolated, migrated databases', async () => {
    const [a, b] = [await track(), await track()]
    expect(a.url).not.toBe(b.url)

    await a.db.insert(appMeta).values({ key: 'seed_version', value: 'a' })
    expect(await a.db.select().from(appMeta)).toHaveLength(1)
    expect(await b.db.select().from(appMeta)).toHaveLength(0)
  })

  it('resetTestDb empties the app tables but keeps the migration history', async () => {
    const handle = await track()
    const migrations = async () => (await handle.db.execute(sql`SELECT count(*)::int AS n FROM _migrations`)).rows[0].n
    const before = await migrations()
    expect(before).toBeGreaterThan(0)
    await handle.db.insert(appMeta).values({ key: 'seed_version', value: 'x' })

    await resetTestDb(handle)

    expect(await handle.db.select().from(appMeta)).toHaveLength(0)
    expect(await migrations()).toBe(before)
    await handle.db.insert(appMeta).values({ key: 'seed_version', value: 'y' }) // still usable afterwards
    expect(await handle.db.select().from(appMeta)).toHaveLength(1)
  })

  it('resetTestDb is a no-op on a database with no tables', async () => {
    const empty = await createTestDb({ migrated: false })
    open.push(empty)
    await expect(resetTestDb(empty)).resolves.toBeUndefined()
  })

  it('can return an empty database that has no tables at all', async () => {
    const empty = await createTestDb({ migrated: false })
    open.push(empty)
    const { rows } = await empty.db.execute(sql`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`)
    expect(rows[0].n).toBe(0)
  })

  it('only ever connects to the local container, to a database named for this run', async () => {
    const { url } = await track()
    expect(new URL(url).hostname).toBe('127.0.0.1')
    expect(new URL(url).pathname).toMatch(/^\/pp_test_[0-9a-z]{8}[0-9a-f]{4}_\d+_\d+_[0-9a-f]{6}$/)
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

describe('concurrent runs do not destroy each other', () => {
  const staleAge = 3 * STALE_AFTER_MS

  it('the run id carries its creation time, and names from it can be dated', () => {
    const born = Date.UTC(2026, 11, 4, 10, 0, 0)
    const id = newRunId(born)
    expect(createdAt(templateName(id))).toBe(born)
    expect(createdAt(`${databasePrefix(id)}123_1_abcdef`)).toBe(born)
    expect(createdAt('pp_test_template')).toBeUndefined()
    expect(createdAt('pp_test_123_4_abcdef')).toBeUndefined()
  })

  it('a database name maps back to the run that owns it', () => {
    const id = newRunId()
    expect(runIdOf(templateName(id))).toBe(id)
    expect(runIdOf(`${databasePrefix(id)}123_1_abcdef`)).toBe(id)
    expect(runIdOf('pp_test_template')).toBeUndefined()
    expect(runIdOf('pp_test_123_4_abcdef')).toBeUndefined()
    expect(markerName(id)).toBe(`pp_run_${id}`)
  })

  it("teardown drops this run's databases and leaves another run's alone", async () => {
    const mine = newRunId()
    const theirs = newRunId()
    await holdFakeRun(theirs)
    const ownTemplate = `${templateName(mine)}`
    extraDatabases.push(ownTemplate)
    await withAdmin((admin) => admin.query(`CREATE DATABASE "${ownTemplate}" TEMPLATE template0`))
    const ownDb = await fakeRunDatabase(mine, '1_1_aaaaaa')
    const otherDb = await fakeRunDatabase(theirs, '1_1_bbbbbb')
    const otherTemplate = templateName(theirs)
    extraDatabases.push(otherTemplate)
    await withAdmin((admin) => admin.query(`CREATE DATABASE "${otherTemplate}" TEMPLATE template0`))

    expect(await dropRunDatabases(mine)).toEqual([ownDb, ownTemplate].sort())

    const left = await pgNames()
    expect(left).not.toContain(ownDb)
    expect(left).not.toContain(ownTemplate)
    expect(left).toContain(otherDb)
    expect(left).toContain(otherTemplate)
  })

  it("the setup sweep leaves a recent run's databases alone, even when nobody is connected", async () => {
    const recent = await fakeRunDatabase(newRunId(Date.now() - STALE_AFTER_MS / 5), '1_1_cccccc')
    const { dropped, skipped } = await dropStaleTestDatabases({ keepRunId: newRunId() })
    expect(dropped).not.toContain(recent)
    expect(skipped).toContain(recent)
    expect(await pgNames()).toContain(recent)
  })

  it('the setup sweep drops an old, unused database, but never the current run', async () => {
    const stale = await fakeRunDatabase(newRunId(Date.now() - staleAge), '1_1_dddddd') // deliberately stale: no marker
    const currentRun = newRunId(Date.now() - staleAge) // old enough to be swept, were it not the current run
    // Protected from other runs' sweeps while it is created; released before ours, so that only keepRunId protects it.
    const stopHolding = await holdFakeRun(currentRun)
    const current = await fakeRunDatabase(currentRun, '1_1_eeeeee')
    await stopHolding()

    const { dropped, skipped } = await dropStaleTestDatabases({ keepRunId: currentRun })

    expect(dropped).toContain(stale)
    expect(skipped).toContain(current)
    const left = await pgNames()
    expect(left).not.toContain(stale)
    expect(left).toContain(current)
  })

  it("the setup sweep leaves an old run's databases alone while that run holds its marker session", async () => {
    const liveRun = newRunId(Date.now() - staleAge) // a long run: old enough to sweep by age
    const live = await fakeRunDatabase(liveRun, '1_1_abcabc')
    const release = await holdRunMarker(liveRun)
    try {
      const { dropped, skipped } = await dropStaleTestDatabases({ keepRunId: newRunId() })
      expect(dropped).not.toContain(live)
      expect(skipped).toContain(live)
      expect(await pgNames()).toContain(live)
    } finally {
      await release()
    }
    await vi.waitFor(async () => expect(await markerSessions(liveRun)).toBe(0)) // the backend leaves pg_stat_activity asynchronously

    // Once the marker is gone (the run crashed or ended), its leftovers are fair game.
    const { dropped } = await dropStaleTestDatabases({ keepRunId: newRunId() })
    expect(dropped).toContain(live)
    expect(await pgNames()).not.toContain(live)
  })

  it('the marker session is visible under its name and its release is safe to repeat', async () => {
    const id = newRunId()
    const sessions = () => markerSessions(id)
    const release = await holdRunMarker(id)
    expect(await sessions()).toBe(1)
    await release()
    await release()
    await vi.waitFor(async () => expect(await sessions()).toBe(0))
  })

  it('the setup sweep skips an old database that is still in use instead of killing the connection', async () => {
    const busyRun = newRunId(Date.now() - staleAge)
    // Protected from other runs' sweeps until the connection below is open; then only that connection protects it.
    const stopHolding = await holdFakeRun(busyRun)
    const busy = await fakeRunDatabase(busyRun, '1_1_ffffff')
    const { Client } = await import('pg')
    const client = new Client({ connectionString: withDatabase(testAdminUrl(), busy) })
    await client.connect()
    try {
      await stopHolding()
      const { dropped, skipped } = await dropStaleTestDatabases()
      expect(dropped).not.toContain(busy)
      expect(skipped).toContain(busy)
      expect((await client.query('SELECT 1 AS ok')).rows[0].ok).toBe(1)
    } finally {
      await client.end()
    }
    expect(await pgNames()).toContain(busy)
  })
})

describe('isConnectionError', () => {
  it.each([
    [Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' })],
    [Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })],
    [Object.assign(new Error('getaddrinfo ENOTFOUND db'), { code: 'ENOTFOUND' })],
    [Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })],
    [Object.assign(new Error('the database system is starting up'), { code: '57P03' })],
    [new Error('Connection terminated due to connection timeout')],
    [new Error('Connection terminated unexpectedly')],
    [Object.assign(new AggregateError([Object.assign(new Error(''), { code: 'ECONNREFUSED' })]), { code: undefined })],
  ])('treats %s as "start Docker"', (error) => {
    expect(isConnectionError(error)).toBe(true)
  })

  it.each([
    [Object.assign(new Error('password authentication failed'), { code: '28P01' })],
    [Object.assign(new Error('syntax error'), { code: '42601' })],
    [Object.assign(new Error('permission denied to create database'), { code: '42501' })],
    [new Error('boom')],
    ['ECONNREFUSED'],
    [undefined],
  ])('does not treat %s as one', (error) => {
    expect(isConnectionError(error)).toBe(false)
  })
})
