import { describe, expect, it } from 'vitest'
import { GET, POST } from '../auth/index.ts'

describe('api/auth/index.ts', () => {
  it('exports GET and POST and needs no database to refuse what is not an auth endpoint', async () => {
    expect(typeof GET).toBe('function')
    expect(typeof POST).toBe('function')
    const res = await GET(new Request('http://localhost:5173/api/auth/does-not-exist'))
    expect(res.status).toBe(404)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('not_found')
    expect((await GET(new Request('https://app.test/api/auth?__path=admin%2Flist-users'))).status).toBe(404)
  })

  it('refuses a cross-origin write before anything else', async () => {
    const res = await POST(
      new Request('http://localhost:5173/api/auth/sign-in/email', { method: 'POST', headers: { origin: 'https://evil.test' }, body: '{}' }),
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: { reason?: string } }).error.reason).toBe('bad_origin')
  })
})
