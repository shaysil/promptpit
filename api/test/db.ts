// Per-file test databases on the local container (PLAN M2.3). Never reads DATABASE_URL.
//
// One database per test FILE: `createTestDb()` in `beforeAll`, `resetTestDb(handle)` between tests. Creating and
// dropping a database costs a checkpoint, so never create one per test.
//
// Concurrent Vitest runs share one Postgres, so every run owns a run id (created by global-db.ts and handed to the
// workers with Vitest's `provide`/`inject`). Run `<id>` uses the template `pp_test_tpl_<id>` and the databases
// `pp_test_<id>_<pid>_<n>_<rand>`, and only ever drops its own.
//
// A sweep must never delete a live run's databases. Liveness: for the whole run, global-db.ts holds one connection to
// the admin database whose `application_name` is `pp_run_<id>` (see `holdRunMarker`); the sweep skips every run that
// has such a session. A crashed run's session is gone, so its leftovers are swept. The first 8 characters of an id are
// the creation time in base 36: a database younger than STALE_AFTER_MS is also left alone (a run that has not opened
// its marker yet, or databases of a naming scheme without one).
import { randomBytes } from 'node:crypto'
import { Client, Pool } from 'pg'
import { inject } from 'vitest'
import { createDb, type Db } from '../_db/client.ts'
import { ConfigError, isLocalDbUrl, LOCAL_DB_URL } from '../_lib/env.ts'

declare module 'vitest' {
  export interface ProvidedContext {
    ppRunId: string
  }
}

export const START_DOCKER_HINT = 'start Docker: docker compose up -d db'
const PREFIX = 'pp_test_'
/** Age fallback: a database younger than this is left alone by a sweep even with no live marker session. */
export const STALE_AFTER_MS = 5 * 60 * 1000
const NAME_PATTERN = /^pp_test_(?:tpl_)?(([0-9a-z]{8})[0-9a-f]{4})(?:_|$)/
const MARKER_PREFIX = 'pp_run_'
const OBJECT_IN_USE = '55006'
let counter = 0

export const newRunId = (now = Date.now()) => now.toString(36).padStart(8, '0') + randomBytes(2).toString('hex')
export const templateName = (runId: string) => `${PREFIX}tpl_${runId}`
export const databasePrefix = (runId: string) => `${PREFIX}${runId}_`
export const markerName = (runId: string) => `${MARKER_PREFIX}${runId}`
const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`

/** When the run that created `name` started, or undefined for a name from an older naming scheme. */
export function createdAt(name: string): number | undefined {
  const match = NAME_PATTERN.exec(name)
  const time = match ? Number.parseInt(match[2], 36) : Number.NaN
  return Number.isFinite(time) ? time : undefined
}

/** The run id a `pp_test_*` database name belongs to, or undefined for a name from an older scheme. */
export const runIdOf = (name: string): string | undefined => NAME_PATTERN.exec(name)?.[1]

/** The run id for this worker; throws outside the `db` project (no globalSetup, nothing to clone). */
function currentRunId(): string {
  const runId = inject('ppRunId') as string | undefined
  if (!runId) throw new Error('No test run id: database tests belong to the `db` Vitest project (name them *.db.test.ts).')
  return runId
}

/** True for "the server is not there" failures, not for authentication, permission or SQL errors. */
export function isConnectionError(error: unknown): boolean {
  const seen = new Set<unknown>()
  const visit = (value: unknown): boolean => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false
    seen.add(value)
    const { code, message, errors } = value as { code?: unknown; message?: unknown; errors?: unknown }
    // 57P03: cannot_connect_now (the server is starting up, shutting down or in recovery).
    if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ENOTFOUND' || code === '57P03') return true
    if (typeof message === 'string' && /connection terminated (?:due to connection timeout|unexpectedly)/i.test(message)) return true
    return Array.isArray(errors) && errors.some(visit)
  }
  return visit(error)
}

/** The admin connection used to create and drop test databases. Only `PP_TEST_ADMIN_URL` can change it, and it must be local. */
export function testAdminUrl(): string {
  const url = process.env.PP_TEST_ADMIN_URL?.trim() || LOCAL_DB_URL
  if (!isLocalDbUrl(url)) {
    throw new ConfigError('PP_TEST_ADMIN_URL is not a local database. Tests only run against the local container.')
  }
  return url
}

export function withDatabase(url: string, database: string): string {
  const next = new URL(url)
  next.pathname = `/${database}`
  return next.toString()
}

/** Runs `fn` with a one-connection admin pool, always closing it. */
export async function withAdmin<T>(fn: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: testAdminUrl(), max: 1, connectionTimeoutMillis: 5000 })
  pool.on('error', () => {})
  try {
    return await fn(pool)
  } finally {
    await pool.end()
  }
}

/**
 * Opens the session that tells other runs' sweeps "this run is alive": one connection to the admin database named
 * `pp_run_<id>`, held until the returned function closes it. Open it before creating any database of the run.
 */
export async function holdRunMarker(runId: string): Promise<() => Promise<void>> {
  const client = new Client({ connectionString: testAdminUrl(), application_name: markerName(runId), connectionTimeoutMillis: 5000 })
  client.on('error', () => {})
  await client.connect()
  let closed = false
  return async () => {
    if (closed) return
    closed = true
    await client.end().catch(() => {})
  }
}

/** The run ids that currently hold a marker session. */
async function liveRunIds(pool: Pool): Promise<Set<string>> {
  const { rows } = await pool.query<{ application_name: string }>(
    'SELECT DISTINCT application_name FROM pg_stat_activity WHERE starts_with(application_name, $1)',
    [MARKER_PREFIX],
  )
  return new Set(rows.map((row) => row.application_name.slice(MARKER_PREFIX.length)))
}

const names = (pool: Pool, where: string, params: unknown[] = []) =>
  pool.query<{ datname: string }>(`SELECT datname FROM pg_database WHERE ${where} ORDER BY 1`, params).then((r) => r.rows.map((row) => row.datname))

/**
 * Drops the template and every database of one run (teardown). Never touches another run's databases.
 * FORCE is fine here: they are this run's own, and its workers are done.
 */
export async function dropRunDatabases(runId: string): Promise<string[]> {
  return withAdmin(async (admin) => {
    const found = await names(admin, 'datname = $1 OR starts_with(datname, $2)', [templateName(runId), databasePrefix(runId)])
    for (const name of found) await admin.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`)
    return found
  })
}

