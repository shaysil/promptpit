#!/usr/bin/env node
// Builds lambda/thumbnails/dist/thumbnails.zip for the thumbnail Lambda (arm64, Node.js, Linux glibc).
// Run: `npm run lambda:build`. Needs network (npm ci from the lockfile). Uses Node built-ins and the system zip tool only.
//
// 1. copy the sources and the lockfile to a temporary folder (so this machine's node_modules never ships);
// 2. `npm ci --omit=dev --os=linux --cpu=arm64 --libc=glibc --ignore-scripts` there: the lockfile holds every
//    platform's @img/* package, and these flags pick the linux-arm64 sharp binary and its libvips, not the Windows one;
//    then `npm audit signatures` there, so the shipped binaries are signature-checked; a failure stops the build;
// 3. zip it. Windows: the system `tar -a -c -f x.zip` (bsdtar, in System32). Others: `zip`.
// The owner uploads the file: `aws lambda update-function-code --function-name <name> --zip-file fileb://lambda/thumbnails/dist/thumbnails.zip`.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FORBIDDEN, REQUIRED } from './zip-rules.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(here, 'dist')
const zipPath = path.join(dist, 'thumbnails.zip')

const SOURCES = ['index.mjs', 'thumbnail.mjs', 'package.json', 'package-lock.json', '.npmrc']
/** Lambda's own limit is 50 MB zipped; stay well inside it. */
const MAX_ZIP_BYTES = 30 * 1024 * 1024

function run(command, args, options = {}) {
  // npm is npm.cmd on Windows and needs a shell; every argument here is a fixed string or a path made by this file.
  const viaShell = command === 'npm'
  const r = viaShell
    ? spawnSync(`npm ${args.join(' ')}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: true, ...options })
    : spawnSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options })
  if (r.error || r.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed (${r.error?.message ?? `exit ${r.status}`})\n${r.stdout ?? ''}${r.stderr ?? ''}`)
  }
  return r.stdout
}

/** The zip tool: Windows ships bsdtar in System32 (Git Bash's own `tar` is GNU tar and cannot write zip). */
function zipTool(destination, cwd, entries) {
  if (process.platform === 'win32') {
    const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    run(tar, ['-a', '-c', '-f', destination, ...entries], { cwd })
    return (file) => run(tar, ['-t', '-f', file]).split(/\r?\n/).filter(Boolean)
  }
  run('zip', ['-q', '-r', destination, ...entries], { cwd })
  return (file) => run('unzip', ['-Z1', file]).split(/\r?\n/).filter(Boolean)
}

const work = mkdtempSync(path.join(tmpdir(), 'promptpit-thumbs-'))
try {
  for (const f of SOURCES) {
    if (!existsSync(path.join(here, f))) throw new Error(`lambda/thumbnails/${f} is missing`)
    copyFileSync(path.join(here, f), path.join(work, f))
  }
  console.log('npm ci --omit=dev --os=linux --cpu=arm64 --libc=glibc (temporary folder) ...')
  run('npm', ['ci', '--omit=dev', '--os=linux', '--cpu=arm64', '--libc=glibc', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: work })
  // `npm audit signatures` checks the packages that are installed. Here that is the linux-arm64 sharp binary and libvips
  // that the zip ships, which the repo's deps:check (it installs for this machine) never sees. A failure stops the build.
  console.log('npm audit signatures (the installed linux-arm64 packages) ...')
  run('npm', ['audit', 'signatures'], { cwd: work })
  // The lockfile lists @img/sharp-wasm32 with no os/cpu limit, so npm installs it on every platform. sharp tries it only
  // when no native binary loads (sharp.cjs), and the arm64 binary is present, so it is dead weight: leave it out.
  // @emnapi/runtime is needed only by sharp-wasm32 (tslib, which the AWS SDK uses, stays).
  rmSync(path.join(work, 'node_modules', '@img', 'sharp-wasm32'), { recursive: true, force: true })
  rmSync(path.join(work, 'node_modules', '@emnapi'), { recursive: true, force: true })

  mkdirSync(dist, { recursive: true })
  rmSync(zipPath, { force: true })
  const list = zipTool(zipPath, work, ['index.mjs', 'thumbnail.mjs', 'package.json', 'node_modules'])

  const entries = list(zipPath).map((e) => e.replace(/^\.\//, ''))
  const missing = REQUIRED.filter((r) => !entries.some((e) => e.startsWith(r)))
  const wrong = entries.filter((e) => FORBIDDEN.some((re) => re.test(e)))
  if (missing.length) throw new Error(`the zip lacks ${missing.join(', ')}`)
  if (wrong.length) throw new Error(`the zip holds a binary for another platform: ${wrong[0]}`)
  const bytes = statSync(zipPath).size
  if (bytes >= MAX_ZIP_BYTES) throw new Error(`the zip is ${bytes} bytes, over the ${MAX_ZIP_BYTES} byte limit`)
  console.log(`Wrote ${path.relative(process.cwd(), zipPath)}: ${(bytes / 1048576).toFixed(1)} MB, ${entries.length} entries, linux-arm64 sharp included.`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
