// The production entry (PLAN RD.3, SPEC §8.8): `npm start` = `node server/index.ts`, run by Node's type stripping.
// One process serves dist/ and the two API entries from one origin. Render sets PORT; locally it defaults to 3000.
import { createServer } from 'node:http'
import path from 'node:path'
import * as auth from '../api/auth/index.ts'
import * as data from '../api/data/index.ts'
import { ConfigError, serverEnv } from '../api/_lib/env.ts'
import { logFailure } from './adapter.ts'
import { createApp } from './app.ts'
import { closeRealtime, realtimeFromEnv } from './realtime.ts'
import { shutdown } from './shutdown.ts'

const distDir = path.resolve(import.meta.dirname, '..', 'dist')

/**
 * The public origin (BETTER_AUTH_URL), read on every response (`createApp` builds the security headers from it) and on every
 * upgrade. If the configuration is incomplete the process stops with the ConfigError (it names the variable, never a value) at the
 * first request of any kind, static files included, so a deploy with a missing variable fails its health check instead of
 * answering 500s.
 */
function origin(): string {
  try {
    return serverEnv().authUrl
  } catch (error) {
    if (error instanceof ConfigError) {
      logFailure('configuration', error)
      process.exit(1)
    }
    throw error
  }
}

const app = createApp({ distDir, origin, data, auth })

process.on('unhandledRejection', (reason) => logFailure('unhandled rejection', reason))

const port = Number(process.env.PORT ?? 3000)
const server = createServer((req, res) => {
  app(req, res).catch((error: unknown) => {
    logFailure('request', error)
    res.destroy()
  })
})
// Render's proxy keeps idle connections open longer than Node's 5 s default; a shorter timeout here makes the proxy
// reuse a connection that Node just closed and answer 502. headersTimeout must be larger than keepAliveTimeout.
server.keepAliveTimeout = 120_000
server.headersTimeout = 121_000
// The live link (RC.9): `/api/ws` upgrades go to the realtime handler; any other upgrade is not ours and is cut. `createApp` is unchanged.
// `realtimeFromEnv` also sets the hub's database loaders, once, here at startup.
const upgrade = realtimeFromEnv(origin)
server.on('upgrade', (req, socket, head) => {
  if (!upgrade(req, socket, head)) socket.destroy()
})
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => shutdown(server, { beforeClose: closeRealtime }))
server.listen(port, '0.0.0.0', () => console.log(`[server] listening on port ${port}`))
