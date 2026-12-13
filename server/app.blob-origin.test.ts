// The default `blobOrigin` of createApp (IM.9): the bucket origin from `blobBrowserOrigin(serverEnv())`, read per request. The
// environment is stubbed, so nothing here reads `process.env` or a developer's `.env.local`.
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ env: undefined as unknown }))
vi.mock('../api/_lib/env.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/_lib/env.ts')>()
  return {
    ...actual,
    serverEnv: () => {
      if (state.env instanceof Error) throw state.env
      return state.env as ReturnType<typeof actual.serverEnv>
    },
  }
})

const { createApp } = await import('./app.ts')
const { ConfigError } = await import('../api/_lib/env.ts')

let server: Server | undefined
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
  server = undefined
})

async function csp(): Promise<string> {
  const app = createApp({ distDir: '.', origin: () => 'https://pp.test', data: { GET: async () => Response.json({ data: 1 }) }, auth: {} })
  server = createServer((req, res) => void app(req, res))
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: '/api/data/x' }, (res) => {
      res.resume()
      res.on('end', () => resolve(String(res.headers['content-security-policy'])))
    })
    req.on('error', reject)
    req.end()
  })
}

describe('createApp default blobOrigin', () => {
  it('adds the bucket origin of the environment to connect-src', async () => {
    state.env = { blobStore: 's3', s3: { region: 'eu-north-1', bucket: 'promptpit-k7q2x', accessKeyId: 'x', secretAccessKey: 'y' } }
    expect(await csp()).toContain("connect-src 'self' https://promptpit-k7q2x.s3.eu-north-1.amazonaws.com wss://pp.test;")
  })

  it('adds no bucket without S3 or with the database store (the live link stays)', async () => {
    state.env = { blobStore: 's3', s3: undefined }
    expect(await csp()).toContain("connect-src 'self' wss://pp.test;")
    await new Promise<void>((resolve) => server!.close(() => resolve()))
    state.env = { blobStore: 'db', s3: { region: 'r', bucket: 'b-dev', accessKeyId: 'x', secretAccessKey: 'y' } }
    expect(await csp()).toContain("connect-src 'self' wss://pp.test;")
  })

  it('adds no bucket, and still answers, while the configuration is incomplete', async () => {
    state.env = new ConfigError('BETTER_AUTH_URL is not set')
    expect(await csp()).toContain("connect-src 'self' wss://pp.test;")
  })
})
