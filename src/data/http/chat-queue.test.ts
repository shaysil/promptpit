// The send queue (RC-spec §8, PLAN RC.12): fake timers, a stub for the one POST and a stub socket for `onOpen`.
import { onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataError } from '@shared/domain/errors.ts'
import type { MessageWire } from '@shared/chat-api.ts'
import { createChatQueue, SEND_FAIL_MS, SEND_RETRY_MS, type PendingSend, type SendResult } from './chat-queue'

const CLIENT = '01J0000000000000000000000A'
const OTHER_CLIENT = '01J0000000000000000000000B'

const message = (clientId: string, id = `m-${clientId}`): MessageWire => ({
  id,
  conversationId: 'c1',
  authorId: 'me',
  clientId,
  body: 'hi',
  images: [],
  createdAt: '2026-01-01T00:00:00.000Z',
})
const result = (clientId: string): SendResult => ({ conversationId: 'c1', message: message(clientId) })

const draft = (clientId = CLIENT, target: PendingSend['target'] = { conversationId: 'c1' }) => ({
  clientId,
  authorId: 'me',
  epoch: 0,
  target,
  input: { clientId, body: 'hi' },
})

/** A socket whose `open` tests fire by hand. */
function fakeRealtime() {
  const listeners = new Set<() => void>()
  return {
    onOpen: (fn: () => void) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    open: () => [...listeners].forEach((fn) => fn()),
    count: () => listeners.size,
  }
}

function setup(attempt: (p: PendingSend) => Promise<SendResult>) {
  const realtime = fakeRealtime()
  const delivered = vi.fn(async () => {})
  const attempts = vi.fn(attempt)
  const queue = createChatQueue({ attempt: attempts, delivered, realtime: () => realtime })
  return { queue, realtime, delivered, attempts }
}

/** Lets the microtasks of a settled stub run. */
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
  onlineManager.setOnline(true)
})
afterEach(() => {
  vi.useRealTimers()
  onlineManager.setOnline(true)
})

describe('delivery', () => {
  it('posts at once when online, resolves with the result and leaves the queue', async () => {
    const { queue, attempts, delivered } = setup(async (p) => result(p.clientId))
    const done = queue.send(draft())
    expect(await done).toEqual(result(CLIENT))
    expect(attempts).toHaveBeenCalledTimes(1)
    expect(delivered).toHaveBeenCalledTimes(1)
    expect(queue.list()).toEqual([])
  })

  it('lists the pending send as "sending" while the post is out', async () => {
    let finish!: (r: SendResult) => void
    const { queue } = setup(() => new Promise<SendResult>((resolve) => (finish = resolve)))
    const done = queue.send(draft())
    expect(queue.list()).toMatchObject([{ clientId: CLIENT, status: 'sending', firstAt: Date.now() }])
    finish(result(CLIENT))
    await done
    expect(queue.list()).toEqual([])
  })

  it('keeps the send in the list until the cache work after delivery is done', async () => {
    let cacheDone!: () => void
    const { queue, delivered } = setup(async (p) => result(p.clientId))
    delivered.mockImplementation(() => new Promise<void>((resolve) => (cacheDone = resolve)))
    const done = queue.send(draft())
    await flush()
    expect(queue.list()).toHaveLength(1)
    cacheDone()
    await done
    expect(queue.list()).toEqual([])
  })

  it('tells subscribers about every change', async () => {
    const { queue } = setup(async (p) => result(p.clientId))
    const seen = vi.fn()
    const off = queue.subscribe(seen)
    await queue.send(draft())
    expect(seen).toHaveBeenCalled()
    const calls = seen.mock.calls.length
    off()
    await queue.send(draft(OTHER_CLIENT))
    expect(seen).toHaveBeenCalledTimes(calls)
  })

  it('hands out a new list object only when something changed', async () => {
    const { queue } = setup(() => new Promise<SendResult>(() => {}))
    const before = queue.list()
    expect(queue.list()).toBe(before)
    void queue.send(draft())
    expect(queue.list()).not.toBe(before)
    expect(queue.list()).toBe(queue.list())
  })

  it('sends in order, one at a time', async () => {
    const order: string[] = []
    const finish: Array<() => void> = []
    const { queue } = setup(
      (p) =>
        new Promise<SendResult>((resolve) => {
          order.push(p.clientId)
          finish.push(() => resolve(result(p.clientId)))
        }),
    )
    const a = queue.send(draft(CLIENT))
    const b = queue.send(draft(OTHER_CLIENT))
    await flush()
    expect(order).toEqual([CLIENT])
    finish[0]!()
    await a
    await flush()
    expect(order).toEqual([CLIENT, OTHER_CLIENT])
    finish[1]!()
    await b
  })
})

