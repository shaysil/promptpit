// The app's toast (src/lib/toast.ts) before sonner has loaded: calls return an id at once, wait for the library and keep
// their order. The test setup preloads sonner for every other test, so each case here starts with a fresh module registry.
import { beforeEach, describe, expect, it, vi } from 'vitest'

async function fresh() {
  vi.resetModules()
  const sonner = await import('sonner')
  const mine = await import('./toast')
  return { sonner, ...mine }
}

beforeEach(() => vi.restoreAllMocks())

describe('toast before sonner has loaded', () => {
  it('returns an id at once, then shows the toasts in the order they were asked for', async () => {
    const { sonner, toast } = await fresh()
    const calls: string[] = []
    vi.spyOn(sonner.toast, 'success').mockImplementation((message, data) => (calls.push(`success:${String(message)}:${data?.id}`), data?.id ?? ''))
    vi.spyOn(sonner.toast, 'error').mockImplementation((message, data) => (calls.push(`error:${String(message)}:${data?.id}`), data?.id ?? ''))
    const first = toast.success('one')
    const second = toast.error('two')
    expect(first).toEqual(expect.any(String))
    expect(second).not.toBe(first)
    expect(calls).toEqual([]) // Not called yet: sonner has not arrived.
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    expect(calls).toEqual([`success:one:${first}`, `error:two:${second}`])
  })

  it('shows later toasts at once, with the arguments of a direct call', async () => {
    const { sonner, toast, loadToasts } = await fresh()
    await loadToasts()
    const success = vi.spyOn(sonner.toast, 'success').mockReturnValue('id')
    expect(toast.success('now')).toBe('id')
    expect(success).toHaveBeenCalledWith('now')
  })

  it('a dismiss made before the load follows its toast', async () => {
    const { sonner, toast } = await fresh()
    const order: string[] = []
    vi.spyOn(sonner.toast, 'success').mockImplementation(() => (order.push('show'), 'x'))
    vi.spyOn(sonner.toast, 'dismiss').mockImplementation((id) => (order.push(`dismiss:${String(id)}`), id ?? ''))
    const id = toast.success('gone')
    toast.dismiss(id)
    await vi.waitFor(() => expect(order).toHaveLength(2))
    expect(order).toEqual(['show', `dismiss:${id}`])
  })

  it('a toast is wanted from the first call, so the host mounts the Toaster', async () => {
    const { toast, toastsWanted, onToastsWanted } = await fresh()
    const seen = vi.fn()
    onToastsWanted(seen)
    expect(toastsWanted()).toBe(false)
    toast.error('x')
    expect(toastsWanted()).toBe(true)
    expect(seen).toHaveBeenCalledTimes(1)
  })
})

describe('toast when sonner fails to load', () => {
  it('keeps the calls and shows them, in order, after the next load that works', async () => {
    vi.resetModules()
    const sonner = await import('sonner')
    // The first import of sonner from the app's toast fails, the next works.
    const shown: string[] = []
    vi.spyOn(sonner.toast, 'error').mockImplementation((message) => (shown.push(String(message)), 'x'))
    vi.spyOn(sonner.toast, 'success').mockImplementation((message) => (shown.push(String(message)), 'x'))
    let failures = 1
    vi.doMock('sonner', () => {
      if (failures-- > 0) throw new Error('chunk')
      return sonner
    })
    vi.resetModules()
    const mine = await import('./toast')
    mine.toast.error('first')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(shown).toEqual([]) // The load failed: the call is kept, not dropped.
    mine.toast.success('second')
    await vi.waitFor(() => expect(shown).toEqual(['first', 'second']))
    vi.doUnmock('sonner')
  })
})

describe('toasts kept across a failed load', () => {
  async function failingOnce() {
    vi.resetModules()
    const sonner = await import('sonner')
    let failures = 1
    vi.doMock('sonner', () => {
      if (failures-- > 0) throw new Error('chunk')
      return sonner
    })
    vi.resetModules()
    const mine = await import('./toast')
    return { sonner, ...mine }
  }

  it('a later idle load shows what the failed one kept', async () => {
    const { sonner, toast, loadToasts } = await failingOnce()
    const shown: string[] = []
    vi.spyOn(sonner.toast, 'error').mockImplementation((message) => (shown.push(String(message)), 'x'))
    toast.error('kept')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(shown).toEqual([])
    await loadToasts() // The idle prefetch, not another toast.
    expect(shown).toEqual(['kept'])
    vi.doUnmock('sonner')
  })

  it('a toast older than ten seconds is not shown late, but a dismissal is kept', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { sonner, toast, loadToasts, QUEUE_MAX_AGE_MS } = await failingOnce()
    const shown: string[] = []
    vi.spyOn(sonner.toast, 'error').mockImplementation((message) => (shown.push(String(message)), 'x'))
    const dismiss = vi.spyOn(sonner.toast, 'dismiss').mockImplementation((id) => id ?? '')
    toast.error('old')
    toast.dismiss('some-id')
    await new Promise((resolve) => setTimeout(resolve, 20)) // The first load fails.
    vi.setSystemTime(Date.now() + QUEUE_MAX_AGE_MS + 1)
    await loadToasts()
    expect(shown).toEqual([])
    expect(dismiss).toHaveBeenCalledWith('some-id')
    vi.useRealTimers()
    vi.doUnmock('sonner')
  })
})
