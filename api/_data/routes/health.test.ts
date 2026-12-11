// The health route (PLAN RD.3): Render's health check calls it every few seconds, so it must answer without a session
// and without opening the database (a sleeping Neon project would otherwise never scale to zero).
import { describe, expect, it, vi } from 'vitest'
import { createRouter } from '../router.ts'
import type { RouteDeps } from './deps.ts'
import { createDataRoutes } from './index.ts'

function setup() {
  const deps = {
    db: vi.fn(() => {
      throw new Error('db opened')
    }),
    auth: vi.fn(() => {
      throw new Error('auth opened')
    }),
    now: vi.fn(() => new Date()),
  }
  return { deps, router: createRouter(createDataRoutes(deps as unknown as RouteDeps)) }
}

describe('GET /api/data/health', () => {
  it('answers 200 { ok: true } with no-store and no cookie, and never touches its deps', async () => {
    const { deps, router } = setup()
    const response = await router(new Request('https://pp.test/api/data/health'))
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ data: { ok: true } })
    expect(deps.db).not.toHaveBeenCalled()
    expect(deps.auth).not.toHaveBeenCalled()
    expect(deps.now).not.toHaveBeenCalled()
  })

  it('answers HEAD with no body', async () => {
    const { router } = setup()
    const response = await router(new Request('https://pp.test/api/data/health', { method: 'HEAD' }))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('')
  })

  it('is the first data route', () => {
    const { deps } = setup()
    const [first] = createDataRoutes(deps as unknown as RouteDeps)
    expect(first).toMatchObject({ method: 'GET', path: '/health' })
  })
})
