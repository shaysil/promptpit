import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs without declarations
import { resolveMigrationTarget } from './db-target.mjs'

const LOCAL = 'postgres://promptpit:promptpit@127.0.0.1:5432/promptpit'
const NEON = 'postgres://u:secretpw@ep-x.neon.tech/db'

describe('resolveMigrationTarget', () => {
  it('defaults to the local container', () => {
    expect(resolveMigrationTarget([], {})).toMatchObject({ url: LOCAL, remote: false, host: '127.0.0.1' })
  })

  it('refuses a remote DATABASE_URL without --remote, without echoing it', () => {
    let message = ''
    try {
      resolveMigrationTarget([], { DATABASE_URL: NEON })
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain('--remote')
    expect(message).not.toContain('secretpw')
  })

  it('--remote uses the unpooled URL and reveals only the host', () => {
    const target = resolveMigrationTarget(['--remote'], {
      DATABASE_URL: 'postgres://pooled/ignored',
      DATABASE_URL_UNPOOLED: NEON,
    })
    expect(target).toMatchObject({ url: NEON, remote: true, host: 'ep-x.neon.tech' })
    expect(target.host).not.toContain('secretpw')
  })

  it('--remote without DATABASE_URL_UNPOOLED fails', () => {
    expect(() => resolveMigrationTarget(['--remote'], { DATABASE_URL: NEON })).toThrow(
      'DATABASE_URL_UNPOOLED is not set',
    )
  })
})
