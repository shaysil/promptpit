// createLazyRepo: the real repository loads once, at the first call (SPEC §10.2).
import { onlineManager } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLazyRepo } from './lazy-repo'

interface Repo {
  double(n: number): Promise<number>
  fail(): Promise<void>
  label(id: string): string
}

const real: Repo = { double: async (n) => n * 2, fail: async () => Promise.reject(new Error('refused')), label: (id) => `real-${id}` }
const make = (load: () => Promise<Repo>, epoch?: () => number) =>
  createLazyRepo<Repo>(load, { double: true, fail: true }, { label: (id) => `now-${id}` }, epoch)

afterEach(() => {
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

describe('createLazyRepo', () => {
  it('loads nothing until a call, loads once, and passes the arguments and the answer through', async () => {
    const load = vi.fn(async () => real)
    const repo = make(load)
    expect(load).not.toHaveBeenCalled()
    expect(repo.label('a')).toBe('now-a')
    expect(load).not.toHaveBeenCalled()
    await expect(repo.double(4)).resolves.toBe(8)
    await expect(repo.double(5)).resolves.toBe(10)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('passes a rejection of the real repository through unchanged', async () => {
    await expect(make(async () => real).fail()).rejects.toThrow('refused')
  })

  it('rejects `server` when the chunk fails online, `offline` when offline, and tries the load again', async () => {
    const load = vi.fn<() => Promise<Repo>>().mockRejectedValueOnce(new Error('chunk')).mockRejectedValueOnce(new Error('chunk')).mockResolvedValue(real)
    const repo = make(load)
    await expect(repo.double(1)).rejects.toMatchObject({ code: 'server' })
    onlineManager.setOnline(false)
    await expect(repo.double(1)).rejects.toMatchObject({ code: 'offline' })
    onlineManager.setOnline(true)
    await expect(repo.double(1)).resolves.toBe(2)
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('rejects `offline` when the browser says it is offline, whatever the query manager thinks', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await expect(make(() => Promise.reject(new Error('chunk'))).double(1)).rejects.toMatchObject({ code: 'offline' })
  })

  it('with an epoch, rejects `unauthenticated` when it moved while the chunk loaded, and runs a call made under the new one', async () => {
    let epoch = 1
    const double = vi.fn(async (n: number) => n * 2)
    let finish: (repo: Repo) => void = () => undefined
    const repo = make(() => new Promise<Repo>((resolve) => (finish = resolve)), () => epoch)
    const call = repo.double(3)
    epoch = 2
    finish({ ...real, double })
    await expect(call).rejects.toMatchObject({ name: 'DataError', code: 'unauthenticated' })
    expect(double).not.toHaveBeenCalled()
    await expect(repo.double(3)).resolves.toBe(6)
  })
})
