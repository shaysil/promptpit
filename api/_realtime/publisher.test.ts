import { afterEach, describe, expect, it, vi } from 'vitest'
import { noopPublisher, Outbox, publisherOf, recordingPublisher, type Publisher } from './publisher.ts'

afterEach(() => vi.restoreAllMocks())

type Queued = Parameters<Outbox['add']>[0]
const typing = (conversationId: string): Queued => ({ t: 'typing', conversationId, userId: 'u1' })
const read = (conversationId: string): Queued => ({ t: 'read', conversationId, userId: 'u1', messageId: 'm1' })
const unreadOf = async () => 0

describe('recordingPublisher', () => {
  it('records every call in order', () => {
    const p = recordingPublisher()
    p.invalidateConversation('c1')
    p.publish(typing('c1'))
    p.publish({ t: 'alert.changed', unread: 2 }, 'u2')
    p.invalidateUser('u3')
    p.closeUser('u3', 4003)
    p.closeSession('s1')
    expect(p.calls).toEqual([
      { op: 'invalidateConversation', conversationId: 'c1' },
      { op: 'publish', event: typing('c1') },
      { op: 'publish', event: { t: 'alert.changed', unread: 2 }, recipientId: 'u2' },
      { op: 'invalidateUser', userId: 'u3' },
      { op: 'closeUser', userId: 'u3', code: 4003 },
      { op: 'closeSession', sessionId: 's1' },
    ])
    expect(p.events).toEqual([typing('c1'), { t: 'alert.changed', unread: 2 }])
  })
})

describe('noopPublisher and publisherOf', () => {
  it('do nothing, and a missing hub is the no-op', () => {
    expect(() => {
      noopPublisher.publish(typing('c1'))
      noopPublisher.invalidateConversation('c1')
      noopPublisher.invalidateUser('u1')
      noopPublisher.closeUser('u1', 4001)
      noopPublisher.closeSession('s1')
    }).not.toThrow()
    expect(publisherOf({})).toBe(noopPublisher)
    const p = recordingPublisher()
    expect(publisherOf({ hub: () => p })).toBe(p)
  })
})

