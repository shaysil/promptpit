import { describe, expect, it, vi } from 'vitest'
import type { Auth } from './auth.ts'
import { createAuthHandler, normalizeAuthRequest } from './handler.ts'

const ORIGIN = 'https://app.test'
const normalize = (path: string, init?: RequestInit) => normalizeAuthRequest(new Request(new URL(path, ORIGIN), init))

function urlOf(result: ReturnType<typeof normalize>): string {
  if (result instanceof Response) throw new Error(`got a ${result.status} response`)
  return result.request.url
}

describe('normalizeAuthRequest', () => {
  it('gives the direct and the rewritten shape the same URL', () => {
    const direct = urlOf(normalize('/api/auth/sign-in/email', { method: 'POST', body: '{}' }))
    const rewritten = urlOf(normalize('/api/auth?__path=sign-in/email', { method: 'POST', body: '{}' }))
    const encoded = urlOf(normalize('/api/auth?__path=sign-in%2Femail', { method: 'POST', body: '{}' }))
    expect(direct).toBe(`${ORIGIN}/api/auth/sign-in/email`)
    expect(rewritten).toBe(direct)
    expect(encoded).toBe(direct)
  })

  it('keeps other query parameters and drops __path', () => {
    expect(urlOf(normalize('/api/auth?__path=get-session&disableCookieCache=true'))).toBe(`${ORIGIN}/api/auth/get-session?disableCookieCache=true`)
    expect(urlOf(normalize('/api/auth/get-session?disableCookieCache=true'))).toBe(`${ORIGIN}/api/auth/get-session?disableCookieCache=true`)
  })

  it('ignores a client-supplied __path when the pathname already names the route, and takes the first of several', () => {
    expect(urlOf(normalize('/api/auth/get-session?__path=sign-out'))).toBe(`${ORIGIN}/api/auth/get-session`)
    expect(urlOf(normalize('/api/auth?__path=get-session&__path=sign-out'))).toBe(`${ORIGIN}/api/auth/get-session`)
  })

  it('tolerates a trailing slash and carries method, headers and body over', async () => {
    const result = normalize('/api/auth/sign-in/email/', {
      method: 'POST',
      headers: { cookie: 'a=b', 'content-type': 'application/json' },
      body: JSON.stringify({ hello: 'world' }),
    })
    if (result instanceof Response) throw new Error('unexpected response')
    expect(result.request.url).toBe(`${ORIGIN}/api/auth/sign-in/email`)
    expect(result.request.method).toBe('POST')
    expect(result.request.headers.get('cookie')).toBe('a=b')
    expect(await result.request.json()).toEqual({ hello: 'world' })
  })

  it.each([
    '/api/auth',
    '/api/auth/',
    '/api/auth/ok',
    '/api/auth/update-user',
    '/api/auth/admin/list-users',
    '/api/auth/sign-in/email/extra',
    '/api/auth/Sign-In/Email',
    '/api/auth?__path=sign-in/../admin/list-users',
    '/api/auth?__path=%2E%2E%2Fadmin',
    '/api/auth?__path=sign-in//email',
    '/api/data/me',
    '/other',
  ])('answers 404 for %s', (path) => {
    const result = normalize(path, { method: path.includes('sign-in') ? 'POST' : 'GET', ...(path.includes('sign-in') ? { body: '{}' } : {}) })
    expect(result).toBeInstanceOf(Response)
    expect((result as Response).status).toBe(404)
  })

  it('answers 405 with Allow for a known path and the wrong method', () => {
    const result = normalize('/api/auth/sign-in/email')
    expect(result).toBeInstanceOf(Response)
    expect((result as Response).status).toBe(405)
    expect((result as Response).headers.get('allow')).toBe('POST')
    expect((normalize('/api/auth/get-session', { method: 'POST', body: '{}' }) as Response).headers.get('allow')).toBe('GET')
  })
})

describe('vercel.json', () => {
  it('rewrites /api/auth/:path* to the shared function before the SPA fallback, and the function count stays within 12', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs')
    const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] }
    const sources = config.rewrites.map((r) => r.source)
    const auth = config.rewrites.find((r) => r.source === '/api/auth/:path*')
    expect(auth?.destination).toBe('/api/auth?__path=:path*')
    expect(sources.indexOf('/api/auth/:path*')).toBeLessThan(sources.indexOf('/((?!api/).*)'))

    // Vercel counts every file under api/ that is not a private folder (_*) or test support as one function.
    const entries: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name.startsWith('_') || name === 'test') continue
        const path = `${dir}/${name}`
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name)) entries.push(path)
      }
    }
    walk('api')
    expect(entries.sort()).toEqual(['api/auth/index.ts', 'api/data/index.ts'])
    expect(entries.length).toBeLessThanOrEqual(12)
  })
})

describe('the content type Better Auth is given', () => {
  it.each(['application/json; charset=utf-8', 'APPLICATION/JSON', `application/json;x=1, application/x-www-form-urlencoded`])(
    'is plain application/json for a body sent as "%s"',
    async (type) => {
      let seen: string | null = null
      const auth = () =>
        ({
          handler: async (request: Request) => {
            seen = request.headers.get('content-type')
            return Response.json({})
          },
        }) as unknown as Auth
      const handler = createAuthHandler({ auth, db: () => ({}) as never, trustedOrigins: () => [ORIGIN] })
      const res = await handler(
        new Request(`${ORIGIN}/api/auth/sign-up/email`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': type }, body: '{}' }),
      )
      expect(res.status).toBe(200)
      expect(seen).toBe('application/json')
    },
  )
})

describe('a callback that fails outside the library', () => {
  const noDb = () => {
    throw new Error('no database here')
  }

  it.each([
    [
      'the auth instance cannot be built',
      (): Auth => {
        throw new Error('boom')
      },
    ],
    ['it answers an error and has no error page configured', () => ({ options: {}, handler: async () => new Response(null, { status: 500 }) }) as unknown as Auth],
  ])('still lands on the sign-in screen when %s', async (_label, auth) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const handler = createAuthHandler({ auth, db: noDb, trustedOrigins: () => [ORIGIN] })
      const res = await handler(new Request(`${ORIGIN}/api/auth/callback/github?code=x&state=y`))
      expect(res.status).toBe(302)
      expect(res.headers.get('location')).toBe('/welcome?error=sign_in_failed')
      expect(res.headers.get('cache-control')).toBe('no-store')
    } finally {
      error.mockRestore()
    }
  })
})
