// Graceful stop for the production server (PLAN RD.4): on SIGTERM (Render's deploy or sleep) or SIGINT, stop taking
// connections, let the open requests finish, then exit. A connection that stays open past the limit is cut off by the
// forced exit. Kept apart from index.ts so a test can run it without starting the server.
import type { Server } from 'node:http'

export const SHUTDOWN_LIMIT_MS = 10_000

interface ShutdownOptions {
  exit?: (code: number) => void
  limitMs?: number
  log?: (line: string) => void
  /** Runs first, before the server stops listening: the live sockets are told to go (RC.9). */
  beforeClose?: () => void
}

/** Closes the server, then exits 0. Exits 1 after `limitMs` if the server has not closed by then, or at once if closing fails. */
export function shutdown(server: Server, { exit = process.exit, limitMs = SHUTDOWN_LIMIT_MS, log = console.log, beforeClose }: ShutdownOptions = {}): void {
  const timer = setTimeout(() => {
    log('[server] shutdown timed out, exiting')
    exit(1)
  }, limitMs)
  timer.unref()
  // A connection that went through an upgrade is no longer idle to Node, so it would hold close() open: it is closed here.
  try {
    beforeClose?.()
  } catch (error) {
    log(`[server] closing the live sockets failed (${error instanceof Error ? error.name : typeof error})`)
  }
  server.close((error) => {
    clearTimeout(timer)
    exit(error ? 1 : 0)
  })
  // Idle keep-alive connections would hold close() open for the whole keep-alive timeout.
  server.closeIdleConnections()
}
