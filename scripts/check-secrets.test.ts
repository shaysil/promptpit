// M9.5: `check-secrets` must fail on a build that carries a server secret (name, value or token shape), a database URL or
// the dev-only route prefix, and pass on a clean one. Every case writes to a temp directory, never the real dist/.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs without declarations
import { SECRET_NAMES, scanDir } from './check-secrets.mjs'

type Finding = { file: string; rule: string }
const scan = scanDir as (dir: string, env?: Record<string, string | undefined>) => Finding[]

const SCRIPT = join(import.meta.dirname, 'check-secrets.mjs')
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pp-secrets-'))
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>PromptPit</title>')
  writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'const a=1;fetch("/api/data/feed");export{a}')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const put = (name: string, content: string): void => writeFileSync(join(dir, 'assets', name), content)

describe('scanDir', () => {
  it('passes on a clean build', () => {
    expect(scan(dir, {})).toEqual([])
  })

  it('fails on a GitHub token shape', () => {
    put('a.js', 'x="github_pat_abc"')
    put('b.js', 'x="ghp_abcdef"')
    const findings = scan(dir, {})
    expect(findings.map((f) => f.file).sort()).toEqual([join('assets', 'a.js'), join('assets', 'b.js')])
  })

  it('fails on a postgres URL, either scheme', () => {
    put('a.js', 'x="postgres://u:p@h/db"')
    put('b.js', 'x="postgresql://u:p@h/db"')
    expect(scan(dir, {})).toHaveLength(2)
  })

  it('fails on the dev route prefix', () => {
    put('a.js', 'fetch("/api/data/dev/act-as")')
    expect(scan(dir, {})).toEqual([{ file: join('assets', 'a.js'), rule: '/api/data/dev/' }])
  })

  it('fails on an AWS access key id (AKIA and ASIA)', () => {
    put('a.js', 'x="AKIAIOSFODNN7EXAMPLE"')
    put('b.js', 'x="ASIAIOSFODNN7EXAMPLE"')
    expect(scan(dir, {})).toHaveLength(2)
  })

  it('does not flag a word that only starts like a key id', () => {
    put('a.js', 'x="AKIA_NOT_A_KEY and ASIAN"')
    expect(scan(dir, {})).toEqual([])
  })

  it.each(SECRET_NAMES as string[])('fails on the name %s', (name) => {
    put('a.js', `process.env.${name}`)
    expect(scan(dir, {})).toContainEqual({ file: join('assets', 'a.js'), rule: name })
  })

  it('lists the names the task requires', () => {
    expect(SECRET_NAMES).toEqual(
      expect.arrayContaining([
        'GITHUB_TOKEN',
        'DATABASE_URL',
        'DATABASE_URL_UNPOOLED',
        'BETTER_AUTH_SECRET',
        'INVITE_CODE',
        'ADMIN_EMAILS',
        'GITHUB_CLIENT_ID',
        'GITHUB_CLIENT_SECRET',
        'GOOGLE_CLIENT_ID',
        'GOOGLE_CLIENT_SECRET',
        'AWS_ACCESS_KEY_ID',
        'AWS_SECRET_ACCESS_KEY',
        'S3_BUCKET',
        'S3_TEST_BUCKET',
      ]),
    )
  })

  it('fails on the value of a secret set in the environment, and reports the name only', () => {
    put('a.js', 'x="correct-horse-battery"')
    const findings = scan(dir, { INVITE_CODE: 'correct-horse-battery', GITHUB_TOKEN: '' })
    expect(findings).toEqual([{ file: join('assets', 'a.js'), rule: 'value of INVITE_CODE' }])
    expect(JSON.stringify(findings)).not.toContain('correct-horse')
  })

  it('matches a short secret only as a whole token', () => {
    put('a.js', 'x="the demoted team, join-us"')
    expect(scan(dir, { INVITE_CODE: 'demo' })).toEqual([])
    expect(scan(dir, { INVITE_CODE: 'join' })).toEqual([])
    put('b.js', 'x="demo"')
    expect(scan(dir, { INVITE_CODE: 'demo' })).toEqual([{ file: join('assets', 'b.js'), rule: 'value of INVITE_CODE' }])
  })

  it('checks ids and bucket names by name only, not by value', () => {
    put('a.js', 'x="promptpit promptpit-assets 12345-client-id"')
    const env = { S3_BUCKET: 'promptpit', S3_TEST_BUCKET: 'promptpit-assets', GITHUB_CLIENT_ID: '12345-client-id', AWS_REGION: 'eu' }
    expect(scan(dir, env)).toEqual([])
  })

  it('finds a non-ASCII value, as written and URL-encoded', () => {
    put('a.js', 'x="סיסמה-סודית-123"')
    put('b.js', `x="${encodeURIComponent('סיסמה-סודית-123')}"`)
    const findings = scan(dir, { BETTER_AUTH_SECRET: 'סיסמה-סודית-123' })
    expect(findings.map((f) => f.file).sort()).toEqual([join('assets', 'a.js'), join('assets', 'b.js')])
  })

  it('finds a value with a quote in its JSON-escaped form', () => {
    put('a.js', String.raw`x={"k":"pa\"ss\\word-long"}`)
    expect(scan(dir, { INVITE_CODE: 'pa"ss\\word-long' })).toEqual([{ file: join('assets', 'a.js'), rule: 'value of INVITE_CODE' }])
  })

  it('matches ADMIN_EMAILS ignoring case', () => {
    put('a.js', 'x="Owner@Example.COM"')
    expect(scan(dir, { ADMIN_EMAILS: 'owner@example.com' })).toEqual([{ file: join('assets', 'a.js'), rule: 'value of ADMIN_EMAILS' }])
  })

  it('checks each address of ADMIN_EMAILS', () => {
    put('a.js', 'x="owner@example.com"')
    const findings = scan(dir, { ADMIN_EMAILS: 'first@example.com, owner@example.com' })
    expect(findings).toEqual([{ file: join('assets', 'a.js'), rule: 'value of ADMIN_EMAILS' }])
  })

  it('ignores an empty or whitespace value', () => {
    expect(scan(dir, { INVITE_CODE: '', ADMIN_EMAILS: '  ', S3_BUCKET: undefined })).toEqual([])
  })

  it('finds a secret in a nested directory and in HTML or JSON', () => {
    mkdirSync(join(dir, 'assets', 'deep'))
    writeFileSync(join(dir, 'assets', 'deep', 'm.json'), '{"k":"DATABASE_URL"}')
    writeFileSync(join(dir, 'index.html'), '<script>"/api/data/dev/x"</script>')
    expect(scan(dir, {}).map((f) => f.file).sort()).toEqual([join('assets', 'deep', 'm.json'), 'index.html'])
  })

  it('reports one finding per file and rule, not per occurrence', () => {
    put('a.js', 'GITHUB_TOKEN GITHUB_TOKEN GITHUB_TOKEN')
    expect(scan(dir, {})).toHaveLength(1)
  })

  it('throws when the directory is missing', () => {
    expect(() => scan(join(dir, 'nope'), {})).toThrow(/not found/)
  })
})

describe('check-secrets command', () => {
  const run = (target: string, env: Record<string, string> = {}) =>
    spawnSync(process.execPath, [SCRIPT, target], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', ...env } })

  it('exits 0 on a clean directory', () => {
    const result = run(dir)
    expect(result.status).toBe(0)
  })

  it('exits 1 and names the file and rule, never the value', () => {
    put('a.js', 'x="postgres://u:topsecretpw@h/db"')
    const result = run(dir)
    expect(result.status).toBe(1)
    const output = result.stdout + result.stderr
    expect(output).toContain('a.js')
    expect(output).toContain('postgres URL')
    expect(output).not.toContain('topsecretpw')
  })

  it('does not print an environment value that it found', () => {
    put('a.js', 'x="s3cr3t-value-9999"')
    const result = run(dir, { BETTER_AUTH_SECRET: 's3cr3t-value-9999' })
    expect(result.status).toBe(1)
    expect(result.stdout + result.stderr).toContain('BETTER_AUTH_SECRET')
    expect(result.stdout + result.stderr).not.toContain('s3cr3t-value-9999')
  })

  it('exits 1 when the directory is missing', () => {
    expect(run(join(dir, 'nope')).status).toBe(1)
  })
})
