import { spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import { describe, expect, it } from 'vitest'

function run(env: Record<string, string> = {}) {
  return spawnSync(process.execPath, ['scripts/db-check.mjs'], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 20_000,
  })
}

function closedPort(): Promise<string> {
  return new Promise((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(String(port)))
    })
  })
}

describe('db-check.mjs', () => {
  it('exits 1 with the Docker hint when nothing listens on the port', async () => {
    const result = run({ PP_DB_CHECK_PORT: await closedPort() })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('start Docker: docker compose up -d db')
    expect(result.stderr).not.toContain('promptpit:promptpit')
    expect(result.stderr).not.toMatch(/\n\s+at /)
  })

  it('exits 0 against the running container', () => {
    const result = run()
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })
})
