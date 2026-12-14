// The send queue (RC-spec §8, PLAN RC.12): messages that could not be posted yet, kept in memory for this tab only. A send waits
// while the browser is offline or the server fails, and is posted again with the same `clientId` (the server answers a repeat
// with the message that exists, so a retry never doubles) when the browser comes back online or the live socket opens. After
// two minutes it is `failed` ("Not sent · Retry"); a refusal (a 4xx that is not "offline") fails at once. Nothing here touches
// the Query cache: the caller's `delivered` hook does, so the cache holds only what the server stored.
import { onlineManager } from '@tanstack/react-query'
import { DataError } from '@shared/domain/errors.ts'
import type { ChatSendInput, PendingSend, SendResult, SendTarget } from '../repos'
import type { Realtime } from '../realtime'

export type { ChatSendInput, PendingSend, SendResult, SendTarget }

/** A send that has waited this long is `failed`. */
export const SEND_FAIL_MS = 120_000
/** A server error is tried again this often while the send is `sending`. */
export const SEND_RETRY_MS = 5_000

export interface QueueDeps {
  /** One post of the message (never retries on its own). Rejects `DataError`. */
  attempt(send: PendingSend): Promise<SendResult>
  /** The server stored the message: the cache and drafts catch up. The send stays listed until this settles. */
  delivered(send: PendingSend, result: SendResult): Promise<void>
  /** The live socket now, if any; it can change while sends wait (sign-out and sign-in make a new one). */
  realtime(): Pick<Realtime, 'onOpen'> | undefined
  now?: () => number
}

export type NewSend = Pick<PendingSend, 'clientId' | 'authorId' | 'epoch' | 'target' | 'input'>

export interface ChatQueue {
  /** Queues a message and posts it as soon as it can. Resolves when the server has it; rejects when the send fails. A clientId that is already queued is the same item. */
  send(send: NewSend): Promise<SendResult>
  /** Starts the two minutes again and posts again (the one post in flight, if there is one, is not doubled). Rejects `not_found` for an unknown id. */
  retry(clientId: string): Promise<SendResult>
  /** Drops an unsent message. If its post is already out it may still arrive. */
  discard(clientId: string): void
  /** The sends not yet delivered, oldest first. The same array until something changes. */
  list(): readonly PendingSend[]
  subscribe(fn: () => void): () => void
  /** Signed out, or someone else signed in: nothing queued survives, and nothing is posted. */
  clear(): void
  /** A first direct message created the conversation: the other sends to that person from that author now go to it. */
  retarget(userId: string, authorId: string, conversationId: string): void
}

interface Deferred {
  promise: Promise<SendResult>
  resolve(result: SendResult): void
  reject(error: unknown): void
}

interface Entry {
  send: PendingSend
  deferred: Deferred
  /** A post is in flight: no second one starts. */
  busy: boolean
  /** The server has the message; the entry waits only for the caches. */
  delivered: boolean
  /** `clear()` dropped it (the person went): its caches and drafts are not touched. */
  cleared: boolean
  /** The last transient error, which is what `failed` reports when the two minutes end. */
  lastError?: DataError
  timer?: ReturnType<typeof setTimeout>
}

function deferred(): Deferred {
  let resolve!: Deferred['resolve']
  let reject!: Deferred['reject']
  const promise = new Promise<SendResult>((res, rej) => {
    resolve = res
    reject = rej
  })
  // The caller may not wait for it (the list shows the failure): a rejection nobody awaits is not an error.
  promise.catch(() => {})
  return { promise, resolve, reject }
}

/**
 * Waiting can fix these: no network, or the server (or the network on the way) failed. The first send of a direct chat can also
 * lose a race to the other person's ("Please try again", `conflict`). Anything else is an answer.
 */
const transient = (error: unknown, send: PendingSend): error is DataError =>
  error instanceof DataError &&
  (error.code === 'offline' || error.code === 'server' || (error.code === 'conflict' && 'userId' in send.target))

