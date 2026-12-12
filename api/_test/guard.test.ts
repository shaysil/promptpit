import { describe, expect, it } from 'vitest'
import { serverEnv } from '../_lib/env.ts'
import { guardTestEnv } from './guard.ts'

const NEON = 'postgres://u:secretpw@ep-x.neon.tech/db'

describe('guardTestEnv', () => {
  it.each([
    ['no opt-in', {}],
    ['PP_ALLOW_REMOTE_DB=1', { PP_ALLOW_REMOTE_DB: '1' }],
    ['VERCEL=1', { VERCEL: '1' }],
    ['RENDER=true', { RENDER: 'true' }],
    ['both', { VERCEL: '1', PP_ALLOW_REMOTE_DB: '1' }],
  ])('refuses a non-local DATABASE_URL (%s), without echoing it', (_label, extra) => {
    const env: Record<string, string | undefined> = { DATABASE_URL: NEON, ...extra }
    let error: Error | undefined
    try {
      guardTestEnv(env)
    } catch (e) {
      error = e as Error
    }
    expect(error?.name).toBe('ConfigError')
    expect(error?.message).not.toContain('secretpw')
    expect(error?.message).not.toContain('neon.tech')
  })

  it('removes VERCEL, RENDER and PP_ALLOW_REMOTE_DB, and keeps a local DATABASE_URL and everything else', () => {
    const local = 'postgres://promptpit:promptpit@127.0.0.1:5432/promptpit'
    const env: Record<string, string | undefined> = {
      DATABASE_URL: local,
      VERCEL: '1',
      RENDER: 'true',
      PP_ALLOW_REMOTE_DB: '1',
      GITHUB_TOKEN: 'keep',
    }
    guardTestEnv(env)
    expect(env).toEqual({ DATABASE_URL: local, GITHUB_TOKEN: 'keep' })
  })

  it('treats an unset or blank DATABASE_URL as fine', () => {
    for (const env of [{}, { DATABASE_URL: '' }, { DATABASE_URL: '  ' }]) expect(() => guardTestEnv({ ...env })).not.toThrow()
  })

  it('after the guard, serverEnv sees neither opt-in', () => {
    const env: Record<string, string | undefined> = { VERCEL: '1', RENDER: 'true', PP_ALLOW_REMOTE_DB: '1' }
    guardTestEnv(env)
    expect(serverEnv(env).deployed).toBe(false)
    expect(() => serverEnv({ ...env, DATABASE_URL: NEON })).toThrow('PP_ALLOW_REMOTE_DB')
  })
})

describe('guardTestEnv and the S3 bucket', () => {
  it.each(['promptpit-k7q2x', 'promptpit-k7q2x-dev', 'promptpit-k7q2x-test-old'])('refuses S3_BUCKET=%s, without echoing it', (bucket) => {
    let error: Error | undefined
    try {
      guardTestEnv({ S3_BUCKET: bucket })
    } catch (e) {
      error = e as Error
    }
    expect(error?.name).toBe('ConfigError')
    expect(error?.message).toContain('S3_BUCKET must be a -test bucket under tests')
    expect(error?.message).not.toContain('k7q2x')
  })

  it('accepts a -test bucket, an unset bucket and a blank one, and keeps them', () => {
    const env: Record<string, string | undefined> = { S3_BUCKET: 'promptpit-k7q2x-test' }
    expect(() => guardTestEnv(env)).not.toThrow()
    expect(env.S3_BUCKET).toBe('promptpit-k7q2x-test')
    for (const e of [{}, { S3_BUCKET: '' }, { S3_BUCKET: '  ' }]) expect(() => guardTestEnv({ ...e })).not.toThrow()
  })

  it('leaves the other S3 variables alone', () => {
    const env: Record<string, string | undefined> = { S3_TEST_BUCKET: 'promptpit-k7q2x-test', AWS_REGION: 'eu-north-1' }
    guardTestEnv(env)
    expect(env).toEqual({ S3_TEST_BUCKET: 'promptpit-k7q2x-test', AWS_REGION: 'eu-north-1' })
  })
})
