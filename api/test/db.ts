// Per-file test databases on the local container (PLAN M2.3). Never reads DATABASE_URL.
import { randomBytes } from 'node:crypto'
import { Pool } from 'pg'
import { createDb, type Db } from '../_db/client.ts'
import { ConfigError, isLocalDbUrl, LOCAL_DB_URL } from '../_lib/env.ts'

export const TEMPLATE_DB = 'pp_test_template'
export const START_DOCKER_HINT = 'start Docker: docker compose up -d db'

let counter = 0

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

export async function createTestDb(): Promise<{ db: Db; url: string; drop(): Promise<void> }> {
  const adminUrl = testAdminUrl() // throws before any connection when the admin URL is not local
  counter += 1
  // The random suffix keeps names unique when a worker process is reused and its counter restarts.
  const name = `pp_test_${process.pid}_${counter}_${randomBytes(3).toString('hex')}`
  await withAdmin((admin) => admin.query(`CREATE DATABASE "${name}" TEMPLATE "${TEMPLATE_DB}"`))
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
      await withAdmin((admin) => admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`))
    },
  }
}
