// Node setup for the `server` Vitest project (PLAN M0.2): one msw/node server shared by
// api/, shared/ and vite/ tests. Tests add handlers with `server.use(...)`.
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { guardTestEnv } from './guard.ts'

// Before anything else: even the tests that need no Docker refuse a non-local DATABASE_URL and run without the
// VERCEL / RENDER / PP_ALLOW_REMOTE_DB opt-ins (see guard.ts). The `db` project does the same again in db-setup.ts.
guardTestEnv()

export const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())
