import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { describe, expect, it } from 'vitest'
import { blobBrowserOrigin, createBlobStore } from './blob-store.ts'
import { ConfigError, isLocalDbUrl, LOCAL_DB_URL, serverEnv } from './env.ts'

const NEON = 'postgres://u:secretpw@ep-x.neon.tech/db'
// The four S3 variables of a deployed server, with a production bucket name (all four or none; none means uploads paused).
const PROD_S3 = { AWS_REGION: 'eu-north-1', S3_BUCKET: 'promptpit-x', AWS_ACCESS_KEY_ID: 'AKIAFAKE', AWS_SECRET_ACCESS_KEY: 'fake-secret-value' }

describe('isLocalDbUrl', () => {
  it.each([
    'postgres://u:p@localhost:5432/db',
    'postgres://u:p@127.0.0.1:5432/db',
    'postgres://u:p@[::1]:5432/db',
    'postgresql://u:p@LOCALHOST/db',
    LOCAL_DB_URL,
  ])('treats %s as local', (url) => {
    expect(isLocalDbUrl(url)).toBe(true)
  })

  it.each([
    NEON,
    'postgres://u:p@localhost.evil.example/db',
    'postgres://u:p@ep-x.neon.tech/db?host=localhost',
    'postgres://u:p@localhost/db?host=ep-x.neon.tech',
    'postgres://u:p@localhost/db?hostaddr=10.0.0.1',
    'postgres://u:p@127.0.0.1.nip.io/db',
    'postgres://u:p@localhost:5432@evil.example/db',
    'postgres://u:p@%2Fvar%2Frun/db',
    'postgres:///db',
    'socket://localhost/x',
    'http://localhost/db',
    'not a url',
    '',
  ])('treats %s as remote', (url) => {
    expect(isLocalDbUrl(url)).toBe(false)
  })
})

describe('serverEnv when not deployed', () => {
  it('defaults to the local container with local-only conveniences', () => {
    const env = serverEnv({})
    expect(env.databaseUrl).toBe(LOCAL_DB_URL)
    expect(env.inviteCode).toBe('local-invite')
    expect(env.devTools).toBe(true)
    expect(env.deployed).toBe(false)
    expect(env.authSecret.length).toBeGreaterThanOrEqual(32)
    expect(env.adminEmails).toEqual([])
    expect(env.githubToken).toBeUndefined()
    expect(env.authUrl).toBe('http://localhost:5173')
  })

  it('refuses a non-local DATABASE_URL, naming the opt-in but not the password', () => {
    let message = ''
    try {
      serverEnv({ DATABASE_URL: NEON })
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError)
      message = (e as Error).message
    }
    expect(message).toContain('PP_ALLOW_REMOTE_DB')
    expect(message).not.toContain('secretpw')
    expect(message).not.toContain('ep-x.neon.tech')
  })

  it('allows a non-local URL with PP_ALLOW_REMOTE_DB=1 but then needs a real secret and no default invite', () => {
    const base = { DATABASE_URL: NEON, PP_ALLOW_REMOTE_DB: '1' }
    expect(() => serverEnv(base)).toThrow('BETTER_AUTH_SECRET is not set')
    expect(() => serverEnv({ ...base, BETTER_AUTH_SECRET: 's'.repeat(32) })).toThrow('BETTER_AUTH_URL is not set')
    const env = serverEnv({ ...base, BETTER_AUTH_SECRET: 's'.repeat(32), BETTER_AUTH_URL: 'https://x.test' })
    expect(env.inviteCode).toBeUndefined()
    expect(env.devTools).toBe(false)
  })

  it('rejects a configured secret under 32 characters even with a local database', () => {
    expect(() => serverEnv({ BETTER_AUTH_SECRET: 'short' })).toThrow(
      'BETTER_AUTH_SECRET must be at least 32 characters',
    )
    expect(serverEnv({ BETTER_AUTH_SECRET: 's'.repeat(32) }).authSecret).toBe('s'.repeat(32))
  })

  it('keeps a configured invite code (trimmed) and treats blank as unset', () => {
    expect(serverEnv({ INVITE_CODE: '  cohort-7 ' }).inviteCode).toBe('cohort-7')
  })

  it('splits, trims and lowercases ADMIN_EMAILS', () => {
    expect(serverEnv({ ADMIN_EMAILS: ' Owner@X.io, ,b@y.io' }).adminEmails).toEqual([
      'owner@x.io',
      'b@y.io',
    ])
  })

  it('rejects a malformed BETTER_AUTH_URL even when not deployed', () => {
    expect(() => serverEnv({ BETTER_AUTH_URL: 'localhost:5173' })).toThrow('absolute http(s) URL')
    expect(() => serverEnv({ BETTER_AUTH_URL: 'ftp://x.test' })).toThrow('absolute http(s) URL')
  })

  it('passes optional values through', () => {
    const env = serverEnv({ GITHUB_TOKEN: 'gh', BETTER_AUTH_URL: 'https://x.test' })
    expect(env.githubToken).toBe('gh')
    expect(env.authUrl).toBe('https://x.test')
  })
})

