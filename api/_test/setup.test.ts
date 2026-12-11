import { describe, expect, it, vi } from 'vitest'

// The `server` project runs setup.ts before every test file. This imports it again, fresh, to see what it does to
// the environment (the hooks it registers are unused here).
describe('server project setup', () => {
  it('removes the VERCEL, RENDER and PP_ALLOW_REMOTE_DB opt-ins from the test process env', async () => {
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('RENDER', 'true')
    vi.stubEnv('PP_ALLOW_REMOTE_DB', '1')
    vi.resetModules()
    await import('./setup.ts')
    expect(process.env.VERCEL).toBeUndefined()
    expect(process.env.RENDER).toBeUndefined()
    expect(process.env.PP_ALLOW_REMOTE_DB).toBeUndefined()
    vi.unstubAllEnvs()
  })

  it('refuses a non-local DATABASE_URL without echoing it', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://u:secretpw@ep-x.neon.tech/db')
    vi.resetModules()
    const error = await import('./setup.ts').then(
      () => undefined,
      (e: Error) => e,
    )
    vi.unstubAllEnvs()
    expect(error?.name).toBe('ConfigError')
    expect(error?.message).not.toContain('secretpw')
  })
})
