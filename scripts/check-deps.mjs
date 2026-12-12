#!/usr/bin/env node
// Dependency supply-chain check. Run: `npm run deps:check` (add `-- --offline` to skip network checks).
// Policy (reviewed direct deps, allowed install scripts): scripts/deps-policy.json.
// How to handle failures and vet new packages: .claude/skills/dependency-check/SKILL.md.
// Exit 0 = all checks passed, 1 = at least one failure.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const offline = process.argv.includes('--offline')
const readJson = (f) => JSON.parse(readFileSync(path.join(root, f), 'utf8'))

const policy = readJson('scripts/deps-policy.json')
const REGISTRY = policy.registry // e.g. https://registry.npmjs.org/
const REGISTRY_HOST = new URL(REGISTRY).host

const results = [] // { name, ok, lines }
function report(name, problems, info = []) {
  results.push({ name, ok: problems.length === 0, lines: problems.length ? problems : info })
}

// npm is npm.cmd on Windows, so this needs a shell. Every argument passed here is a fixed
// string from this file (never user or package input), so joining them is safe.
function npm(args, cwd = root) {
  const r = spawnSync(`npm ${args.join(' ')}`, { cwd, encoding: 'utf8', shell: true, timeout: 180_000 })
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), stdout: r.stdout ?? '' }
}

// "git+https://github.com/Foo/bar.git" / "ssh://git@github.com/foo/bar" -> "github.com/foo/bar"
function normalizeRepo(url) {
  if (!url) return ''
  return url
    .trim()
    .replace(/^git\+/, '')
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/^git@/, '')
    .replace(/^github\.com:/, 'github.com/')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
    .replace(/#.*$/, '')
    .toLowerCase()
}