describe('sign-in providers', () => {
  it('turns a provider on only when both of its values are set', () => {
    expect(serverEnv({}).oauth).toEqual({})
    expect(serverEnv({ GITHUB_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' }).oauth).toEqual({})
    expect(serverEnv({ GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: '   ' }).oauth).toEqual({})
    expect(
      serverEnv({ GITHUB_CLIENT_ID: ' gh-id ', GITHUB_CLIENT_SECRET: 'gh-secret', GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret' }).oauth,
    ).toEqual({ github: { clientId: 'gh-id', clientSecret: 'gh-secret' }, google: { clientId: 'g-id', clientSecret: 'g-secret' } })
    expect(serverEnv({ GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret' }).oauth).toEqual({
      google: { clientId: 'g-id', clientSecret: 'g-secret' },
    })
  })
})

describe('the committed secrets', () => {
  const e2e = parseEnv(readFileSync(new URL('../../.env.e2e', import.meta.url), 'utf8')).BETTER_AUTH_SECRET!
  const secrets = [
    ['the e2e secret', e2e],
    ['the dev default secret', serverEnv({}).authSecret],
  ] as const
  const deployed = { BETTER_AUTH_URL: 'https://app.test' }

  it.each(secrets)('refuses %s when deployed or with a non-local database, without printing it', (_, secret) => {
    for (const source of [
      { VERCEL: '1', DATABASE_URL: NEON },
      { VERCEL: '1', DATABASE_URL: LOCAL_DB_URL },
      { RENDER: 'true', DATABASE_URL: NEON },
      { DATABASE_URL: NEON, PP_ALLOW_REMOTE_DB: '1' },
    ]) {
      let thrown: unknown
      try {
        serverEnv({ ...source, ...deployed, BETTER_AUTH_SECRET: ` ${secret} ` })
      } catch (error) {
        thrown = error
      }
      expect(thrown).toBeInstanceOf(ConfigError)
      expect((thrown as Error).message).toContain('BETTER_AUTH_SECRET')
      expect((thrown as Error).message).not.toContain(secret)
    }
  })

  it.each(secrets)('allows %s when not deployed, with a local database', (_, secret) => {
    expect(serverEnv({ BETTER_AUTH_SECRET: secret }).authSecret).toBe(secret)
  })
})

describe('serverEnv when deployed (VERCEL=1)', () => {
  it('requires DATABASE_URL', () => {
    expect(() => serverEnv({ VERCEL: '1' })).toThrow('DATABASE_URL is not set')
  })

  it('requires BETTER_AUTH_SECRET', () => {
    expect(() => serverEnv({ VERCEL: '1', DATABASE_URL: NEON })).toThrow(
      'BETTER_AUTH_SECRET is not set',
    )
  })

  it('requires a secret of at least 32 characters', () => {
    expect(() =>
      serverEnv({ VERCEL: '1', DATABASE_URL: NEON, BETTER_AUTH_SECRET: 'short' }),
    ).toThrow('BETTER_AUTH_SECRET')
  })

  it('requires BETTER_AUTH_URL, as an https origin (Better Auth must never infer it from the Host header)', () => {
    const base = { VERCEL: '1', DATABASE_URL: NEON, BETTER_AUTH_SECRET: 's'.repeat(32), ...PROD_S3 }
    expect(() => serverEnv(base)).toThrow('BETTER_AUTH_URL is not set')
    expect(() => serverEnv({ ...base, BETTER_AUTH_URL: 'http://app.test' })).toThrow('BETTER_AUTH_URL must be https when deployed')
    expect(() => serverEnv({ ...base, BETTER_AUTH_URL: 'not a url' })).toThrow('absolute http(s) URL')
    expect(serverEnv({ ...base, BETTER_AUTH_URL: 'https://app.test' }).authUrl).toBe('https://app.test')
  })

  it('accepts a full configuration and turns dev tools off', () => {
    const env = serverEnv({
      VERCEL: '1',
      DATABASE_URL: NEON,
      BETTER_AUTH_SECRET: 's'.repeat(32),
      BETTER_AUTH_URL: 'https://app.test',
      ...PROD_S3,
    })
    expect(env.deployed).toBe(true)
    expect(env.devTools).toBe(false)
    expect(env.inviteCode).toBeUndefined()
  })

  it('never uses the local invite default or dev tools, even with a local URL', () => {
    const env = serverEnv({
      VERCEL: '1',
      DATABASE_URL: LOCAL_DB_URL,
      BETTER_AUTH_SECRET: 's'.repeat(32),
      BETTER_AUTH_URL: 'https://app.test',
      ...PROD_S3,
    })
    expect(env.inviteCode).toBeUndefined()
    expect(env.devTools).toBe(false)
  })
})

describe('serverEnv on Render', () => {
  const base = {
    RENDER: 'true',
    DATABASE_URL: NEON,
    BETTER_AUTH_SECRET: 's'.repeat(32),
    BETTER_AUTH_URL: 'https://app.test',
    ...PROD_S3,
  }

  it('is deployed: no dev defaults, no dev tools', () => {
    const env = serverEnv(base)
    expect(env.deployed).toBe(true)
    expect(env.devTools).toBe(false)
    expect(env.inviteCode).toBeUndefined()
  })

  it('never uses dev tools or the dev defaults, even with a local database URL', () => {
    const env = serverEnv({ ...base, DATABASE_URL: LOCAL_DB_URL })
    expect(env.devTools).toBe(false)
    expect(env.inviteCode).toBeUndefined()
    expect(() => serverEnv({ RENDER: 'true', DATABASE_URL: LOCAL_DB_URL, BETTER_AUTH_URL: 'https://app.test' })).toThrow(
      'BETTER_AUTH_SECRET is not set',
    )
  })

  it('requires DATABASE_URL, the secret and an https BETTER_AUTH_URL', () => {
    expect(() => serverEnv({ RENDER: 'true' })).toThrow('DATABASE_URL is not set')
    expect(() => serverEnv({ RENDER: 'true', DATABASE_URL: NEON })).toThrow('BETTER_AUTH_SECRET is not set')
    expect(() => serverEnv({ ...base, BETTER_AUTH_URL: undefined })).toThrow('BETTER_AUTH_URL is not set')
    expect(() => serverEnv({ ...base, BETTER_AUTH_URL: 'http://app.test' })).toThrow(
      'BETTER_AUTH_URL must be https when deployed',
    )
  })

  it.each(['false', '1', 'TRUE', ''])('RENDER=%j is not deployed', (value) => {
    expect(serverEnv({ RENDER: value }).deployed).toBe(false)
    expect(() => serverEnv({ RENDER: value, DATABASE_URL: NEON })).toThrow('PP_ALLOW_REMOTE_DB')
  })

  it('VERCEL=1 alone is still deployed', () => {
    expect(serverEnv({ ...base, RENDER: undefined, VERCEL: '1' }).deployed).toBe(true)
  })
})

describe('PP_GITHUB_FIXTURES (PLAN M6.5: e2e answers GitHub from the recorded fixtures)', () => {
  const deployed = { RENDER: 'true', DATABASE_URL: NEON, BETTER_AUTH_SECRET: 's'.repeat(32), BETTER_AUTH_URL: 'https://app.test', ...PROD_S3 }

  it('is off by default and on with 1 when not deployed', () => {
    expect(serverEnv({}).githubFixtures).toBe(false)
    expect(serverEnv({ PP_GITHUB_FIXTURES: '0' }).githubFixtures).toBe(false)
    expect(serverEnv({ PP_GITHUB_FIXTURES: '1' }).githubFixtures).toBe(true)
    expect(serverEnv(deployed).githubFixtures).toBe(false)
  })

  it('refuses to start a deployed server with it set', () => {
    expect(() => serverEnv({ ...deployed, PP_GITHUB_FIXTURES: '1' })).toThrow(ConfigError)
    expect(() => serverEnv({ ...deployed, VERCEL: '1', RENDER: undefined, PP_GITHUB_FIXTURES: '1' })).toThrow('PP_GITHUB_FIXTURES')
  })
})

describe('serverEnv image storage (S3)', () => {
  const dev = { AWS_REGION: 'eu-north-1', S3_BUCKET: 'promptpit-x-dev', AWS_ACCESS_KEY_ID: 'AKIAFAKE', AWS_SECRET_ACCESS_KEY: 'fake-secret-value' }
  const deployed = { RENDER: 'true', DATABASE_URL: NEON, BETTER_AUTH_SECRET: 's'.repeat(32), BETTER_AUTH_URL: 'https://app.test', ...PROD_S3 }

  /** The message of the error `fn` throws; fails the test when nothing is thrown. */
  const messageOf = (fn: () => unknown): string => {
    try {
      fn()
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError)
      return (e as Error).message
    }
    throw new Error('did not throw')
  }

  it('is undefined when the four variables are unset and the server is not deployed', () => {
    const env = serverEnv({})
    expect(env.s3).toBeUndefined()
    expect(env.blobStore).toBe('s3')
  })

  it('reads the four variables, and S3_TEST_BUCKET when it is set', () => {
    expect(serverEnv(dev).s3).toEqual({ region: 'eu-north-1', bucket: 'promptpit-x-dev', testBucket: undefined, accessKeyId: 'AKIAFAKE', secretAccessKey: 'fake-secret-value' })
    expect(serverEnv({ ...dev, S3_TEST_BUCKET: 'promptpit-x-test' }).s3?.testBucket).toBe('promptpit-x-test')
  })

  it.each(['AWS_REGION', 'S3_BUCKET', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'])('when %s is missing it throws naming it, deployed or not', (name) => {
    expect(() => serverEnv({ ...dev, [name]: undefined })).toThrow(`${name} is not set`)
    expect(() => serverEnv({ ...deployed, [name]: undefined })).toThrow(`${name} is not set`)
    expect(() => serverEnv({ ...dev, [name]: '  ' })).toThrow(`${name} is not set`)
  })

  it('a deployed server with none of the four variables starts with S3 off (uploads paused)', () => {
    const { AWS_REGION: _r, S3_BUCKET: _b, AWS_ACCESS_KEY_ID: _k, AWS_SECRET_ACCESS_KEY: _s, ...noS3 } = deployed
    const env = serverEnv(noS3)
    expect(env.deployed).toBe(true)
    expect(env.s3).toBeUndefined()
    expect(blobBrowserOrigin(env)).toBeUndefined()
    expect(() => createBlobStore(env)).toThrow(ConfigError)
  })

  it('a deployed server with only some of the four variables throws, naming the missing one', () => {
    const base = { RENDER: 'true', DATABASE_URL: NEON, BETTER_AUTH_SECRET: 's'.repeat(32), BETTER_AUTH_URL: 'https://app.test' }
    expect(() => serverEnv({ ...base, AWS_REGION: 'eu-north-1', AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b' })).toThrow('S3_BUCKET is not set')
    expect(() => serverEnv({ ...base, S3_BUCKET: 'promptpit-x' })).toThrow('AWS_REGION is not set')
  })

  it('a deployed server refuses a -dev or -test bucket; a local one refuses any other name', () => {
    expect(() => serverEnv({ ...deployed, S3_BUCKET: 'promptpit-x-dev' })).toThrow('S3_BUCKET')
    expect(() => serverEnv({ ...deployed, S3_BUCKET: 'promptpit-x-test' })).toThrow('S3_BUCKET')
    expect(serverEnv(deployed).s3?.bucket).toBe('promptpit-x')
    expect(() => serverEnv({ ...dev, S3_BUCKET: 'promptpit-x' })).toThrow('S3_BUCKET')
    expect(serverEnv({ ...dev, S3_BUCKET: 'promptpit-x-test' }).s3?.bucket).toBe('promptpit-x-test')
  })

  it('refuses an S3_TEST_BUCKET that is not a -test bucket', () => {
    expect(() => serverEnv({ ...dev, S3_TEST_BUCKET: 'promptpit-x' })).toThrow('S3_TEST_BUCKET')
  })

  it('refuses a BLOB_STORE other than s3 or db', () => {
    expect(serverEnv({ ...dev, BLOB_STORE: 'db' }).blobStore).toBe('db')
    expect(() => serverEnv({ ...dev, BLOB_STORE: 'minio' })).toThrow('BLOB_STORE')
  })

  it('never puts a value in an error message', () => {
    const messages = [
      messageOf(() => serverEnv({ ...deployed, S3_BUCKET: 'promptpit-x-dev' })),
      messageOf(() => serverEnv({ ...dev, S3_BUCKET: 'promptpit-secretname' })),
      messageOf(() => serverEnv({ ...dev, S3_TEST_BUCKET: 'promptpit-secretname' })),
      messageOf(() => serverEnv({ ...dev, AWS_SECRET_ACCESS_KEY: undefined })),
      messageOf(() => serverEnv({ ...dev, BLOB_STORE: 'secretname' })),
    ]
    for (const message of messages) {
      expect(message).not.toMatch(/secretname|fake-secret-value|AKIAFAKE|promptpit-x/)
    }
  })
})
