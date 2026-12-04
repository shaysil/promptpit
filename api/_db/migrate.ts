// Applies the SQL that `drizzle-kit generate` writes (`npm run db:generate`). drizzle-kit only generates; this applies.
// Files `drizzle/NNNN_name.sql` run in filename order (drizzle/meta/ is ignored here; generate.test.ts keeps its
// journal in step) and are recorded in `_migrations` with a content hash.
//
// Limits of this runner (read before writing a migration):
// - One transaction per run: every pending file, plus the `_migrations` bookkeeping, commits or rolls back together.
//   A failure leaves the database exactly as it was and is reported as `Migration <name> failed: <message>`.
// - So a file must not contain BEGIN / COMMIT / ROLLBACK. For a setting scoped to the migration use `SET LOCAL`.
// - Statements that cannot run inside a transaction block are not supported yet: CREATE INDEX CONCURRENTLY, VACUUM,
//   CREATE DATABASE, and ALTER TYPE ... ADD VALUE followed by a use of the new value in the same run.
//   (A `-- pp:no-transaction` escape hatch is deliberately not built; add one when a task needs it.)
// - Strict on purpose: a `*.sql` file that doesn't match NNNN_snake_case.sql, an applied migration whose file is gone
//   or was edited, and a new file that sorts before one already applied are all errors.
// - Concurrent runs queue on a transaction-scoped advisory lock. Run against a direct (unpooled) connection.
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'

const MIGRATIONS_DIR = new URL('../../drizzle/', import.meta.url)
const FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/
// Any fixed number: serializes concurrent migrators (two terminals, or a test and a script).
const LOCK_KEY = 872_001

export interface MigrationFile {
  name: string
  sql: string
}

export interface MigrateOptions {
  /** Directory of migration files; defaults to the repository's `drizzle/`. For tests. */
  dir?: string | URL
}

const toPath = (dir: string | URL) => (typeof dir === 'string' ? dir : fileURLToPath(dir))

export async function readMigrations(dir: string | URL = MIGRATIONS_DIR): Promise<MigrationFile[]> {
  const root = toPath(dir)
  const sqlNames = (await readdir(root)).filter((name) => /\.sql$/i.test(name))
  const bad = sqlNames.filter((name) => !FILE_PATTERN.test(name))
  if (bad.length > 0) {
    throw new Error(`Migration file ${bad[0]} does not match NNNN_snake_case.sql (lowercase letters, digits, underscores).`)
  }
  sqlNames.sort()
  return Promise.all(
    sqlNames.map(async (name) => ({ name, sql: await readFile(path.join(root, name), 'utf8') })),
  )
}

// Line endings are normalized so a CRLF checkout (git autocrlf on Windows) hashes the same as LF.
const hashOf = (sql: string) =>
  createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex')

/** Applies every pending migration in order. Idempotent; safe to run concurrently. */
export async function migrateDb(url: string, options: MigrateOptions = {}): Promise<void> {
  const migrations = await readMigrations(options.dir)
  const pool = new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 10_000 })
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
      const files = new Set(migrations.map((migration) => migration.name))
      for (const name of applied.keys()) {
        if (!files.has(name)) {
          throw new Error(`Migration ${name} was applied to this database but its file is missing. Restore it; never delete or rename an applied migration.`)
        }
      }
      const latestApplied = [...applied.keys()].sort().at(-1)
      for (const { name, sql } of migrations) {
        const known = applied.get(name)
        if (known !== undefined) {
          if (known !== hashOf(sql)) {
            throw new Error(`Migration ${name} was edited after it was applied. Add a new migration instead.`)
          }
          continue
        }
        if (latestApplied !== undefined && name < latestApplied) {
          throw new Error(`Migration ${name} is new but sorts before ${latestApplied}, which is already applied. Renumber it after the latest.`)
        }
        try {
          await client.query(sql)
          await client.query('INSERT INTO _migrations (name, hash) VALUES ($1, $2)', [name, hashOf(sql)])
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          throw new Error(`Migration ${name} failed: ${message}`, { cause: error })
        }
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
