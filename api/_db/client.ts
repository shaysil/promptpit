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
  const pool = new Pool({ connectionString: url, max: opts.max ?? 5 })
  // An idle client dropping (container stopped, Neon scaling to zero) must not crash the process.
  pool.on('error', () => {})
  return { db: drizzle(pool, { schema }), close: () => pool.end() }
}

let shared: Db | undefined

/** One pool per process, from `serverEnv().databaseUrl` (refuses a remote URL off Vercel without the opt-in). */
export function getDb(): Db {
  shared ??= createDb(serverEnv().databaseUrl).db
  return shared
}
