import { describe, expect, it, vi } from 'vitest'
import { once, prefetch } from './deferred'

describe('once', () => {
  it('loads once and shares the promise', async () => {
    const load = vi.fn(async () => 'module')
    const get = once(load)
    expect(await Promise.all([get(), get()])).toEqual(['module', 'module'])
    await get()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('forgets a failed load, so the next call tries again', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('chunk')).mockResolvedValue('module')
    const get = once(load)
    await expect(get()).rejects.toThrow('chunk')
    await expect(get()).resolves.toBe('module')
    expect(load).toHaveBeenCalledTimes(2)
  })
})

describe('prefetch', () => {
  it('handles a failure itself, so no unhandled rejection is left', async () => {
    const failing = Promise.reject(new Error('chunk'))
    const handled = vi.spyOn(failing, 'catch')
    prefetch(() => failing)
    expect(handled).toHaveBeenCalledTimes(1)
    await expect(failing.catch(() => 'dropped')).resolves.toBe('dropped')
  })
})
