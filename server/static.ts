// Static files and the SPA fallback for the production server (design step 1, review focus 1 and 2). A file from
// `dist/` when one exists, never one outside it; a missing hashed asset is a 404 (a stale tab fails loudly instead of
// running index.html as JavaScript); any other path gets index.html so deep links work.
import { createReadStream, type Stats } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
}

const ASSETS_PREFIX = '/assets/'
const IMMUTABLE = 'public, max-age=31536000, immutable'
const ONE_HOUR = 'public, max-age=3600'
/** Root files that name no hash, so a new deploy must reach the browser at once. */
const NO_CACHE = new Set(['index.html', 'sw.js', 'registerSW.js', 'manifest.webmanifest'])

export function sendText(res: ServerResponse, status: number, text: string, extra: Record<string, string> = {}): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  for (const [name, value] of Object.entries(extra)) res.setHeader(name, value)
  res.end(text)
}

/** The decoded path, or undefined when it is malformed or could name something outside the root. */
function decodePath(pathname: string): string | undefined {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return undefined
  }
  if (!decoded.startsWith('/') || decoded.includes('\0') || decoded.includes('\\')) return undefined
  if (decoded.split('/').some((segment) => segment === '..')) return undefined
  return decoded
}

/** The file under `distDir` for a decoded path, or undefined when it resolves outside `distDir`. */
function inside(distDir: string, decoded: string): string | undefined {
  const root = path.resolve(distDir)
  const file = path.resolve(root, '.' + decoded)
  const relative = path.relative(root, file)
  if (relative.startsWith('..') || path.isAbsolute(relative)) return undefined
  return file
}

async function fileStats(file: string): Promise<Stats | undefined> {
  try {
    const stats = await stat(file)
    return stats.isFile() ? stats : undefined
  } catch {
    return undefined
  }
}

function cacheControl(distDir: string, file: string): string {
  const relative = path.relative(path.resolve(distDir), file).split(path.sep).join('/')
  if (relative.startsWith('assets/')) return IMMUTABLE
  if (NO_CACHE.has(relative)) return 'no-cache'
  return ONE_HOUR
}

async function sendFile(distDir: string, file: string, stats: Stats, headOnly: boolean, res: ServerResponse): Promise<void> {
  res.statusCode = 200
  res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream')
  res.setHeader('Content-Length', String(stats.size))
  res.setHeader('Cache-Control', cacheControl(distDir, file))
  if (headOnly) {
    res.end()
    return
  }
  try {
    await pipeline(createReadStream(file), res)
  } catch {
    // The client went away, or the file vanished mid-read (a redeploy): nothing more can be sent.
    res.destroy()
  }
}

/**
 * Serves `pathname` (still percent-encoded, no query) from `distDir`. Returns false for a method other than GET and
 * HEAD, so the caller answers 405; otherwise the response is sent and it returns true.
 */
export async function serveStatic(distDir: string, pathname: string, method: string, res: ServerResponse): Promise<boolean> {
  if (method !== 'GET' && method !== 'HEAD') return false
  const headOnly = method === 'HEAD'
  const decoded = decodePath(pathname)
  const file = decoded === undefined ? undefined : inside(distDir, decoded)
  if (decoded === undefined || file === undefined) {
    sendText(res, 404, 'Not found')
    return true
  }
  const stats = await fileStats(file)
  if (stats) {
    await sendFile(distDir, file, stats, headOnly, res)
    return true
  }
  if (decoded.startsWith(ASSETS_PREFIX)) {
    sendText(res, 404, 'Not found')
    return true
  }
  const index = path.join(path.resolve(distDir), 'index.html')
  const indexStats = await fileStats(index)
  if (!indexStats) {
    sendText(res, 404, 'Not found')
    return true
  }
  await sendFile(distDir, index, indexStats, headOnly, res)
  return true
}
