// M9.4 (SPEC §10.2): `check-bundle` measures the JS the feed route loads (the entry plus its static imports, read from the
// Vite manifest, gzip) and fails above the budget. Lazy chunks (dynamic imports) do not count. Every case writes to a
// temp directory, never the real dist/.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs without declarations
import { BUDGET_BYTES, measureFeedRoute } from './check-bundle.mjs'

type Measure = { files: { file: string; gzip: number }[]; total: number }
const measure = measureFeedRoute as (dir: string) => Measure

const SCRIPT = join(import.meta.dirname, 'check-bundle.mjs')
let dir: string

/** Incompressible-ish text of a known gzip size (a counter in hex does not shrink much). */
function noise(seed: number, bytes: number): string {
  let out = ''
  let x = seed
  while (out.length < bytes) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0
    out += x.toString(36)
  }
  return out.slice(0, bytes)
}

function build(manifest: Record<string, unknown>, files: Record<string, string>): void {
  mkdirSync(join(dir, '.vite'), { recursive: true })
  mkdirSync(join(dir, 'assets'), { recursive: true })
  writeFileSync(join(dir, '.vite', 'manifest.json'), JSON.stringify(manifest))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pp-bundle-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('measureFeedRoute', () => {
  it('sums the gzip size of the entry and its static imports, not the dynamic ones', () => {
    const entry = noise(1, 3000)
    const shared = noise(2, 2000)
    const lazy = noise(3, 50_000)
    build(
      {
        'index.html': {
          file: 'assets/index-a.js',
          src: 'index.html',
          isEntry: true,
          imports: ['_shared.js'],
          dynamicImports: ['src/Lazy.tsx'],
        },
        '_shared.js': { file: 'assets/shared-b.js', imports: [] },
        'src/Lazy.tsx': { file: 'assets/Lazy-c.js', isDynamicEntry: true, imports: ['_shared.js'] },
      },
      { 'assets/index-a.js': entry, 'assets/shared-b.js': shared, 'assets/Lazy-c.js': lazy },
    )
    const result = measure(dir)
    expect(result.files.map((f) => f.file).sort()).toEqual(['assets/index-a.js', 'assets/shared-b.js'])
    expect(result.total).toBe(gzipSync(entry, { level: 9 }).length + gzipSync(shared, { level: 9 }).length)
  })

  it('counts a shared import once and follows imports of imports', () => {
    build(
      {
        'index.html': { file: 'assets/e.js', isEntry: true, imports: ['_a.js', '_b.js'] },
        '_a.js': { file: 'assets/a.js', imports: ['_c.js'] },
        '_b.js': { file: 'assets/b.js', imports: ['_c.js'] },
        '_c.js': { file: 'assets/c.js' },
      },
      { 'assets/e.js': 'e', 'assets/a.js': 'a', 'assets/b.js': 'b', 'assets/c.js': 'c' },
    )
    expect(measure(dir).files.map((f) => f.file).sort()).toEqual(['assets/a.js', 'assets/b.js', 'assets/c.js', 'assets/e.js'])
  })

  it('ignores CSS and other non-JS files of the entry', () => {
    build(
      { 'index.html': { file: 'assets/e.js', isEntry: true, css: ['assets/e.css'], assets: ['assets/f.woff2'] } },
      { 'assets/e.js': 'e', 'assets/e.css': noise(4, 5000) },
    )
    expect(measure(dir).files).toHaveLength(1)
  })

  it('lists the Hebrew strings and the side columns as not counted', () => {
    build(
      {
        'index.html': { file: 'assets/e.js', isEntry: true, dynamicImports: ['src/i18n/he.json'] },
        'src/i18n/he.json': { file: 'assets/he-x.js', isDynamicEntry: true },
        'src/features/feed/SideColumn.tsx': { file: 'assets/Side-y.js', isDynamicEntry: true },
        'src/other.tsx': { file: 'assets/o.js', isDynamicEntry: true },
      },
      { 'assets/e.js': 'e', 'assets/he-x.js': noise(7, 3000), 'assets/Side-y.js': 's', 'assets/o.js': 'o' },
    )
    const result = measureFeedRoute(dir) as Measure & { extras: { label: string; file: string }[] }
    expect(result.files).toHaveLength(1)
    expect(result.extras.map((e) => e.file).sort()).toEqual(['assets/Side-y.js', 'assets/he-x.js'])
  })

  it('throws when there is no manifest or no entry', () => {
    expect(() => measure(dir)).toThrow(/manifest/)
    build({ 'x.js': { file: 'assets/x.js' } }, { 'assets/x.js': 'x' })
    expect(() => measure(dir)).toThrow(/entry/)
  })
})

describe('check-bundle script', () => {
  it('has a 225 KB budget (owner decision 2026-12-12)', () => {
    expect(BUDGET_BYTES).toBe(225 * 1024)
  })

  const run = () => spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' })

  it('passes under the budget and prints the total', () => {
    build({ 'index.html': { file: 'assets/e.js', isEntry: true } }, { 'assets/e.js': noise(5, 20_000) })
    const r = run()
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/ok/)
  })

  it('fails over the budget', () => {
    build({ 'index.html': { file: 'assets/e.js', isEntry: true } }, { 'assets/e.js': noise(6, 450_000) })
    const r = run()
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/FAILED/)
  })

  it('fails without a build', () => {
    const r = run()
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/npm run build/)
  })
})
