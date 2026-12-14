// The merge tables of `cn` are compiled ahead of time (src/lib/cn-tables.ts, SPEC §10.2). Compiled for the classes that src/
// uses, they would miss a class group that new code starts to use: `cn` would then stop merging that group, without an
// error. This fails when the committed tables are not what `npm run cn:build` writes now.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script without types
import { TABLES, buildCnTables, tablesBody } from './cn-build.mjs'

const scratch = mkdtempSync(path.join(tmpdir(), 'cn-tables-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe('cn tables', () => {
  it('are what `npm run cn:build` writes for the classes of src/', async () => {
    const { source, warnings } = (await buildCnTables(path.join(scratch, 'cn-tables.ts'))) as { source: string; warnings: string[] }
    expect(warnings).toEqual([])
    const committed = readFileSync(path.join(import.meta.dirname, '..', TABLES as string), 'utf8')
    expect(
      (tablesBody as (s: string) => string)(committed) === (tablesBody as (s: string) => string)(source),
      `${TABLES} is out of date: run "npm run cn:build" and commit the result`,
    ).toBe(true)
  }, 60_000)
})
