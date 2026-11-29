#!/usr/bin/env node
// PostToolUse hook (Edit|Write): lint the one file that was just changed.
// Reads the hook JSON from stdin and uses tool_input.file_path.
// Exit 2 + stderr on lint problems (Claude sees them); exit 0 otherwise.
// Fast by design: one file, no typecheck (that runs at task end via `npm run check`).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const LINTABLE = new Set(['.ts', '.tsx', '.js', '.mjs'])
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd()

let filePath
try {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
  filePath = input?.tool_input?.file_path
} catch {
  process.exit(0) // malformed hook input: never block the edit
}
if (!filePath || !LINTABLE.has(path.extname(filePath))) process.exit(0)

const abs = path.resolve(root, filePath)
const rel = path.relative(root, abs)
if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).includes('node_modules')) {
  process.exit(0) // outside the project or a dependency
}
if (!existsSync(abs)) process.exit(0)

// Prefer the project's oxlint, fall back to ESLint. Resolve the package's JS entry so the
// script runs through `node` on every platform (no .cmd shims, no shell).
const require = createRequire(path.join(root, 'package.json'))
function resolveBin(pkg, binName) {
  try {
    const pkgJsonPath = require.resolve(`${pkg}/package.json`)
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8'))
    const bin = typeof pkgJson.bin === 'string' ? pkgJson.bin : pkgJson.bin?.[binName]
    return bin ? path.join(path.dirname(pkgJsonPath), bin) : undefined
  } catch {
    return undefined
  }
}

const oxlint = resolveBin('oxlint', 'oxlint')
const eslint = oxlint ? undefined : resolveBin('eslint', 'eslint')
const bin = oxlint ?? eslint
if (!bin) process.exit(0) // no linter installed yet (pre-scaffold)

const result = spawnSync(process.execPath, [bin, rel], { cwd: root, encoding: 'utf8', timeout: 50_000 })
const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()

// oxlint and eslint both exit 1 when they report errors.
if (result.status !== 0) {
  process.stderr.write(`Lint problems in ${rel}:\n${output}\n`)
  process.exit(2)
}
process.exit(0)