describe('offline', () => {
  it('waits while offline, and posts once when the browser is back online', async () => {
    let offline = true
    const { queue, attempts } = setup(async (p) => {
      if (offline) throw new DataError('offline')
      return result(p.clientId)
    })
    onlineManager.setOnline(false)
    const done = queue.send(draft())
    await flush()
    expect(queue.list()).toMatchObject([{ status: 'sending' }])
    await vi.advanceTimersByTimeAsync(60_000)
    const whileOffline = attempts.mock.calls.length
    offline = false
    onlineManager.setOnline(true)
    expect(await done).toEqual(result(CLIENT))
    expect(attempts).toHaveBeenCalledTimes(whileOffline + 1)
    expect(queue.list()).toEqual([])
  })

  it('posts once when the socket opens again', async () => {
    let offline = true
    const { queue, realtime, attempts } = setup(async (p) => {
      if (offline) throw new DataError('offline')
      return result(p.clientId)
    })
    const done = queue.send(draft())
    await flush()
    offline = false
    realtime.open()
    expect(await done).toEqual(result(CLIENT))
    expect(attempts).toHaveBeenCalledTimes(2)
  })

  it('delivers once when the online event, the socket and a manual Retry all fire together', async () => {
    let offline = true
    let release!: () => void
    const { queue, realtime, attempts } = setup(async (p) => {
      if (offline) throw new DataError('offline')
      await new Promise<void>((resolve) => (release = resolve))
      return result(p.clientId)
    })
    const done = queue.send(draft())
    await flush()
    expect(attempts).toHaveBeenCalledTimes(1)
    offline = false
    onlineManager.setOnline(true)
    realtime.open()
    const retried = queue.retry(CLIENT)
    await flush()
    expect(attempts).toHaveBeenCalledTimes(2) // one POST for all three triggers
    expect(queue.list()).toHaveLength(1)
    release()
    const [a, b] = await Promise.all([done, retried])
    expect(a).toEqual(b)
    expect(attempts).toHaveBeenCalledTimes(2)
    expect(queue.list()).toEqual([])
  })

  it('a second send with the same clientId is the same item, not a second post', async () => {
    let release!: () => void
    const { queue, attempts } = setup(async (p) => {
      await new Promise<void>((resolve) => (release = resolve))
      return result(p.clientId)
    })
    const first = queue.send(draft())
    const second = queue.send(draft())
    await flush()
    expect(queue.list()).toHaveLength(1)
    expect(attempts).toHaveBeenCalledTimes(1)
    release()
    expect(await first).toEqual(await second)
  })

  it('stops listening to the socket and the network when nothing is pending', async () => {
    const { queue, realtime } = setup(async (p) => result(p.clientId))
    await queue.send(draft())
    expect(realtime.count()).toBe(0)
  })
})

describe('the two minutes', () => {
  it('is "sending" at 119,999 ms and "failed" at 120,000 ms', async () => {
    const { queue } = setup(async () => {
      throw new DataError('offline')
    })
    onlineManager.setOnline(false)
    const done = queue.send(draft())
    done.catch(() => {})
    await vi.advanceTimersByTimeAsync(SEND_FAIL_MS - 1)
    expect(queue.list()[0]!.status).toBe('sending')
    await vi.advanceTimersByTimeAsync(1)
    expect(queue.list()[0]).toMatchObject({ clientId: CLIENT, status: 'failed' })
    await expect(done).rejects.toMatchObject({ code: 'offline' })
  })

  it('counts from the first send, not from each try', async () => {
    const { queue } = setup(async () => {
      throw new DataError('server')
    })
    const done = queue.send(draft())
    done.catch(() => {})
    await vi.advanceTimersByTimeAsync(SEND_FAIL_MS - 1)
    expect(queue.list()[0]!.status).toBe('sending')
    await vi.advanceTimersByTimeAsync(1)
    expect(queue.list()[0]!.status).toBe('failed')
    await expect(done).rejects.toMatchObject({ code: 'server' })
  })

  it('tries a server error again every few seconds', async () => {
    let calls = 0
    const { queue } = setup(async (p) => {
      if (++calls < 3) throw new DataError('server')
      return result(p.clientId)
    })
    const done = queue.send(draft())
    await flush()
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(SEND_RETRY_MS)
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(SEND_RETRY_MS)
    expect(await done).toEqual(result(CLIENT))
    expect(calls).toBe(3)
  })

  it('does not post a failed send again by itself', async () => {
    const { queue, realtime, attempts } = setup(async () => {
      throw new DataError('offline')
    })
    onlineManager.setOnline(false)
    queue.send(draft()).catch(() => {})
    await vi.advanceTimersByTimeAsync(SEND_FAIL_MS)
    const before = attempts.mock.calls.length
    onlineManager.setOnline(true)
    realtime.open()
    await vi.advanceTimersByTimeAsync(SEND_RETRY_MS * 3)
    expect(attempts).toHaveBeenCalledTimes(before)
    expect(queue.list()[0]!.status).toBe('failed')
  })

  it('a post that is out at 120 s and succeeds still delivers', async () => {
    let finish!: (r: SendResult) => void
    const { queue } = setup(() => new Promise<SendResult>((resolve) => (finish = resolve)))
    const done = queue.send(draft())
    done.catch(() => {})
    await vi.advanceTimersByTimeAsync(SEND_FAIL_MS)
    expect(queue.list()[0]!.status).toBe('failed')
    finish(result(CLIENT))
    await flush()
    expect(queue.list()).toEqual([]) // the message went: no "Not sent" left behind
  })
})

