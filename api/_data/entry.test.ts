import { describe, expect, it } from 'vitest'
import { DELETE, GET, PATCH, POST, PUT } from '../data/index.ts'

describe('api/data/index.ts', () => {
  it('exports one handler per method, backed by the router', async () => {
    for (const handler of [GET, POST, PUT, PATCH, DELETE]) expect(typeof handler).toBe('function')
    const res = await GET(new Request('http://localhost:5173/api/data/does-not-exist'))
    expect(res.status).toBe(404)
    expect(((await res.json()) as { error: { code: string; reason?: string } }).error.code).toBe('not_found')
  })

  it('answers the rewritten shape too', async () => {
    const res = await GET(new Request('https://app.test/api/data?__path=does%2Fnot%2Fexist'))
    expect(res.status).toBe(404)
  })

  it('trusts the configured origins, not just its own URL (the e2e server on :5174 posts to the same function)', async () => {
    const post = (origin: string) =>
      POST(new Request('http://localhost:5173/api/data/anything', { method: 'POST', headers: { origin }, body: '{}' }))
    expect((await post('http://localhost:5174')).status).toBe(404) // allowed origin: routing continues
    expect((await post('http://127.0.0.1:5173')).status).toBe(404)
    expect((await post('http://localhost:9999')).status).toBe(403)
  })

  it('refuses a cross-origin write before routing', async () => {
    const res = await POST(
      new Request('http://localhost:5173/api/data/anything', { method: 'POST', headers: { origin: 'https://evil.test' }, body: '{}' }),
    )
    expect(res.status).toBe(403)
  })
})