export function createChatQueue(deps: QueueDeps): ChatQueue {
  const now = deps.now ?? Date.now
  const entries = new Map<string, Entry>()
  const listeners = new Set<() => void>()
  let snapshot: readonly PendingSend[] = []
  let pumping = false
  let dirty = false
  let offOnline: (() => void) | undefined
  let offOpen: (() => void) | undefined
  let armedFor: Pick<Realtime, 'onOpen'> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined

  const changed = () => {
    snapshot = [...entries.values()].map((e) => e.send)
    for (const fn of [...listeners]) fn()
  }

  /** Listens for what can make a waiting send go: the browser coming online and the socket opening. Called before every try. */
  const arm = () => {
    offOnline ??= onlineManager.subscribe((online) => online && pump())
    const realtime = deps.realtime()
    if (realtime !== armedFor) {
      offOpen?.()
      offOpen = realtime?.onOpen(pump)
      armedFor = realtime
    }
  }

  const disarm = () => {
    offOnline?.()
    offOpen?.()
    offOnline = offOpen = armedFor = undefined
    if (retryTimer !== undefined) clearTimeout(retryTimer)
    retryTimer = undefined
  }

  const stopTimer = (entry: Entry) => {
    if (entry.timer !== undefined) clearTimeout(entry.timer)
    entry.timer = undefined
  }

  const remove = (entry: Entry) => {
    stopTimer(entry)
    if (entries.get(entry.send.clientId) === entry) entries.delete(entry.send.clientId)
    if (entries.size === 0) disarm()
    changed()
  }

  const fail = (entry: Entry, error: DataError) => {
    stopTimer(entry)
    entry.send = { ...entry.send, status: 'failed', error }
    entry.deferred.reject(error)
    changed()
  }

  /** The two minutes since the first send: "Not sent". A post that is in flight still counts if it lands. */
  const startTimer = (entry: Entry) => {
    stopTimer(entry)
    const wait = Math.max(0, SEND_FAIL_MS - (now() - entry.send.firstAt))
    entry.timer = setTimeout(() => {
      entry.timer = undefined
      if (entries.get(entry.send.clientId) !== entry || entry.delivered || entry.send.status !== 'sending') return
      fail(entry, entry.lastError ?? new DataError('offline'))
    }, wait)
  }

  /** One try for one entry. Resolves `wait` when the next one must wait too (nothing got through), else `next`. */
  const run = async (entry: Entry): Promise<'wait' | 'next'> => {
    entry.busy = true
    let result: SendResult
    try {
      result = await deps.attempt(entry.send)
    } catch (error) {
      entry.busy = false
      if (entries.get(entry.send.clientId) !== entry) return 'next' // discarded or cleared meanwhile
      if (!transient(error, entry.send)) {
        fail(entry, error instanceof DataError ? error : new DataError('server'))
        return 'next'
      }
      entry.lastError = error
      if (entry.send.status === 'failed') return 'wait'
      // A browser that knows it is offline waits for its `online` event. Anything else (a server error, a request that failed
      // while the browser thinks it is online, a lost race) is tried again soon.
      const knownOffline = error.code === 'offline' && (!onlineManager.isOnline() || (typeof navigator !== 'undefined' && navigator.onLine === false))
      if (!knownOffline && retryTimer === undefined) {
        retryTimer = setTimeout(() => {
          retryTimer = undefined
          pump()
        }, SEND_RETRY_MS)
      }
      return 'wait'
    }
    entry.busy = false
    entry.delivered = true
    stopTimer(entry)
    // Still listed while the caches catch up, so the thread never shows a gap between "Sending…" and the stored message. A
    // person who has gone (`clear()`) leaves the caches of whoever is there now alone.
    if (!entry.cleared) await deps.delivered(entry.send, result).catch(() => undefined)
    remove(entry)
    entry.deferred.resolve(result)
    return 'next'
  }

  /** Tries every waiting send in order, one at a time (a thread keeps its order). Calls while it runs ask for one more pass. */
  function pump(): void {
    dirty = true
    if (pumping) return
    pumping = true
    void (async () => {
      try {
        while (dirty) {
          dirty = false
          for (const entry of [...entries.values()]) {
            // Dropped (`discard`, `clear`) while an earlier send was out: the copy this loop walks still holds it.
            if (entries.get(entry.send.clientId) !== entry) continue
            if (entry.send.status !== 'sending' || entry.busy || entry.delivered) continue
            arm()
            if ((await run(entry)) === 'wait') break
          }
        }
      } finally {
        pumping = false
      }
    })()
  }

  const restart = (entry: Entry) => {
    if (entry.send.status === 'failed') entry.deferred = deferred()
    const { clientId, authorId, epoch, target, input } = entry.send
    entry.send = { clientId, authorId, epoch, target, input, firstAt: now(), status: 'sending' }
    delete entry.lastError
    startTimer(entry)
    changed()
  }

  const retry = (clientId: string): Promise<SendResult> => {
    const entry = entries.get(clientId)
    if (!entry) return Promise.reject(new DataError('not_found', 'That message is no longer waiting'))
    if (entry.delivered) return entry.deferred.promise
    restart(entry)
    arm()
    pump()
    return entry.deferred.promise
  }

  return {
    send(input) {
      if (entries.has(input.clientId)) return retry(input.clientId)
      const entry: Entry = {
        send: { ...input, firstAt: now(), status: 'sending' },
        deferred: deferred(),
        busy: false,
        delivered: false,
        cleared: false,
      }
      entries.set(input.clientId, entry)
      arm()
      startTimer(entry)
      changed()
      pump()
      return entry.deferred.promise
    },

    retry,

    discard(clientId) {
      const entry = entries.get(clientId)
      if (!entry) return
      entry.deferred.reject(new DOMException('The message was discarded', 'AbortError'))
      remove(entry)
    },

    list: () => snapshot,

    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },

    retarget(userId, authorId, conversationId) {
      let moved = false
      for (const entry of entries.values()) {
        const { send } = entry
        if (entry.delivered || send.authorId !== authorId || !('userId' in send.target) || send.target.userId !== userId) continue
        entry.send = { ...send, target: { conversationId } }
        moved = true
      }
      if (moved) changed()
    },

    clear() {
      for (const entry of entries.values()) {
        entry.cleared = true
        stopTimer(entry)
        entry.deferred.reject(new DataError('unauthenticated'))
      }
      entries.clear()
      disarm()
      changed()
    },
  }
}
