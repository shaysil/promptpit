// Node setup for the `server` Vitest project (PLAN M0.2): one msw/node server shared by
// api/, shared/ and vite/ tests. Tests add handlers with `server.use(...)`.
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll } from 'vitest'

export const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())
