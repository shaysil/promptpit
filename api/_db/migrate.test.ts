// Migration file checks that need no database (the ones that do are in migrate.db.test.ts).
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { migrateDb, readMigrations } from './migrate.ts'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function tempDir(files: Record<string, string>) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pp-migrations-'))
  dirs.push(dir)
  for (const [name, contents] of Object.entries(files)) await writeFile(path.join(dir, name), contents)
  return dir
}

describe('readMigrations', () => {
  it('returns the files sorted by name', async () => {
    const dir = await tempDir({ '0001_b.sql': 'SELECT 2;', '0000_a.sql': 'SELECT 1;', 'notes.txt': 'ignored' })
    expect((await readMigrations(dir)).map((file) => file.name)).toEqual(['0000_a.sql', '0001_b.sql'])
  })

  it.each(['0001_Bad.sql', '1_short.sql', '0001_two words.sql', '0001_x.SQL', 'init.sql'])(
    'rejects a .sql file that does not match NNNN_snake_case.sql (%s)',
    async (name) => {
      const dir = await tempDir({ '0000_a.sql': 'CREATE TABLE a (id integer);', [name]: 'SELECT 1;' })
      await expect(readMigrations(dir)).rejects.toThrow(`Migration file ${name} does not match`)
    },
  )

  it('migrateDb rejects a bad file name before it connects to anything', async () => {
    const dir = await tempDir({ '0000_Bad.sql': 'SELECT 1;' })
    // Nothing listens on port 1: a connection attempt would fail with ECONNREFUSED instead.
    await expect(migrateDb('postgres://u:p@127.0.0.1:1/none', { dir })).rejects.toThrow('Migration file 0000_Bad.sql does not match')
  })
})
