import { afterEach, describe, expect, it, vi } from 'vitest'
import { GitHubError, type GitHubRepoJson } from './github.ts'
import { cachedRepoClient } from './repo-cache.ts'

const json = (is_template: boolean) => ({ is_template }) as GitHubRepoJson

afterEach(() => vi.useRealTimers())

describe('cachedRepoClient', () => {
  it('shares parallel calls for one repo (any case) and keeps the answer for 60 seconds', async () => {
    vi.useFakeTimers()
    const getRepo = vi.fn(async () => json(true))
    const cached = cachedRepoClient(() => ({ getRepo }))
    const [a, b] = await Promise.all([cached.getRepo('Mdn', 'Dom'), cached.getRepo('mdn', 'dom')])
    expect(a).toBe(b)
    await cached.getRepo('mdn', 'dom')
    expect(getRepo).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60_001)
    await cached.getRepo('mdn', 'dom')
    expect(getRepo).toHaveBeenCalledTimes(2)
  })

  it('keeps nothing of an error, and asks per repo', async () => {
    const getRepo = vi.fn().mockRejectedValueOnce(new GitHubError('rate_limited')).mockResolvedValue(json(false))
    const cached = cachedRepoClient(() => ({ getRepo }))
    await expect(cached.getRepo('a', 'b')).rejects.toThrow('rate_limited')
    expect((await cached.getRepo('a', 'b')).is_template).toBe(false)
    await cached.getRepo('a', 'c')
    expect(getRepo).toHaveBeenCalledTimes(3)
  })

  it('builds the client only on the first miss', async () => {
    const make = vi.fn(() => ({ getRepo: async () => json(true) }))
    const cached = cachedRepoClient(make)
    expect(make).not.toHaveBeenCalled()
    await cached.getRepo('a', 'b')
    expect(make).toHaveBeenCalledTimes(1)
  })
})
