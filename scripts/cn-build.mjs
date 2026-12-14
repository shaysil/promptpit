#!/usr/bin/env node
// Compiles the merge tables of `cn` for this app (SPEC §10.2): `npm run cn:build` writes src/lib/cn-tables.ts from the classes
// that src/ uses, the `@theme` scales of src/design/tokens.css and the extension in src/lib/cn-theme.ts. `--check` writes
// nothing and exits 1 when the committed file is out of date (the test scripts/cn-build.test.ts does the same).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'cn/build'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const TABLES = 'src/lib/cn-tables.ts'

/** The tables without line endings and the header comment (it names the output file, which differs for a check). */
export const tablesBody = (source) => source.replace(/\r\n/g, '\n').replace(/^(?:\/\/.*\n)+/, '')

/** Builds the tables into `out` (default: the committed file). Returns the emitted source. */
export async function buildCnTables(out = path.join(root, TABLES)) {
  const config = path.join(root, 'scripts/cn-config.mjs')
  const result = await build({
    cwd: root,
    content: ['src/**/*.{ts,tsx}'],
    out,
    config,
    css: 'src/design/tokens.css',
  })
  return { source: result.source, warnings: result.warnings }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  const target = check ? path.join(process.env.TEMP ?? process.env.TMPDIR ?? '.', 'cn-tables.check.ts') : undefined
  const { source, warnings } = await buildCnTables(target)
  for (const warning of warnings) console.warn(`cn-build: ${warning}`)
  if (check) {
    if (tablesBody(readFileSync(path.join(root, TABLES), 'utf8')) !== tablesBody(source)) {
      console.error(`cn-build: ${TABLES} is out of date, run "npm run cn:build"`)
      process.exit(1)
    }
  }
  console.log(check ? `cn-build: ${TABLES} is up to date` : `cn-build: wrote ${TABLES}`)
}
