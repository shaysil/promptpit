// db:reset's safety rules. No database needed (and no `db-` prefix: that glob is the Docker-only `db` project).
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs without declarations
import { resolveResetTarget } from './db-target.mjs'

const NEON = 'postgres://u:secretpw@ep-x.neon.tech/db'

describe('resolveResetTarget', () => {
  it('defaults to the local promptpit database, with the maintenance database for CREATE DATABASE', () => {
    expect(resolveResetTarget([], {})).toMatchObject({
      database: 'promptpit',
      host: '127.0.0.1',
      url: 'postgres://promptpit:promptpit@127.0.0.1:5432/promptpit',
      adminUrl: 'postgres://promptpit:promptpit@127.0.0.1:5432/postgres',
    })
  })

  it('takes an optional database name for e2e, and rejects names that are not plain identifiers', () => {
    expect(resolveResetTarget(['pp_e2e'], {})).toMatchObject({ database: 'pp_e2e' })
    expect(resolveResetTarget(['pp_e2e'], {}).url).toContain('/pp_e2e')
    for (const bad of ['PP', 'a-b', 'a b', '1abc', 'x"; DROP DATABASE promptpit; --', 'postgres']) {
      expect(() => resolveResetTarget([bad], {})).toThrow()
    }
  })

  it('refuses a remote DATABASE_URL without echoing it', () => {
    let message = ''
    try {
      resolveResetTarget([], { DATABASE_URL: NEON })
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain('not a local database')
    expect(message).not.toContain('secretpw')
  })

  it('never accepts --remote', () => {
    expect(() => resolveResetTarget(['--remote'], { DATABASE_URL_UNPOOLED: NEON })).toThrow('never takes --remote')
  })
})

describe('scripts/db-reset.mjs', () => {
  const run = (args: string[], env: Record<string, string>) =>
    spawnSync(process.execPath, ['scripts/db-reset.mjs', ...args], {
      env: { ...process.env, ...env, PP_ALLOW_REMOTE_DB: '', VERCEL: '', RENDER: '' },
      encoding: 'utf8',
      timeout: 30_000,
    })

  it('exits 1 without connecting when DATABASE_URL is not local', () => {
    const result = run([], { DATABASE_URL: NEON })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('db:reset failed: DATABASE_URL is not a local database')
    // A connection attempt would have produced a DNS or socket error and would have named the host.
    expect(result.stderr).not.toMatch(/ENOTFOUND|ECONNREFUSED|ep-x\.neon\.tech|secretpw/)
    expect(result.stdout).toBe('')
  }, 30_000)

  it('exits 1 on --remote', () => {
    const result = run(['--remote'], { DATABASE_URL_UNPOOLED: NEON })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('never takes --remote')
  }, 30_000)
})
