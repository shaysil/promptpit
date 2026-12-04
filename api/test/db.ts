// Per-file test databases on the local container (PLAN M2.3). Never reads DATABASE_URL.
//
// Concurrent Vitest runs share one Postgres, so every run owns a run id (created by global-db.ts and handed to the
// workers with Vitest's `provide`/`inject`). Run `<id>` uses the template `pp_test_tpl_<id>` and the databases
// `pp_test_<id>_<pid>_<n>_<rand>`, and only ever drops its own. The first 8 characters of an id are the creation
// time in base 36, which lets a later run recognize leftovers of a crashed run by age.
import { randomBytes } from 'node:crypto'
import { Pool } from 'pg'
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
/** A database younger than this might belong to a live concurrent run, so a sweep leaves it alone. */
export const STALE_AFTER_MS = 60 * 60 * 1000
const NAME_PATTERN = /^pp_test_(?:tpl_)?([0-9a-z]{8})[0-9a-f]{4}(?:_|$)/
const OBJECT_IN_USE = '55006'
let counter = 0

export const newRunId = (now = Date.now()) => now.toString(36).padStart(8, '0') + randomBytes(2).toString('hex')
export const templateName = (runId: string) => `${PREFIX}tpl_${runId}`
export const databasePrefix = (runId: string) => `${PREFIX}${runId}_`
const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`

/** When the run that created `name` started, or undefined for a name from an older naming scheme. */
export function createdAt(name: string): number | undefined {
  const match = NAME_PATTERN.exec(name)
  const time = match ? Number.parseInt(match[1], 36) : Number.NaN
  return Number.isFinite(time) ? time : undefined
}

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
    if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'ENOTFOUND') return true
    if (typeof message === 'string' && /connection terminated due to connection timeout/i.test(message)) return true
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
 * Setup-time sweep of leftovers from crashed runs: every `pp_test_*` database that is old enough, not this run's
 * and not in use. No FORCE, so a database somebody is connected to is skipped, not killed.
 */
export async function dropStaleTestDatabases(
  options: { keepRunId?: string; now?: number; maxAgeMs?: number } = {},
): Promise<{ dropped: string[]; skipped: string[] }> {
  const { keepRunId, now = Date.now(), maxAgeMs = STALE_AFTER_MS } = options
  const dropped: string[] = []
  const skipped: string[] = []
  await withAdmin(async (admin) => {
    for (const name of await names(admin, 'starts_with(datname, $1)', [PREFIX])) {
      const born = createdAt(name)
      const mine = keepRunId !== undefined && (name === templateName(keepRunId) || name.startsWith(databasePrefix(keepRunId)))
      if (mine || (born !== undefined && now - born < maxAgeMs)) {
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

export async function createTestDb(
  options: { migrated?: boolean } = {},
): Promise<{ db: Db; url: string; drop(): Promise<void> }> {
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

