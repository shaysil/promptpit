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
const make = (load: () => Promise<Repo>) => createLazyRepo<Repo>(load, ['double', 'fail'], { label: (id) => `now-${id}` })

afterEach(() => onlineManager.setOnline(true))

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
})
