#!/usr/bin/env node
// PostToolUse hook (Bash): after a command that changes dependencies, run the fast
// lockfile-only supply-chain check. Exit 2 + stderr on failure so Claude sees it and
// follows the dependency-check skill; exit 0 otherwise (including for unrelated commands).
// The full check (signatures, npm audit, repo review) runs in `npm run deps:check` / `verify`.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEP_CHANGE = /\b(npm|pnpm|yarn)\s+(i|install|add|ci|up|update|upgrade|uninstall|un|rm|remove|dedupe)\b|\bshadcn(@[\w.-]+)?\s+(add|init)\b|\bpip3?\s+install\b/

let command = ''
try {
  command = JSON.parse(readFileSync(0, 'utf8') || '{}')?.tool_input?.command ?? ''
} catch {
  process.exit(0)
}
if (!DEP_CHANGE.test(command)) process.exit(0)

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-deps.mjs')
const r = spawnSync(process.execPath, [script, '--offline'], { encoding: 'utf8', timeout: 50_000 })
if (r.status === 0) process.exit(0)
process.stderr.write(
  `Dependencies changed and the supply-chain check failed. Follow the dependency-check skill.\n${r.stdout ?? ''}${r.stderr ?? ''}`,
)
process.exit(2)