// Projects with their own package.json and lockfile. The Lambda (IM.12) ships separately, so it is checked on its own.
const PROJECTS = [
  { dir: '', label: '' },
  { dir: 'lambda/thumbnails', label: ' (lambda/thumbnails)' },
]
const directOf = (dir) => {
  const p = readJson(path.posix.join(dir, 'package.json').replace(/^\//, ''))
  return { ...p.dependencies, ...p.devDependencies }
}
const allDirect = new Set(PROJECTS.flatMap((p) => Object.keys(directOf(p.dir))))

// ---- 1. Registry configuration -------------------------------------------------------
// Once per project, run in that folder: npm reads the folder's own .npmrc, so a `registry=` line in
// lambda/thumbnails/.npmrc is seen here and not hidden by the root config.
{
  const problems = []
  const info = []
  for (const { dir, label } of PROJECTS) {
    const cwd = path.join(root, dir)
    const reg = npm(['config', 'get', 'registry'], cwd).stdout.trim()
    if (reg.replace(/\/?$/, '/') !== REGISTRY) problems.push(`npm registry is "${reg}", expected ${REGISTRY}${label}`)
    const list = npm(['config', 'list', '--json'], cwd)
    try {
      const cfg = JSON.parse(list.stdout)
      for (const [k, v] of Object.entries(cfg)) {
        if (k.endsWith(':registry') && String(v).replace(/\/?$/, '/') !== REGISTRY) {
          problems.push(`scoped registry override ${k}=${v}${label}`)
        }
      }
    } catch {
      problems.push(`could not read \`npm config list --json\`${label}`)
    }
    info.push(`registry${label}: ${reg}`)
  }
  report('Registry is the official npm registry', problems, info)
}

// ---- 1b. Install scripts are disabled (owner decision 2026-11-29) -------------------------
{
  const problems = []
  const npmrcPath = path.join(root, '.npmrc')
  const npmrc = existsSync(npmrcPath) ? readFileSync(npmrcPath, 'utf8') : ''
  if (!/^\s*ignore-scripts\s*=\s*true\s*$/m.test(npmrc)) problems.push('project .npmrc does not set ignore-scripts=true')
  const effective = npm(['config', 'get', 'ignore-scripts']).stdout.trim()
  if (effective !== 'true' && problems.length === 0) {
    problems.push(`effective ignore-scripts is "${effective}": an env var (npm_config_ignore_scripts) or other config overrides .npmrc`)
  }
  for (const { dir, label } of PROJECTS.slice(1)) {
    // npm reads only the project folder's own .npmrc for an install there, so the Lambda needs its own line.
    const p = path.join(root, dir, '.npmrc')
    if (!/^\s*ignore-scripts\s*=\s*true\s*$/m.test(existsSync(p) ? readFileSync(p, 'utf8') : '')) {
      problems.push(`${dir}/.npmrc does not set ignore-scripts=true`)
    }
  }
  report('Package install scripts are disabled', problems, ['ignore-scripts=true'])
}

for (const { dir, label } of PROJECTS) {
  // ---- 2. package.json specs and lockfile sync ------------------------------------------
  const rel = (f) => path.posix.join(dir, f)
  const pkg = readJson(rel('package.json'))
  const lock = readJson(rel('package-lock.json'))
  const direct = { ...pkg.dependencies, ...pkg.devDependencies }
  {
    const problems = []
    const allowedSpecs = policy.allowedNonRegistrySpecs ?? {}
    for (const [name, spec] of Object.entries(direct)) {
      const nonRegistry = /^(git|git\+|https?:|file:|link:|github:|gitlab:|bitbucket:|npm:)/.test(spec) || /^[^@][^/]*\/[^/]+/.test(spec)
      if (nonRegistry && allowedSpecs[name] !== spec) problems.push(`${name}: non-registry spec "${spec}" (not in allowedNonRegistrySpecs)`)
    }
    const lockRoot = lock.packages?.[''] ?? {}
    for (const field of ['dependencies', 'devDependencies']) {
      const a = pkg[field] ?? {}
      const b = lockRoot[field] ?? {}
      for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (a[n] !== b[n]) problems.push(`${field}.${n}: package.json "${a[n]}" vs lockfile "${b[n]}" (run npm install)`)
      }
    }
    if (lock.lockfileVersion < 3) problems.push(`lockfileVersion ${lock.lockfileVersion}; expected 3`)
    report('package.json uses registry versions and matches the lockfile' + label, problems, [`${Object.keys(direct).length} direct dependencies`])
  }

  // ---- 3. Every locked package: official source + sha512 integrity ------------------------
  const entries = Object.entries(lock.packages ?? {}).filter(([k]) => k !== '')
  {
    const problems = []
    let bundled = 0
    for (const [k, v] of entries) {
      if (v.link) {
        problems.push(`${k}: symlinked package (link: true)`)
        continue
      }
      if (v.inBundle) {
        bundled++ // shipped inside its parent tarball; covered by the parent's integrity hash
        continue
      }
      let host = '(none)'
      let protocol = ''
      try {
        const u = new URL(v.resolved)
        host = u.host
        protocol = u.protocol
      } catch {}
      if (host !== REGISTRY_HOST || protocol !== 'https:') problems.push(`${k}: resolved from "${v.resolved ?? 'nowhere'}"`)
      if (!v.integrity?.startsWith('sha512-')) problems.push(`${k}: missing or weak integrity "${v.integrity ?? ''}"`)
    }
    report('Every locked package comes from the registry with a sha512 hash' + label, problems, [
      `${entries.length - bundled} packages from ${REGISTRY_HOST}, ${bundled} bundled inside a parent package`,
    ])
  }

  // ---- 4. Install scripts (preinstall/install/postinstall) need explicit approval --------------
  {
    const problems = []
    const allowed = policy.allowedInstallScripts ?? {}
    const found = []
    for (const [k, v] of entries) {
      if (!v.hasInstallScript) continue
      const name = k.replace(/^.*node_modules\//, '')
      found.push(`${name}@${v.version}`)
      if (!allowed[name]) problems.push(`${name}@${v.version} runs an install script and is not in allowedInstallScripts`)
    }
    report('Only approved packages run install scripts' + label, problems, [found.length ? `approved: ${found.join(', ')}` : 'none'])
  }

  // ---- 5. Direct dependencies are reviewed, and their source repo hasn't changed --------------
  const installedVersion = (name) => {
    const p = path.join(root, dir, 'node_modules', name, 'package.json')
    return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).version : lock.packages?.[`node_modules/${name}`]?.version
  }
  {
    const problems = []
    const info = []
    const reviewed = policy.reviewed ?? {}
    const unreviewed = Object.keys(direct).filter((n) => !reviewed[n])
    for (const n of unreviewed) problems.push(`${n}: NEW direct dependency, not reviewed (vet it with the dependency-check skill)`)
    for (const n of Object.keys(reviewed)) if (!allDirect.has(n)) info.push(`note: ${n} is in the policy but no longer a dependency (remove it)`)

    if (!offline) {
      const names = Object.keys(direct)
      const meta = {}
      for (let i = 0; i < names.length; i += 8) {
        await Promise.all(
          names.slice(i, i + 8).map(async (n) => {
            const v = installedVersion(n)
            try {
              const res = await fetch(`${REGISTRY}${n.replace('/', '%2F')}/${v}`, { signal: AbortSignal.timeout(15_000) })
              meta[n] = res.ok ? { v, m: await res.json() } : { v, error: `HTTP ${res.status}` }
            } catch (e) {
              meta[n] = { v, error: String(e.message ?? e) }
            }
          }),
        )
      }
      for (const n of names) {
        const { v, m, error } = meta[n]
        if (error) {
          problems.push(`${n}@${v}: registry lookup failed (${error})`)
          continue
        }
        const repo = normalizeRepo(typeof m.repository === 'string' ? m.repository : m.repository?.url)
        const lockIntegrity = lock.packages?.[`node_modules/${n}`]?.integrity
        if (lockIntegrity && m.dist?.integrity !== lockIntegrity) problems.push(`${n}@${v}: lockfile integrity differs from the registry`)
        if (reviewed[n] && reviewed[n].repo !== repo) {
          problems.push(`${n}@${v}: source repo is now "${repo}", reviewed as "${reviewed[n].repo}" (possible takeover; re-vet)`)
        }
        if (!reviewed[n]) {
          problems.push(`  ${n}@${v} repo=${repo || '(none)'} provenance=${m.dist?.attestations ? 'yes' : 'no'} publisher=${m._npmUser?.name ?? '?'}`)
        }
      }
    }
    report('Direct dependencies are reviewed and still point at the reviewed repo' + label, problems, [
      `${Object.keys(direct).length} reviewed${offline ? ' (repo check skipped: --offline)' : ', source repos unchanged'}`,
      ...info,
    ])
  }

  // ---- 6 + 7. Registry signatures/provenance and known vulnerabilities (network) ---------------
  if (!offline) {
    const sig = npm(['audit', 'signatures'], path.join(root, dir))
    const sigLines = sig.out.split(/\r?\n/).filter((l) => /signature|attestation|invalid|missing/i.test(l))
    report('Registry signatures verify' + label, sig.status === 0 ? [] : [sig.out], sigLines)

    const level = policy.auditLevel ?? 'moderate'
    const audit = npm(['audit', `--audit-level=${level}`], path.join(root, dir))
    const auditTail = audit.out.split(/\r?\n/).filter(Boolean).slice(-3)
    report(`No known vulnerabilities at "${level}" or above${label}`, audit.status === 0 ? [] : [audit.out], auditTail)
  }
}

// ---- 8. Other ecosystems --------------------------------------------------------------
{
  const pyFiles = ['requirements.txt', 'pyproject.toml', 'Pipfile', 'poetry.lock', 'uv.lock'].filter((f) => existsSync(path.join(root, f)))
  report(
    'No unchecked package managers',
    pyFiles.map((f) => `${f} found: Python dependencies are not covered by this script (see the skill)`),
    ['npm only (no Python manifests)'],
  )
}

// ---- Summary ------------------------------------------------------------------------
let failed = 0
for (const r of results) {
  if (!r.ok) failed++
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`)
  for (const l of r.lines) console.log(`      ${l}`)
}
if (offline) console.log('NOTE  --offline: registry signatures, npm audit and repo checks were skipped')
console.log(failed ? `\n${failed} check(s) failed.` : '\nAll dependency checks passed.')
process.exit(failed ? 1 : 0)
