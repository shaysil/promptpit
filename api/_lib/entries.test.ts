// Vercel turns every code file under api/ whose path has no `_`-prefixed segment into a serverless function, test files
// and test harness included (SEC.2). The Hobby plan allows 12 functions per deployment. These tests keep the function
// entries (api/data/index.ts, api/auth/index.ts, ...) the only such files, and at most 12 of them.
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const API_ROOT = path.resolve(import.meta.dirname, '..')
const HOBBY_FUNCTION_LIMIT = 12
/** What Vercel's Node builder picks up as a function. */
const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/

/** Paths (relative to api/, with `/`) of every code file that would become a function. */
function deployedFiles(files: readonly string[]): string[] {
  return files.filter((file) => CODE_FILE.test(file) && !file.endsWith('.d.ts') && !file.split('/').some((segment) => segment.startsWith('_')))
}

function listFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory() ? listFiles(path.join(dir, entry.name), relative) : [relative]
  })
}

describe('deployedFiles', () => {
  it('ignores anything with an underscore-prefixed folder or file name, and non-code files', () => {
    expect(
      deployedFiles(['_test/setup.ts', '_auth/auth.ts', 'data/_hidden.ts', 'auth/_x/y.ts', 'data/index.ts', 'notes.md', 'data/data.json', 'a/b.d.ts']),
    ).toEqual(['data/index.ts'])
  })

  it('counts a test file left in a function folder', () => {
    expect(deployedFiles(['auth/index.ts', 'auth/index.test.ts', 'test/setup.ts', 'x/y.spec.tsx'])).toEqual([
      'auth/index.ts',
      'auth/index.test.ts',
      'test/setup.ts',
      'x/y.spec.tsx',
    ])
  })
})

describe('api/ as deployed', () => {
  const deployed = deployedFiles(listFiles(API_ROOT))

  it('has function entries to deploy', () => {
    expect(deployed).toContain('data/index.ts')
    expect(deployed).toContain('auth/index.ts')
  })

  it('deploys no test file and no test harness (they live under api/_*/)', () => {
    expect(deployed.filter((file) => TEST_FILE.test(file))).toEqual([])
    expect(deployed.filter((file) => file.split('/').some((segment) => /^tests?$/i.test(segment)))).toEqual([])
  })

  it(`stays within the ${HOBBY_FUNCTION_LIMIT} functions of the Hobby plan`, () => {
    expect(deployed.length).toBeLessThanOrEqual(HOBBY_FUNCTION_LIMIT)
  })
})
