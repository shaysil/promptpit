#!/usr/bin/env node
// Bundle budget for the initial feed route (M9.4, SPEC §10.2): `node scripts/check-bundle.mjs [dir]` (default `dist/`), run
// as `npm run size` after `vite build` (which writes `.vite/manifest.json`, `build.manifest` in vite.config.ts).
// It measures the JS the feed route loads before it can run: the HTML entry chunk and everything that chunk imports
// statically, each file gzipped (level 9) and summed. Lazy chunks (dynamic `import()`: the other routes, the overlays, Shiki)
// are not counted, and neither are CSS, fonts and images. Two lazy parts that a first load can still fetch are not in
// the sum either, and the output lists them as "not counted": the Hebrew strings (a Hebrew first paint loads them
// before it renders) and the home side columns (from 1120 px). Exit 0 = within the budget, 1 = over it or no build.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

/**
 * The budget for the JS of the initial feed route. SPEC §10.2 said "about 200 KB gzip"; owner decision 2026-12-12: 225 KB,
 * because the floor is about 205 KB (react-dom, react-router, zod, i18next). KB = 1024 bytes.
 */
export const BUDGET_BYTES = 225 * 1024

/** The entry chunk and its static imports, with the gzip size of each file; throws when there is no manifest or entry. */
export function measureFeedRoute(dir) {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(path.join(dir, '.vite', 'manifest.json'), 'utf8'))
  } catch {
    throw new Error(`no Vite manifest in ${dir}/.vite`)
  }
  const entryKey = Object.keys(manifest).find((key) => manifest[key].isEntry)
  if (!entryKey) throw new Error('no entry chunk in the manifest')

  const seen = new Set()
  const stack = [entryKey]
  while (stack.length > 0) {
    const key = stack.pop()
    if (seen.has(key)) continue
    seen.add(key)
    for (const next of manifest[key]?.imports ?? []) stack.push(next)
  }

  const files = [...seen]
    .map((key) => manifest[key]?.file)
    .filter((file) => typeof file === 'string' && file.endsWith('.js'))
    .map((file) => ({ file, gzip: gzipSync(readFileSync(path.join(dir, file)), { level: 9 }).length }))
    .sort((a, b) => b.gzip - a.gzip)
  return { files, total: files.reduce((sum, f) => sum + f.gzip, 0), extras: extraChunks(dir, manifest) }
}

/** Lazy chunks that the first load of some people fetches at once, with their gzip size (see the header). */
function extraChunks(dir, manifest) {
  const wanted = [
    { label: 'Hebrew strings', test: (key) => /(^|\/)he\.json$/.test(key) },
    { label: 'home side column', test: (key) => /features\/feed\/(SideColumn|ProfileSummary)\.tsx$/.test(key) },
  ]
  return Object.entries(manifest).flatMap(([key, chunk]) => {
    const hit = wanted.find((w) => w.test(key))
    if (!hit || typeof chunk.file !== 'string' || !chunk.file.endsWith('.js')) return []
    return [{ label: hit.label, file: chunk.file, gzip: gzipSync(readFileSync(path.join(dir, chunk.file)), { level: 9 }).length }]
  })
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const dir = path.resolve(process.argv[2] ?? path.join(root, 'dist'))
  let result
  try {
    result = measureFeedRoute(dir)
  } catch (error) {
    console.error(`check-bundle: ${error instanceof Error ? error.message : 'measure failed'} (run "npm run build" first)`)
    process.exit(1)
  }
  for (const { file, gzip } of result.files) console.log(`  ${kb(gzip).padStart(9)}  ${file}`)
  for (const { label, file, gzip } of result.extras) console.log(`  ${kb(gzip).padStart(9)}  ${file} (not counted: ${label})`)
  const line = `feed route JS ${kb(result.total)} gzip, budget ${kb(BUDGET_BYTES)}`
  if (result.total > BUDGET_BYTES) {
    console.error(`check-bundle: FAILED, ${line} (${kb(result.total - BUDGET_BYTES)} over)`)
    process.exit(1)
  }
  console.log(`check-bundle: ok, ${line}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
