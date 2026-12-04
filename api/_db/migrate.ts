// Applies the SQL that `drizzle-kit generate` writes (`npm run db:generate`). drizzle-kit only generates; this applies.
// Files `drizzle/NNNN_name.sql` run in filename order (drizzle/meta/ is ignored here; generate.test.ts keeps its
// journal in step), all in one transaction, and are recorded in `_migrations` with a hash.
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { Pool } from 'pg'

const MIGRATIONS_DIR = new URL('../../drizzle/', import.meta.url)
const FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/
// Any fixed number: serializes concurrent migrators (two terminals, or a test and a script).
const LOCK_KEY = 872_001

export interface MigrationFile {
  name: string
  sql: string
}

export async function readMigrations(dir: URL = MIGRATIONS_DIR): Promise<MigrationFile[]> {
  const names = (await readdir(dir)).filter((name) => FILE_PATTERN.test(name)).sort()
  return Promise.all(names.map(async (name) => ({ name, sql: await readFile(new URL(name, dir), 'utf8') })))
}

// Line endings are normalized so a CRLF checkout (git autocrlf on Windows) hashes the same as LF.
const hashOf = (sql: string) =>
  createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex')

/** Applies every pending migration in order. Idempotent; safe to run concurrently. */
export async function migrateDb(url: string): Promise<void> {
  const migrations = await readMigrations()
  const pool = new Pool({ connectionString: url, max: 1 })
  pool.on('error', () => {})
  try {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY])
      await client.query(
        `CREATE TABLE IF NOT EXISTS _migrations (
           name text PRIMARY KEY,
           hash text NOT NULL,
           applied_at timestamptz NOT NULL DEFAULT now()
         )`,
      )
      const { rows } = await client.query<{ name: string; hash: string }>('SELECT name, hash FROM _migrations')
      const applied = new Map(rows.map((row) => [row.name, row.hash]))
      for (const { name, sql } of migrations) {
        const known = applied.get(name)
        if (known !== undefined) {
          if (known !== hashOf(sql)) {
            throw new Error(`Migration ${name} was edited after it was applied. Add a new migration instead.`)
          }
          continue
        }
        await client.query(sql)
        await client.query('INSERT INTO _migrations (name, hash) VALUES ($1, $2)', [name, hashOf(sql)])
      }
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  } finally {
    await pool.end()
  }
}