/**
 * Setup-time sweep of leftovers from crashed runs: every `pp_test_*` database whose run has no live marker session,
 * is older than `maxAgeMs`, is not this run's and is not in use. No FORCE, so a database somebody is connected to is
 * skipped, not killed.
 */
export async function dropStaleTestDatabases(
  options: { keepRunId?: string; now?: number; maxAgeMs?: number } = {},
): Promise<{ dropped: string[]; skipped: string[] }> {
  const { keepRunId, now = Date.now(), maxAgeMs = STALE_AFTER_MS } = options
  const dropped: string[] = []
  const skipped: string[] = []
  await withAdmin(async (admin) => {
    const live = await liveRunIds(admin)
    for (const name of await names(admin, 'starts_with(datname, $1)', [PREFIX])) {
      const born = createdAt(name)
      const owner = runIdOf(name)
      const mine = keepRunId !== undefined && (name === templateName(keepRunId) || name.startsWith(databasePrefix(keepRunId)))
      if (mine || (owner !== undefined && live.has(owner)) || (born !== undefined && now - born < maxAgeMs)) {
        skipped.push(name)
        continue
      }
      try {
        await admin.query(`DROP DATABASE IF EXISTS ${quote(name)}`)
        dropped.push(name)
      } catch (error) {
        if ((error as { code?: string }).code !== OBJECT_IN_USE) throw error
        skipped.push(name)
      }
    }
  })
  return { dropped, skipped }
}

export interface TestDb {
  db: Db
  url: string
  drop(): Promise<void>
}

/**
 * Empties every public table except `_migrations` (TRUNCATE ... RESTART IDENTITY CASCADE). Call it in `beforeEach`
 * of a file that shares one database; much cheaper than a new database per test.
 */
export async function resetTestDb(handle: Pick<TestDb, 'db'>): Promise<void> {
  const pool = handle.db.$client
  const { rows } = await pool.query<{ name: string }>(
    `SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_migrations' ORDER BY 1`,
  )
  if (rows.length > 0) await pool.query(`TRUNCATE ${rows.map((row) => `public.${row.name}`).join(', ')} RESTART IDENTITY CASCADE`)
}

export async function createTestDb(options: { migrated?: boolean } = {}): Promise<TestDb> {
  const adminUrl = testAdminUrl() // throws before any connection when the admin URL is not local
  const runId = currentRunId()
  const template = options.migrated === false ? 'template0' : templateName(runId)
  counter += 1
  // The random suffix keeps names unique when a worker process is reused and its counter restarts.
  const name = `${databasePrefix(runId)}${process.pid}_${counter}_${randomBytes(3).toString('hex')}`
  await withAdmin((admin) => admin.query(`CREATE DATABASE ${quote(name)} TEMPLATE ${quote(template)}`))
  const url = withDatabase(adminUrl, name)
  const handle = createDb(url, { max: 4 })
  let dropped = false
  return {
    db: handle.db,
    url,
    async drop() {
      if (dropped) return
      dropped = true
      await handle.close()
      await withAdmin((admin) => admin.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`))
    },
  }
}

