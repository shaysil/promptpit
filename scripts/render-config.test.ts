// render.yaml (PLAN RD.4, SPEC §8.8): the one free web service, and no value of any variable in git. The file stays flat
// so a small line reader is enough (no YAML dependency).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const lines = readFileSync(new URL('../render.yaml', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))

/** The service's own `key: value` lines (everything before `envVars:`). */
const service = new Map<string, string>()
/** Each `- key: NAME` entry of `envVars:` with its other `key: value` lines. */
const envVars: { key: string; fields: Map<string, string> }[] = []

let inEnv = false
for (const line of lines) {
  const text = line.trim().replace(/^- /, '')
  const [name, ...rest] = text.split(':')
  const value = rest.join(':').trim()
  if (text === 'envVars:') inEnv = true
  else if (!inEnv) service.set(name, value)
  else if (name === 'key') envVars.push({ key: value, fields: new Map() })
  else envVars.at(-1)?.fields.set(name, value)
}

const VARIABLES = [
  'DATABASE_URL',
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
  'INVITE_CODE',
  'ADMIN_EMAILS',
  'GITHUB_TOKEN',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  // Image storage on S3 (IM.7): set all four or none; a deployed server with none runs with uploads paused.
  'AWS_REGION',
  'S3_BUCKET',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
]

describe('render.yaml', () => {
  it('is one free Node web service that deploys on push', () => {
    expect(service.get('services')).toBe('')
    expect(service.get('type')).toBe('web')
    expect(service.get('runtime')).toBe('node')
    expect(service.get('plan')).toBe('free')
    expect(service.get('autoDeploy')).toBe('true')
    expect(service.get('branch')).toBe('phase-1')
    expect(lines.filter((line) => /^\s*-\s*type:/.test(line))).toHaveLength(1)
  })

  it('builds without a type check and starts the production server', () => {
    expect(service.get('buildCommand')).toBe('npm ci --include=dev && npx vite build')
    expect(service.get('startCommand')).toBe('npm start')
  })

  it('checks health on a route that needs no session and no database', () => {
    expect(service.get('healthCheckPath')).toBe('/api/data/health')
  })

  it('declares exactly the server variables, each `sync: false`, none with a value', () => {
    expect(envVars.map((variable) => variable.key)).toEqual(VARIABLES)
    for (const { key, fields } of envVars) {
      expect([...fields.entries()], key).toEqual([['sync', 'false']])
    }
    expect(lines.some((line) => /^\s*(?:-\s*)?value(?:FromGroup)?\s*:/.test(line))).toBe(false)
  })
})
