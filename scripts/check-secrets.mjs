#!/usr/bin/env node
// Secret check for the production build (M9.5, SPEC §8.5/§10.4). Run after `vite build`: `node scripts/check-secrets.mjs [dir]`
// (default `dist/`), as the last step of `npm run verify`. It fails when a file in the build holds
//   - the name of a server-only variable (DATABASE_URL, BETTER_AUTH_SECRET, ...),
//   - the value of one of them that is set in process.env (non-empty),
//   - a GitHub token prefix (ghp_, github_pat_), an AWS access key id (AKIA/ASIA + 16), or a postgres URL,
//   - the string /api/data/dev/ (the dev-only routes, M2.12).
// The output holds the file path and the rule name only, never a secret value. Exit 0 = clean, 1 = a finding or no directory.
// It reads process.env, never an .env file.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Variables that only the server may know (.env.example). Their names must not appear in the browser build either. */
export const SECRET_NAMES = [
  'DATABASE_URL',
  'BETTER_AUTH_SECRET',
  'INVITE_CODE',
  'ADMIN_EMAILS',
  'GITHUB_TOKEN',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'S3_BUCKET',
  'S3_TEST_BUCKET',
]

const PATTERNS = [
  { rule: 'GitHub token (ghp_)', test: (text) => text.includes('ghp_') },
  { rule: 'GitHub token (github_pat_)', test: (text) => text.includes('github_pat_') },
  { rule: 'AWS access key id', test: (text) => /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/.test(text) },
  { rule: 'postgres URL', test: (text) => /postgres(?:ql)?:\/\//i.test(text) },
  { rule: '/api/data/dev/', test: (text) => text.includes('/api/data/dev/') },
]

// Compressed binaries cannot hold a readable secret; scanning them would only add false positives.
const BINARY_EXTENSIONS = new Set(['.woff', '.woff2', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico'])

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(full)
    else if (entry.isFile() && !BINARY_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) yield full
  }
}

/** The secret values of `env` to look for: one per non-empty variable, one per address for ADMIN_EMAILS. */
function envValues(env) {
  const values = []
  for (const name of SECRET_NAMES) {
    const raw = env[name]
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const parts = name === 'ADMIN_EMAILS' ? raw.split(',') : [raw]
    for (const part of parts) if (part.trim() !== '') values.push({ name, value: part.trim() })
  }
  return values
}

/** Findings `{ file, rule }` for every file under `dir` (paths relative to it), one per file and rule. */
export function scanDir(dir, env = process.env) {
  let isDir = false
  try {
    isDir = statSync(dir).isDirectory()
  } catch {
    // reported below
  }
  if (!isDir) throw new Error(`directory not found: ${dir}`)

  const values = envValues(env)
  const findings = []
  for (const file of walk(dir)) {
    const text = readFileSync(file, 'latin1')
    const relative = path.relative(dir, file)
    const rules = []
    for (const name of SECRET_NAMES) if (text.includes(name)) rules.push(name)
    for (const pattern of PATTERNS) if (pattern.test(text)) rules.push(pattern.rule)
    for (const { name, value } of values) {
      const rule = `value of ${name}`
      if (!rules.includes(rule) && text.includes(value)) rules.push(rule)
    }
    for (const rule of rules) findings.push({ file: relative, rule })
  }
  return findings
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const dir = path.resolve(process.argv[2] ?? path.join(root, 'dist'))
  let findings
  try {
    findings = scanDir(dir)
  } catch (error) {
    console.error(`check-secrets: ${error instanceof Error ? error.message : 'scan failed'} (run "npm run build" first)`)
    process.exit(1)
  }
  if (findings.length > 0) {
    console.error(`check-secrets: FAILED, ${findings.length} finding(s) in ${dir}`)
    for (const { file, rule } of findings) console.error(`  ${file}: ${rule}`)
    process.exit(1)
  }
  console.log(`check-secrets: ok, no secret in ${dir}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
