// Query layer: Drizzle over node-postgres (PLAN M2.3). Server-only.
// Relative imports with extensions on purpose: scripts load these files through Node's type stripping.
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { serverEnv } from '../_lib/env.ts'
import * as schema from './schema.ts'

export type Db = NodePgDatabase<typeof schema> & { $client: Pool }
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type DbOrTx = Db | Tx

/** A new pool and Drizzle handle for `url`. The caller closes it. */
export function createDb(url: string, opts: { max?: number } = {}): { db: Db; close(): Promise<void> } {
  // A request waits at most 10 s for a connection and then fails: a pool that is full must not hang the process for ever.
  const pool = new Pool({ connectionString: url, max: opts.max ?? 5, connectionTimeoutMillis: 10_000 })
  // An idle client dropping (container stopped, Neon scaling to zero) must not crash the process.
  pool.on('error', () => {})
  return { db: drizzle(pool, { schema }), close: () => pool.end() }
}

let shared: Db | undefined

/**
 * One pool per process, from `serverEnv().databaseUrl` (refuses a remote URL when not deployed, without the opt-in).
 * Throws under Vitest: with no `DATABASE_URL` it would fall back to the developer's `promptpit` database. Route code
 * takes an injected `Db`; tests pass the handle from `createTestDb()` (api/_test/db.ts).
 */
export function getDb(): Db {
  if (process.env.VITEST) {
    throw new Error(
      'getDb() is not available under Vitest: it would open the developer database. Inject a Db into the code under test and use the handle from createTestDb() (api/_test/db.ts).',
    )
  }
  shared ??= createDb(serverEnv().databaseUrl).db
  return shared
}
