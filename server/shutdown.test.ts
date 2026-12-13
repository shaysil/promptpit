import { Agent, createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { shutdown } from './shutdown.ts'

function listen(handler: Parameters<typeof createServer>[1]) {
  const server = createServer(handler)
  return new Promise<{ server: typeof server; port: number }>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port }))
  })
}

describe('shutdown', () => {
  it('closes the server and exits 0, even with an idle keep-alive connection open', async () => {
    const { server, port } = await listen((_req, res) => res.end('ok'))
    // One request on a kept-alive connection, which then sits idle.
    const agent = new Agent({ keepAlive: true })
    await new Promise<void>((resolve) => {
      request({ port, host: '127.0.0.1', agent }, (res) => {
        res.resume()
        res.on('end', resolve)
      }).end()
    })
    const exit = vi.fn()
    const exited = new Promise<void>((resolve) => exit.mockImplementation(() => resolve()))
    shutdown(server, { exit, limitMs: 5_000, log: () => {} })
    await exited
    expect(exit).toHaveBeenCalledExactlyOnceWith(0)
    expect(server.listening).toBe(false)
    agent.destroy()
  })

  it('exits 1 after the limit when an open request keeps the server from closing', async () => {
    let release: () => void = () => {}
    const { server, port } = await listen((_req, res) => {
      release = () => res.end('late')
    })
    const arrived = new Promise<void>((resolve) => server.once('request', () => resolve()))
    const client = request({ port, host: '127.0.0.1' }, (res) => res.resume()).on('error', () => {})
    client.end()
    await arrived
    const exit = vi.fn()
    const log = vi.fn()
    const exited = new Promise<void>((resolve) => exit.mockImplementation(() => resolve()))
    shutdown(server, { exit, limitMs: 100, log })
    await exited
    expect(exit).toHaveBeenCalledExactlyOnceWith(1)
    expect(log).toHaveBeenCalledOnce()
    release()
    server.closeAllConnections()
  })

  it('exits 1 when closing fails', async () => {
    const exit = vi.fn()
    const server = createServer()
    // Never listened: close() reports ERR_SERVER_NOT_RUNNING.
    shutdown(server, { exit, limitMs: 5_000, log: () => {} })
    await vi.waitFor(() => expect(exit).toHaveBeenCalledExactlyOnceWith(1))
  })

  it('runs beforeClose first, while the server still listens, and goes on when it throws (RC.9)', async () => {
    const { server } = await listen((_req, res) => res.end('ok'))
    const exit = vi.fn()
    const exited = new Promise<void>((resolve) => exit.mockImplementation(() => resolve()))
    const log = vi.fn()
    let listeningThen: boolean | undefined
    shutdown(server, {
      exit,
      limitMs: 5_000,
      log,
      beforeClose: () => {
        listeningThen = server.listening
        throw new RangeError('no')
      },
    })
    await exited
    expect(listeningThen).toBe(true)
    expect(exit).toHaveBeenCalledExactlyOnceWith(0)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('RangeError'))
  })
})