describe('Outbox', () => {
  it('invalidates a conversation before it publishes, even when it was added after the event', async () => {
    const p = recordingPublisher()
    const box = new Outbox()
    box.add(read('c1'))
    box.invalidate('c1')
    box.add(typing('c2'))
    await box.flush(p, unreadOf)
    expect(p.calls.map((c) => c.op)).toEqual(['invalidateConversation', 'publish', 'publish'])
    expect(p.calls[0]).toEqual({ op: 'invalidateConversation', conversationId: 'c1' })
    expect(p.events).toEqual([read('c1'), typing('c2')])
  })

  it('invalidates people together with conversations, all before any event, and each once', async () => {
    const p = recordingPublisher()
    const box = new Outbox()
    box.add(read('c1'))
    box.invalidateUser('u7')
    box.invalidateUser('u7')
    box.add({ t: 'presence', userId: 'u7', online: true })
    box.invalidate('c1')
    box.alertChanged('u2')
    await box.flush(p, unreadOf)
    expect(p.calls).toEqual([
      { op: 'invalidateConversation', conversationId: 'c1' },
      { op: 'invalidateUser', userId: 'u7' },
      { op: 'publish', event: read('c1') },
      { op: 'publish', event: { t: 'presence', userId: 'u7', online: true } },
      { op: 'publish', event: { t: 'alert.changed', unread: 0 }, recipientId: 'u2' },
    ])
  })

  it('does not publish presence of a person whose invalidation failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = recordingPublisher()
    const failing: Publisher = {
      ...p,
      invalidateUser(id) {
        if (id === 'u7') throw new Error('cache is broken')
        p.invalidateUser(id)
      },
    }
    const box = new Outbox()
    box.invalidateUser('u7')
    box.add({ t: 'presence', userId: 'u7', online: true })
    box.add({ t: 'presence', userId: 'u8', online: true })
    await box.flush(failing, unreadOf)
    expect(p.events).toEqual([{ t: 'presence', userId: 'u8', online: true }])
  })

  it('takes only events that name their own audience: alert.changed and pong are refused by the type', () => {
    const box = new Outbox()
    // @ts-expect-error alert.changed names no person: use alertChanged(userId)
    box.add({ t: 'alert.changed', unread: 1 })
    // @ts-expect-error pong is answered on the one socket, never queued
    box.add({ t: 'pong' })
    box.add(typing('c1'))
  })

  it('invalidates each conversation once', async () => {
    const p = recordingPublisher()
    const box = new Outbox()
    box.invalidate('c1')
    box.invalidate('c1')
    box.invalidate('c2')
    await box.flush(p, unreadOf)
    expect(p.calls).toEqual([
      { op: 'invalidateConversation', conversationId: 'c1' },
      { op: 'invalidateConversation', conversationId: 'c2' },
    ])
  })

  it('sends alert.changed to the recipient with the count unreadOf gives, once per person', async () => {
    const p = recordingPublisher()
    const box = new Outbox()
    box.alertChanged('u2')
    box.alertChanged('u3')
    box.alertChanged('u2')
    const asked: string[] = []
    await box.flush(p, async (userId) => {
      asked.push(userId)
      return userId === 'u2' ? 4 : 1
    })
    expect(asked).toEqual(['u2', 'u3'])
    expect(p.calls).toEqual([
      { op: 'publish', event: { t: 'alert.changed', unread: 4 }, recipientId: 'u2' },
      { op: 'publish', event: { t: 'alert.changed', unread: 1 }, recipientId: 'u3' },
    ])
  })

  it('publishes alerts after the invalidations and the added events', async () => {
    const p = recordingPublisher()
    const box = new Outbox()
    box.alertChanged('u2')
    box.add(typing('c1'))
    box.invalidate('c1')
    await box.flush(p, unreadOf)
    expect(p.calls.map((c) => c.op)).toEqual(['invalidateConversation', 'publish', 'publish'])
    expect(p.events.map((e) => e.t)).toEqual(['typing', 'alert.changed'])
  })

  it('addTo sends presence and conversation.changed to one named person, after the invalidations and the added events', async () => {
    const p = recordingPublisher()
    const box = new Outbox()
    box.addTo('u2', { t: 'presence', userId: 'u1', online: false })
    box.add(typing('c1'))
    box.addTo('u3', { t: 'conversation.changed', conversationId: 'c1' })
    box.invalidateUser('u1')
    box.invalidate('c1')
    box.alertChanged('u2')
    await box.flush(p, unreadOf)
    expect(p.calls).toEqual([
      { op: 'invalidateConversation', conversationId: 'c1' },
      { op: 'invalidateUser', userId: 'u1' },
      { op: 'publish', event: typing('c1') },
      { op: 'publish', event: { t: 'presence', userId: 'u1', online: false }, recipientId: 'u2' },
      { op: 'publish', event: { t: 'conversation.changed', conversationId: 'c1' }, recipientId: 'u3' },
      { op: 'publish', event: { t: 'alert.changed', unread: 0 }, recipientId: 'u2' },
    ])
  })

  it('empties itself: a second flush sends nothing', async () => {
    const p = recordingPublisher()
    const box = new Outbox()
    box.add(typing('c1'))
    box.invalidate('c1')
    box.alertChanged('u2')
    await box.flush(p, unreadOf)
    const sent = p.calls.length
    await box.flush(p, unreadOf)
    expect(p.calls).toHaveLength(sent)
  })

  it('an empty outbox calls nothing', async () => {
    const p = recordingPublisher()
    await new Outbox().flush(p, unreadOf)
    expect(p.calls).toEqual([])
  })

  it('logs only the error name when a step fails, never throws, and still sends the rest', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = recordingPublisher()
    const failing: Publisher = {
      ...p,
      publish(e, recipientId) {
        if (e.t === 'typing') throw new TypeError('select * from messages where body = secret')
        p.publish(e, recipientId)
      },
    }
    const box = new Outbox()
    box.add(typing('c1'))
    box.add(read('c1'))
    box.alertChanged('u2')
    await expect(box.flush(failing, async () => 2)).resolves.toBeUndefined()
    expect(p.events.map((e) => e.t)).toEqual(['read', 'alert.changed'])
    const text = log.mock.calls.flat().join(' ')
    expect(text).toContain('TypeError')
    expect(text).not.toContain('secret')
  })

  it('does not publish to a conversation whose invalidation failed (no leak to a former member)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = recordingPublisher()
    const failing: Publisher = {
      ...p,
      invalidateConversation(id) {
        if (id === 'c1') throw new Error('cache is broken')
        p.invalidateConversation(id)
      },
    }
    const box = new Outbox()
    box.invalidate('c1')
    box.invalidate('c2')
    box.add(read('c1'))
    box.add(read('c2'))
    box.alertChanged('u2')
    await box.flush(failing, async () => 1)
    expect(p.events.map((e) => e.t)).toEqual(['read', 'alert.changed'])
    expect(p.events[0]).toEqual(read('c2'))
  })

  it('skips one person when unreadOf fails, and still sends the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = recordingPublisher()
    const box = new Outbox()
    box.alertChanged('u2')
    box.alertChanged('u3')
    await box.flush(p, async (userId) => {
      if (userId === 'u2') throw new Error('db down')
      return 5
    })
    expect(p.calls).toEqual([{ op: 'publish', event: { t: 'alert.changed', unread: 5 }, recipientId: 'u3' }])
  })
})
