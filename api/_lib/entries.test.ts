// The two entries (api/data/index.ts, api/auth/index.ts) are the only code files under api/ outside an `_`-prefixed
// folder. server/index.ts imports exactly these two statically (and the dev bridge serves the same files), so they are
// the whole production API surface. A helper, a test or a fixture dropped next to them would become a third public entry
// by accident (SEC.2). The entries are an explicit list: a new entry is added here on purpose.
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const API_ROOT = path.resolve(import.meta.dirname, '..')
/** A sanity cap, not a platform limit: more entries than this means something is wrong with the layout. */
const ENTRY_CAP = 12
/** What counts as a code file. */
const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/
/**
 * Every public entry, as a path under api/. A milestone that adds one (and imports it in server/index.ts) adds it here, up
 * to ENTRY_CAP; anything else without an `_` in its path must move under api/_*\/.
 */
const ENTRIES = ['auth/index.ts', 'data/index.ts']

/** Paths (relative to api/, with `/`) of every code file that is a public entry. */
function publicEntryFiles(files: readonly string[]): string[] {
  return files.filter((file) => CODE_FILE.test(file) && !file.endsWith('.d.ts') && !file.split('/').some((segment) => segment.startsWith('_')))
}

function listFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory() ? listFiles(path.join(dir, entry.name), relative) : [relative]
  })
}

describe('publicEntryFiles', () => {
  it('ignores anything with an underscore-prefixed folder or file name, and non-code files', () => {
    expect(
      publicEntryFiles(['_test/setup.ts', '_auth/auth.ts', 'data/_hidden.ts', 'auth/_x/y.ts', 'data/index.ts', 'notes.md', 'data/data.json', 'a/b.d.ts']),
    ).toEqual(['data/index.ts'])
  })

  it('counts a test file and a helper left in a function folder, which the entry list does not allow', () => {
    const found = publicEntryFiles(['auth/index.ts', 'auth/index.test.ts', 'data/helper.ts', 'test/setup.ts', 'x/y.spec.tsx'])
    expect(found.filter((file) => !ENTRIES.includes(file))).toEqual(['auth/index.test.ts', 'data/helper.ts', 'test/setup.ts', 'x/y.spec.tsx'])
  })
})

describe('api/ as served', () => {
  const served = publicEntryFiles(listFiles(API_ROOT))

  it('serves exactly the listed entries: no test, helper, fixture or harness (they live under api/_*/)', () => {
    expect([...served].sort()).toEqual([...ENTRIES].sort())
  })

  it(`lists at most ${ENTRY_CAP} entries`, () => {
    expect(ENTRIES.length).toBeLessThanOrEqual(ENTRY_CAP)
    expect(served.length).toBeLessThanOrEqual(ENTRY_CAP)
  })
})
