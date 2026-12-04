import { is } from 'drizzle-orm'
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb } from '../test/db.ts'
import { migrateDb, readMigrations } from './migrate.ts'
import * as schema from './schema.ts'

let handle: Awaited<ReturnType<typeof createTestDb>>
beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})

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

  it('survives two runs at once', async () => {
    const fresh = await createTestDb()
    try {
      await Promise.all([migrateDb(fresh.url), migrateDb(fresh.url)])
    } finally {
      await fresh.drop()
    }
  })

  it('names migration files NNNN_snake_case.sql in a gapless order', async () => {
    const names = (await readMigrations()).map((m) => m.name)
    expect(names.length).toBeGreaterThan(0)
    names.forEach((name, i) => expect(name.startsWith(String(i).padStart(4, '0') + '_')).toBe(true))
  })
})

// The SQL files are what gets applied, so the typed Drizzle schema must describe the migrated database exactly.
describe('Drizzle schema matches the migrated database', () => {
  const tables = Object.values(schema).filter((value) => is(value, PgTable)) as PgTable[]

  const normalize = (type: string) =>
    type
      .replace(/^varchar/, 'character varying')
      .replace(/^char\(/, 'character(')
      .replace(/^timestamp(\(\d+\))? with time zone$/, 'timestamp with time zone')
      .replace(/^timestamp(\(\d+\))?$/, 'timestamp without time zone')
      .replace(/^int$/, 'integer')

  it('has the same tables', async () => {
    const { rows } = await handle.db.$client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name <> '_migrations' ORDER BY 1`,
    )
    expect(rows.map((row) => row.table_name)).toEqual(tables.map((t) => getTableConfig(t).name).sort())
  })

  it.each(tables.map((table) => [getTableConfig(table).name, table] as const))(
    'has the same columns for %s',
    async (name, table) => {
      const { rows } = await handle.db.$client.query(
        `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null
         FROM pg_attribute a
         WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attname`,
        [`public.${name}`],
      )
      const expected = getTableConfig(table)
        .columns.map((column) => ({
          name: column.name,
          type: normalize(column.getSQLType()),
          not_null: column.notNull,
        }))
        .sort((x, y) => (x.name < y.name ? -1 : 1))
      expect(rows).toEqual(expected)
    },
  )
})
