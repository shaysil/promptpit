import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { readMigrations } from './migrate.ts'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../../', import.meta.url))
const drizzleDir = path.join(root, 'drizzle')
const scratchRoot = path.join(root, 'node_modules', '.tmp')
const drizzleKit = path.join(root, 'node_modules', 'drizzle-kit', 'bin.cjs')

describe('drizzle-kit generator (PLAN M2.3)', () => {
  it('finds nothing to generate when schema.ts matches the committed migrations', async () => {
    // Generate into a temp copy so `npm run check` never modifies the repository. The directory is inside the
    // project because drizzle-kit resolves `out` against the working directory, even when it is absolute.
    await mkdir(scratchRoot, { recursive: true })
    const out = await mkdtemp(path.join(scratchRoot, 'drizzle-'))
    try {
      await cp(drizzleDir, out, { recursive: true })
      const before = (await readdir(out, { recursive: true })).sort()
      const { stdout } = await run(process.execPath, [drizzleKit, 'generate', '--config', 'drizzle.config.ts'], {
        cwd: root,
        env: { ...process.env, DRIZZLE_OUT: path.relative(root, out) },
      })
      const after = (await readdir(out, { recursive: true })).sort()
      // drizzle-kit exits 0 on some errors, so also require its "nothing to migrate" message.
      expect(stdout).toContain('No schema changes')
      expect(after, `schema.ts changed without a migration. Run: npm run db:generate\n${stdout}`).toEqual(before)
    } finally {
      await rm(out, { recursive: true, force: true })
    }
  }, 60_000)

  it('keeps drizzle/meta/_journal.json in step with the migration files that migrateDb applies', async () => {
    const journal = JSON.parse(await readFile(path.join(drizzleDir, 'meta', '_journal.json'), 'utf8')) as {
      entries: { idx: number; tag: string }[]
    }
    const files = (await readMigrations()).map((m) => m.name.replace(/\.sql$/, ''))
    expect(journal.entries.map((e) => e.tag)).toEqual(files)
    journal.entries.forEach((e, i) => expect(e.idx).toBe(i))
  })
})