describe('refusals', () => {
  it.each(['forbidden', 'not_found', 'invalid', 'conflict', 'rate_limited'] as const)('%s fails at once', async (code) => {
    const { queue, attempts } = setup(async () => {
      throw new DataError(code)
    })
    const done = queue.send(draft())
    await expect(done).rejects.toMatchObject({ code })
    expect(queue.list()[0]).toMatchObject({ status: 'failed', error: { code } })
    expect(attempts).toHaveBeenCalledTimes(1)
  })

  it('a refusal does not hold back the next message', async () => {
    const { queue } = setup(async (p) => {
      if (p.clientId === CLIENT) throw new DataError('invalid')
      return result(p.clientId)
    })
    const a = queue.send(draft(CLIENT))
    a.catch(() => {})
    const b = queue.send(draft(OTHER_CLIENT))
    await expect(b).resolves.toEqual(result(OTHER_CLIENT))
    expect(queue.list().map((p) => p.clientId)).toEqual([CLIENT])
  })
})

describe('retry and discard', () => {
  it('Retry resets the two minutes, posts again with the same clientId and delivers', async () => {
    let offline = true
    const { queue, attempts } = setup(async (p) => {
      if (offline) throw new DataError('offline')
      return result(p.clientId)
    })
    onlineManager.setOnline(false)
    queue.send(draft()).catch(() => {})
    await vi.advanceTimersByTimeAsync(SEND_FAIL_MS)
    expect(queue.list()[0]!.status).toBe('failed')

    await vi.advanceTimersByTimeAsync(30_000)
    const retried = queue.retry(CLIENT)
    expect(queue.list()[0]).toMatchObject({ status: 'sending', firstAt: Date.now() })
    await vi.advanceTimersByTimeAsync(SEND_FAIL_MS - 1)
    expect(queue.list()[0]!.status).toBe('sending')

    offline = false
    onlineManager.setOnline(true)
    await expect(retried).resolves.toEqual(result(CLIENT))
    for (const [p] of attempts.mock.calls) expect(p.input.clientId).toBe(CLIENT)
  })

  it('Retry of a refused send posts it again', async () => {
    let refuse = true
    const { queue } = setup(async (p) => {
      if (refuse) throw new DataError('conflict')
      return result(p.clientId)
    })
    queue.send(draft()).catch(() => {})
    await flush()
    refuse = false
    await expect(queue.retry(CLIENT)).resolves.toEqual(result(CLIENT))
    expect(queue.list()).toEqual([])
  })

  it('Retry of an unknown clientId rejects not_found', async () => {
    const { queue } = setup(async (p) => result(p.clientId))
    await expect(queue.retry('nope')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('discard removes the item and stops its timers', async () => {
    const { queue, attempts } = setup(async () => {
      throw new DataError('offline')
    })
    onlineManager.setOnline(false)
    const done = queue.send(draft())
    done.catch(() => {})
    await flush()
    queue.discard(CLIENT)
    expect(queue.list()).toEqual([])
    const calls = attempts.mock.calls.length
    onlineManager.setOnline(true)
    await vi.advanceTimersByTimeAsync(SEND_FAIL_MS * 2)
    expect(attempts).toHaveBeenCalledTimes(calls)
    await expect(done).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('discarding one send leaves the others', async () => {
    const { queue } = setup(async () => {
      throw new DataError('offline')
    })
    onlineManager.setOnline(false)
    queue.send(draft(CLIENT)).catch(() => {})
    queue.send(draft(OTHER_CLIENT)).catch(() => {})
    await flush()
    queue.discard(CLIENT)
    expect(queue.list().map((p) => p.clientId)).toEqual([OTHER_CLIENT])
  })

  it('clear drops everything, as signing out does, and rejects the waiting sends', async () => {
    const { queue, attempts } = setup(async () => {
      throw new DataError('offline')
    })
    onlineManager.setOnline(false)
    const done = queue.send(draft())
    await flush()
    queue.clear()
    expect(queue.list()).toEqual([])
    await expect(done).rejects.toMatchObject({ code: 'unauthenticated' })
    const calls = attempts.mock.calls.length
    onlineManager.setOnline(true)
    await vi.advanceTimersByTimeAsync(SEND_FAIL_MS)
    expect(attempts).toHaveBeenCalledTimes(calls)
  })
})

describe('guards', () => {
  /** A queue whose first post can be held open. */
  function held() {
    let release!: (r: SendResult) => void
    const started: string[] = []
    const ctx = setup((p) => {
      started.push(p.clientId)
      return p.clientId === CLIENT ? new Promise<SendResult>((resolve) => (release = resolve)) : Promise.resolve(result(p.clientId))
    })
    return { ...ctx, started, release: (r: SendResult) => release(r) }
  }

  it('clear() while one post is out and a second is queued: the second is never posted', async () => {
    const { queue, started, release, delivered } = held()
    const a = queue.send(draft(CLIENT))
    const b = queue.send(draft(OTHER_CLIENT))
    a.catch(() => {})
    b.catch(() => {})
    await flush()
    queue.clear()
    release(result(CLIENT))
    await flush()
    await vi.advanceTimersByTimeAsync(SEND_RETRY_MS * 2)
    expect(started).toEqual([CLIENT])
    expect(delivered).not.toHaveBeenCalled() // the caches of whoever is there now are left alone
    expect(queue.list()).toEqual([])
  })

  it('discard() of the second while the first is out: the second is never posted', async () => {
    const { queue, started, release } = held()
    const a = queue.send(draft(CLIENT))
    queue.send(draft(OTHER_CLIENT)).catch(() => {})
    await flush()
    queue.discard(OTHER_CLIENT)
    release(result(CLIENT))
    await a
    await flush()
    expect(started).toEqual([CLIENT])
  })

  it('a discarded send whose post was out still refreshes the caches (the message exists)', async () => {
    const { queue, release, delivered } = held()
    queue.send(draft(CLIENT)).catch(() => {})
    await flush()
    queue.discard(CLIENT)
    release(result(CLIENT))
    await flush()
    expect(delivered).toHaveBeenCalledTimes(1)
  })

  it('a request that fails while the browser thinks it is online is tried again every few seconds', async () => {
    let calls = 0
    const { queue } = setup(async (p) => {
      if (++calls < 3) throw new DataError('offline') // a fetch TypeError
      return result(p.clientId)
    })
    const done = queue.send(draft())
    await flush()
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(SEND_RETRY_MS)
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(SEND_RETRY_MS)
    expect(await done).toEqual(result(CLIENT))
  })

  it('a conflict on the first direct send (a lost race) is tried again; on a conversation it fails at once', async () => {
    let calls = 0
    const { queue } = setup(async (p) => {
      if ('userId' in p.target && ++calls === 1) throw new DataError('conflict')
      return result(p.clientId)
    })
    const direct = queue.send(draft(CLIENT, { userId: 'u2' }))
    await flush()
    expect(queue.list()[0]!.status).toBe('sending')
    await vi.advanceTimersByTimeAsync(SEND_RETRY_MS)
    expect(await direct).toEqual(result(CLIENT))
  })

  it('retarget moves the waiting sends to the same friend from the same author to the new conversation', async () => {
    const targets: unknown[] = []
    const { queue } = setup(async (p) => {
      targets.push(p.target)
      throw new DataError('offline')
    })
    onlineManager.setOnline(false)
    queue.send(draft(CLIENT, { userId: 'u2' })).catch(() => {})
    queue.send(draft(OTHER_CLIENT, { userId: 'u2' })).catch(() => {})
    queue.send({ ...draft('01J0000000000000000000000C', { userId: 'u3' }) }).catch(() => {})
    await flush()
    queue.retarget('u2', 'me', 'cNew')
    expect(queue.list().map((p) => p.target)).toEqual([{ conversationId: 'cNew' }, { conversationId: 'cNew' }, { userId: 'u3' }])
  })
})

