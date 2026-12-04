import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { is, sql } from 'drizzle-orm'
import { getTableConfig, index, integer, PgTable, pgTable, text, timestamp, unique, uniqueIndex } from 'drizzle-orm/pg-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb } from '../test/db.ts'
import { comparable, describeDbTable, describeDrizzleTable } from '../test/schema-compare.ts'
import { migrateDb, readMigrations } from './migrate.ts'
import * as schema from './schema.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>

let handle: Handle
beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})

const open: Handle[] = []
const dirs: string[] = []
afterEach(async () => {
  await Promise.all(open.splice(0).map((db) => db.drop()))
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

/** A database with nothing in it (cloned from template0), so the first migrate really creates everything. */
async function emptyDb() {
  const db = await createTestDb({ migrated: false })
  open.push(db)
  return db
}

async function writeFiles(dir: string, files: Record<string, string>) {
  await mkdir(dir, { recursive: true })
  for (const [name, contents] of Object.entries(files)) await writeFile(path.join(dir, name), contents)
}

async function tempDir(files: Record<string, string> = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pp-migrations-'))
  dirs.push(dir)
  await writeFiles(dir, files)
  return dir
}

const scalar = async (db: Handle, query: string) => (await db.db.$client.query(query)).rows[0].v as unknown
const exists = async (db: Handle, relation: string) =>
  (await scalar(db, `SELECT to_regclass('public.${relation}')::text AS v`)) !== null
const applied = async (db: Handle) =>
  (await db.db.$client.query<{ name: string }>('SELECT name FROM _migrations ORDER BY name')).rows.map((row) => row.name)

const count = async () =>
  Number((await handle.db.$client.query('SELECT count(*)::int AS n FROM _migrations')).rows[0].n)

describe('migrateDb', () => {
  it('is idempotent: a second run applies nothing new', async () => {
    const before = await count()
    expect(before).toBe((await readMigrations()).length)
    await migrateDb(handle.url)
    await migrateDb(handle.url)
    expect(await count()).toBe(before)
  })

  it('survives two runs at once on an empty database (the advisory lock serializes them)', async () => {
    const fresh = await emptyDb()
    expect(await exists(fresh, 'app_meta')).toBe(false)
    expect(await exists(fresh, '_migrations')).toBe(false)

    await Promise.all([migrateDb(fresh.url), migrateDb(fresh.url)])

    expect(await scalar(fresh, 'SELECT count(*)::int AS v FROM _migrations')).toBe((await readMigrations()).length)
    expect(await exists(fresh, 'app_meta')).toBe(true)
  })

  it('names migration files NNNN_snake_case.sql in a gapless order', async () => {
    const names = (await readMigrations()).map((m) => m.name)
    expect(names.length).toBeGreaterThan(0)
    names.forEach((name, i) => expect(name.startsWith(String(i).padStart(4, '0') + '_')).toBe(true))
  })
})

describe('migrateDb with a migrations directory', () => {
  it('applies the files in filename order, whatever order they were written in', async () => {
    const db = await emptyDb()
    const dir = await tempDir({
      '0002_c.sql': "INSERT INTO log (step) VALUES ('c');",
      '0000_a.sql': "CREATE TABLE log (id serial PRIMARY KEY, step text NOT NULL); INSERT INTO log (step) VALUES ('a');",
      '0001_b.sql': "INSERT INTO log (step) VALUES ('b');",
      'README.txt': 'not a migration',
    })
    await mkdir(path.join(dir, 'meta')) // drizzle-kit's folder is ignored
    await migrateDb(db.url, { dir })
    const { rows } = await db.db.$client.query<{ step: string }>('SELECT step FROM log ORDER BY id')
    expect(rows.map((row) => row.step)).toEqual(['a', 'b', 'c'])
    expect(await applied(db)).toEqual(['0000_a.sql', '0001_b.sql', '0002_c.sql'])
  })

  it('refuses a migration edited after it was applied', async () => {
    const db = await emptyDb()
    const dir = await tempDir({ '0000_a.sql': 'CREATE TABLE a (id integer);' })
    await migrateDb(db.url, { dir })
    await writeFile(path.join(dir, '0000_a.sql'), 'CREATE TABLE a (id bigint);')
    await expect(migrateDb(db.url, { dir })).rejects.toThrow('Migration 0000_a.sql was edited after it was applied')
  })

  it.each([
    ['LF then CRLF', 'LF', 'CRLF'],
    ['CRLF then LF', 'CRLF', 'LF'],
  ])('hashes line endings the same (%s)', async (_label, first, second) => {
    const body = (eol: string) => ['CREATE TABLE a (', '  id integer,', '  name text', ');', ''].join(eol === 'CRLF' ? '\r\n' : '\n')
    const db = await emptyDb()
    const dir = await tempDir({ '0000_a.sql': body(first) })
    await migrateDb(db.url, { dir })
    await writeFile(path.join(dir, '0000_a.sql'), body(second))
    await expect(migrateDb(db.url, { dir })).resolves.toBeUndefined()
    expect(await applied(db)).toEqual(['0000_a.sql'])
  })

  it('rolls everything back when one migration fails, and names it', async () => {
    const db = await emptyDb()
    const dir = await tempDir({
      '0000_a.sql': 'CREATE TABLE a (id integer);',
      '0001_b.sql': 'CREATE TABLE b (id integer); INSERT INTO does_not_exist VALUES (1);',
    })
    await expect(migrateDb(db.url, { dir })).rejects.toThrow(/^Migration 0001_b\.sql failed: .*does_not_exist/)
    expect(await exists(db, 'a')).toBe(false)
    expect(await exists(db, 'b')).toBe(false)
    expect(await exists(db, '_migrations')).toBe(false)
  })

  it('keeps what an earlier run committed when a later run fails', async () => {
    const db = await emptyDb()
    const dir = await tempDir({ '0000_a.sql': 'CREATE TABLE a (id integer);' })
    await migrateDb(db.url, { dir })
    await writeFiles(dir, { '0001_b.sql': 'CREATE TABLE b (id integer); SELECT 1/0;' })
    await expect(migrateDb(db.url, { dir })).rejects.toThrow(/^Migration 0001_b\.sql failed: .*division by zero/)
    expect(await applied(db)).toEqual(['0000_a.sql'])
    expect(await exists(db, 'b')).toBe(false)
  })

  it.each(['0001_Bad.sql', '1_short.sql', '0001_two words.sql', '0001_x.SQL', 'init.sql'])(
    'rejects a .sql file that does not match NNNN_snake_case.sql (%s)',
    async (name) => {
      const db = await emptyDb()
      const dir = await tempDir({ '0000_a.sql': 'CREATE TABLE a (id integer);', [name]: 'SELECT 1;' })
      await expect(migrateDb(db.url, { dir })).rejects.toThrow(`Migration file ${name} does not match`)
      expect(await exists(db, 'a')).toBe(false)
    },
  )

  it('rejects an applied migration whose file is gone (deleted or renamed)', async () => {
    const db = await emptyDb()
    const dir = await tempDir({ '0000_a.sql': 'CREATE TABLE a (id integer);', '0001_b.sql': 'CREATE TABLE b (id integer);' })
    await migrateDb(db.url, { dir })
    await rm(path.join(dir, '0001_b.sql'))
    await expect(migrateDb(db.url, { dir })).rejects.toThrow('Migration 0001_b.sql was applied to this database but its file is missing')
    await rm(path.join(dir, '0000_a.sql'))
    await writeFiles(dir, { '0000_renamed.sql': 'CREATE TABLE a (id integer);' })
    await expect(migrateDb(db.url, { dir })).rejects.toThrow('its file is missing')
  })

  it('rejects a new migration that sorts before one already applied', async () => {
    const db = await emptyDb()
    const dir = await tempDir({ '0000_a.sql': 'CREATE TABLE a (id integer);', '0002_c.sql': 'CREATE TABLE c (id integer);' })
    await migrateDb(db.url, { dir })
    await writeFiles(dir, { '0001_b.sql': 'CREATE TABLE b (id integer);' })
    await expect(migrateDb(db.url, { dir })).rejects.toThrow('Migration 0001_b.sql is new but sorts before 0002_c.sql')
    expect(await exists(db, 'b')).toBe(false)
    expect(await applied(db)).toEqual(['0000_a.sql', '0002_c.sql'])
  })
})

// The SQL files are what gets applied, so the typed Drizzle schema must describe the migrated database exactly:
// columns, defaults, primary keys, unique constraints, foreign keys and indexes (see api/test/schema-compare.ts).
// `api/_db/generate.test.ts` separately proves schema.ts and drizzle-kit's snapshot agree.
describe('Drizzle schema matches the migrated database', () => {
  const tables = Object.values(schema).filter((value) => is(value, PgTable)) as PgTable[]

  it('has the same tables', async () => {
    const { rows } = await handle.db.$client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name <> '_migrations' ORDER BY 1`,
    )
    expect(rows.map((row) => row.table_name)).toEqual(tables.map((t) => getTableConfig(t).name).sort())
  })

  it.each(tables.map((table) => [getTableConfig(table).name, table] as const))(
    'has the same columns, keys, constraints and indexes for %s',
    async (name, table) => {
      const { actual, expected } = comparable(await describeDbTable(handle.db.$client, name), describeDrizzleTable(table))
      expect(actual).toEqual(expected)
    },
  )
})

// The comparison itself must notice differences, otherwise a schema with no foreign keys or indexes proves nothing.
describe('schema comparison helper', () => {
  const definitions = (variant: { fk?: 'cascade' | 'none'; skip?: 'index' | 'unique' | 'partial' | 'pk' | 'default' } = {}) => {
    const parent = pgTable('parent', {
      id: variant.skip === 'pk' ? text('id').notNull() : text('id').primaryKey(),
      name: text('name').notNull().default(variant.skip === 'default' ? 'y' : 'x'),
    })
    const child = pgTable(
      'child',
      {
        id: text('id').notNull(),
        parentId: text('parent_id')
          .notNull()
          .references(() => parent.id, { onDelete: variant.fk === 'cascade' ? 'cascade' : 'restrict' }),
        slug: text('slug').notNull(),
        n: integer('n').notNull().default(0),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
      },
      (t) => [
        unique().on(t.id),
        ...(variant.skip === 'unique' ? [] : [unique().on(t.parentId, t.slug)]),
        ...(variant.skip === 'index' ? [] : [index('child_slug_idx').on(t.slug)]),
        variant.skip === 'partial'
          ? uniqueIndex('child_n_idx').on(t.n)
          : uniqueIndex('child_n_idx').on(t.n).where(sql`${t.n} > 0`),
      ],
    )
    return { parent, child }
  }

  const ddl = `
    CREATE TABLE parent (id text PRIMARY KEY, name text NOT NULL DEFAULT 'x');
    CREATE TABLE child (
      id text NOT NULL UNIQUE,
      parent_id text NOT NULL REFERENCES parent (id) ON DELETE RESTRICT,
      slug text NOT NULL,
      n integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (parent_id, slug)
    );
    CREATE INDEX child_slug_idx ON child (slug);
    CREATE UNIQUE INDEX child_n_idx ON child (n) WHERE n > 0;`

  let scratch: Handle
  beforeAll(async () => {
    scratch = await createTestDb({ migrated: false })
    await scratch.db.$client.query(ddl)
  })
  afterAll(async () => {
    await scratch.drop()
  })

  const diff = async (table: PgTable) => {
    const { actual, expected } = comparable(
      await describeDbTable(scratch.db.$client, getTableConfig(table).name),
      describeDrizzleTable(table),
    )
    return { actual, expected }
  }

  it('agrees when the definitions match the SQL', async () => {
    const { parent, child } = definitions()
    for (const table of [parent, child]) {
      const { actual, expected } = await diff(table)
      expect(actual).toEqual(expected)
    }
  })

  it.each([
    ['a different foreign key action', { fk: 'cascade' }],
    ['a missing index', { skip: 'index' }],
    ['a missing unique constraint', { skip: 'unique' }],
    ['an index that lost its WHERE', { skip: 'partial' }],
  ] as const)('notices %s', async (_label, variant) => {
    const { actual, expected } = await diff(definitions(variant).child)
    expect(actual).not.toEqual(expected)
  })

  it.each([
    ['a missing primary key', 'pk'],
    ['a different default value', 'default'],
  ] as const)('notices %s', async (_label, skip) => {
    const { actual, expected } = await diff(definitions({ skip }).parent)
    expect(actual).not.toEqual(expected)
  })
})
