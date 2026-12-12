#!/usr/bin/env node
// Bundle budget for the initial feed route (M9.4, SPEC §10.2): `node scripts/check-bundle.mjs [dir]` (default `dist/`), run
// as `npm run size` after `vite build` (which writes `.vite/manifest.json`, `build.manifest` in vite.config.ts).
// It measures the JS the feed route loads before it can run: the HTML entry chunk and everything that chunk imports
// statically, each file gzipped (level 9) and summed. Lazy chunks (dynamic `import()`: the other routes, the overlays, Shiki)
// are not counted, and neither are CSS, fonts and images. Exit 0 = within the budget, 1 = over it or no build.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

/** "About 200 KB gzip or less of JS for the initial feed route" (SPEC §10.2). KB = 1024 bytes. */
export const BUDGET_BYTES = 200 * 1024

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
  return { files, total: files.reduce((sum, f) => sum + f.gzip, 0) }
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
  const line = `feed route JS ${kb(result.total)} gzip, budget ${kb(BUDGET_BYTES)}`
  if (result.total > BUDGET_BYTES) {
    console.error(`check-bundle: FAILED, ${line} (${kb(result.total - BUDGET_BYTES)} over)`)
    process.exit(1)
  }
  console.log(`check-bundle: ok, ${line}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
