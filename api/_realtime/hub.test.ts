// The in-process hub (RC-spec "Hub", PLAN RC.5). Everything is in memory: a fake socket, fake loaders, an injected clock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ID } from '../../shared/domain/types.ts'
import { REALTIME } from '../../shared/rules/realtime.ts'
import type { ServerEvent } from '../../shared/realtime/events.ts'
import { createHub, getHub, WS_CLOSE, type Hub, type HubLoaders, type HubMember, type SocketLike } from './hub.ts'

interface FakeSocket extends SocketLike {
  sent: string[]
  closed: { code: number; reason?: string }[]
  /** The events this socket received, parsed. */
  got(): ServerEvent[]
}

function socket(): FakeSocket {
  const sent: string[] = []
  const closed: { code: number; reason?: string }[] = []
  return {
    sent,
    closed,
    send: (s) => void sent.push(s),
    close: (code, reason) => void closed.push({ code, reason }),
    got: () => sent.map((s) => JSON.parse(s) as ServerEvent),
  }
}

interface World {
  /** Active members by conversation. */
  members: Record<string, ID[]>
  friends: Record<string, ID[]>
  /** When each person joined (default: before every message of these tests). */
  joined: Record<ID, string>
  /** People with "Show when I'm online" off. */
  hidden: Set<ID>
  banned: Set<ID>
}

function world(init: Partial<World> = {}): World {
  return { members: {}, friends: {}, joined: {}, hidden: new Set(), banned: new Set(), ...init }
}

function loadersOf(w: World) {
  return {
    members: vi.fn<(id: ID) => HubMember[] | Promise<HubMember[]>>((id) =>
      (w.members[id] ?? []).map((userId) => ({ userId, joinedAt: w.joined[userId] ?? EARLY })),
    ),
    friends: vi.fn<(id: ID) => ID[] | Promise<ID[]>>((id) => w.friends[id] ?? []),
    showsOnline: vi.fn((id: ID) => !w.hidden.has(id)),
    blocked: vi.fn<(id: ID) => boolean | Promise<boolean>>((id) => w.banned.has(id)),
  } satisfies HubLoaders
}

const changed = (conversationId: string) => ({ t: 'conversation.changed', conversationId }) satisfies ServerEvent
const presence = (userId: string, online: boolean) => ({ t: 'presence', userId, online }) satisfies ServerEvent
const EARLY = '2020-01-01T00:00:00Z'
const messageOf = (t: 'message.new' | 'message.edited', conversationId: string, id = 'm1', createdAt = '2026-06-01T00:00:00Z') =>
  ({ t, message: { id, conversationId, authorId: 'ann', clientId: `c-${id}`, createdAt } }) as unknown as ServerEvent
const messageNew = (conversationId: string, id?: string, createdAt?: string) =>
  messageOf('message.new', conversationId, id, createdAt)

const EXPIRES = new Date('2030-01-01T00:00:00Z')

let hub: Hub
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  hub?.closeAll()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function open(h: Hub, userId: string, sessionId = `s-${userId}`, expires: Date | number = EXPIRES): FakeSocket {
  const s = socket()
  h.add(userId, sessionId, s, expires)
  return s
}

describe('fan-out to conversation members', () => {
  it('sends to every tab of each member, and to nobody else', async () => {
    const l = loadersOf(world({ members: { c1: ['ann', 'bob'] } }))
    hub = createHub(l)
    const a1 = open(hub, 'ann')
    const a2 = open(hub, 'ann', 's-ann-2')
    const b1 = open(hub, 'bob')
    const b2 = open(hub, 'bob', 's-bob-2')
    const eve = open(hub, 'eve')
    await hub.idle()
    for (const s of [a1, a2, b1, b2, eve]) s.sent.length = 0

    hub.publish(changed('c1'))
    await hub.idle()
    for (const s of [a1, a2, b1, b2]) expect(s.got()).toEqual([changed('c1')])
    expect(eve.sent).toEqual([])
    // One JSON text per event: every socket got the same string.
    expect(new Set([a1, a2, b1, b2].map((s) => s.sent[0])).size).toBe(1)
  })

  it('sends message.new to the author too (their other tabs) but not to a former member with an open socket', async () => {
    // `members` lists only ACTIVE members: "old" left the group but still has a tab open.
    const l = loadersOf(world({ members: { c1: ['ann', 'bob'] } }))
    hub = createHub(l)
    const author = open(hub, 'ann')
    const bob = open(hub, 'bob')
    const old = open(hub, 'old')
    await hub.idle()
    for (const s of [author, bob, old]) s.sent.length = 0

    hub.publish(messageNew('c1'))
    await hub.idle()
    expect(author.got()).toHaveLength(1)
    expect(bob.got()).toHaveLength(1)
    expect(old.sent).toEqual([])
  })

  it('does not send typing to the typist', async () => {
    hub = createHub(loadersOf(world({ members: { c1: ['ann', 'bob'] } })))
    const a = open(hub, 'ann')
    const b = open(hub, 'bob')
    await hub.idle()
    a.sent.length = b.sent.length = 0
    hub.publish({ t: 'typing', conversationId: 'c1', userId: 'ann' })
    await hub.idle()
    expect(a.sent).toEqual([])
    expect(b.got()).toHaveLength(1)
  })

  it('sends nothing for an event with no audience (pong, alert.changed without a recipient)', async () => {
    hub = createHub(loadersOf(world({ members: { c1: ['ann'] } })))
    const a = open(hub, 'ann')
    await hub.idle()
    a.sent.length = 0
    hub.publish({ t: 'pong' })
    hub.publish({ t: 'alert.changed', unread: 3 })
    await hub.idle()
    expect(a.sent).toEqual([])
  })
})

describe('membership cache (review focus 2)', () => {
  it('reads the member list once and serves the rest from memory', async () => {
    const l = loadersOf(world({ members: { c1: ['ann'] } }))
    hub = createHub(l)
    open(hub, 'ann')
    await hub.idle()
    hub.publish(changed('c1'))
    hub.publish(changed('c1'))
    hub.publish(changed('c1'))
    await hub.idle()
    expect(l.members).toHaveBeenCalledTimes(1)
  })

  it('a removed member gets nothing once the conversation is invalidated before the publish', async () => {
    const w = world({ members: { c1: ['ann', 'bob'] } })
    hub = createHub(loadersOf(w))
    const ann = open(hub, 'ann')
    const bob = open(hub, 'bob')
    await hub.idle()
    hub.publish(changed('c1'))
    await hub.idle()
    ann.sent.length = bob.sent.length = 0

    w.members.c1 = ['ann'] // bob was removed in the committed transaction
    hub.invalidateConversation('c1')
    hub.publish(messageNew('c1'))
    await hub.idle()
    expect(ann.got()).toHaveLength(1)
    expect(bob.sent).toEqual([])
  })

  it('an added member gets the event once the conversation is invalidated', async () => {
    const w = world({ members: { c1: ['ann'] } })
    hub = createHub(loadersOf(w))
    open(hub, 'ann')
    const bob = open(hub, 'bob')
    hub.publish(changed('c1'))
    await hub.idle()
    w.members.c1 = ['ann', 'bob']
    hub.invalidateConversation('c1')
    hub.publish(changed('c1'))
    await hub.idle()
    expect(bob.got()).toEqual([changed('c1')])
  })

  it('does not store a list that was loading when the conversation was invalidated', async () => {
    const w = world({ members: { c1: ['ann', 'bob'] } })
    const l = loadersOf(w)
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    l.members.mockImplementationOnce(async (id: ID) => {
      const stale = (w.members[id] ?? []).map((userId) => ({ userId, joinedAt: EARLY }))
      await gate
      return stale
    })
    hub = createHub(l)
    const bob = open(hub, 'bob')
    await hub.idle()
    hub.publish(changed('c1')) // starts the slow load of the OLD list
    w.members.c1 = ['ann'] // bob is removed and the repository invalidates
    hub.invalidateConversation('c1')
    release()
    await hub.idle()
    expect(bob.sent).toEqual([]) // the event waited for the load and then read the fresh list
    hub.publish(changed('c1')) // must read the new list, not the stale one
    await hub.idle()
    expect(bob.sent).toEqual([])
  })

  it('isMember uses the same cache', async () => {
    const w = world({ members: { c1: ['ann'] } })
    const l = loadersOf(w)
    hub = createHub(l)
    expect(await hub.isMember('ann', 'c1')).toBe(true)
    expect(await hub.isMember('bob', 'c1')).toBe(false)
    expect(l.members).toHaveBeenCalledTimes(1)
    w.members.c1 = ['bob']
    hub.invalidateConversation('c1')
    expect(await hub.isMember('bob', 'c1')).toBe(true)
    expect(await hub.isMember('ann', 'c1')).toBe(false)
  })
})

describe('membership periods (review focus 1)', () => {
  it('a member added while a message waits for its list does not get that message, but gets the "added" line', async () => {
    const T1 = '2026-06-01T10:00:00Z'
    const T2 = '2026-06-01T10:00:05Z'
    const w = world({ members: { c1: ['ann', 'bob'] } })
    const l = loadersOf(w)
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    l.members.mockImplementationOnce(async (id: ID) => {
      const old = (w.members[id] ?? []).map((userId) => ({ userId, joinedAt: EARLY }))
      await gate
      return old
    })
    hub = createHub(l)
    const bob = open(hub, 'bob')
    const carol = open(hub, 'carol')
    await hub.idle()
    bob.sent.length = carol.sent.length = 0

    hub.publish(messageNew('c1', 'm1', T1)) // waits for the slow load
    w.members.c1 = ['ann', 'bob', 'carol'] // carol is added after M1 was committed
    w.joined.carol = T2
    hub.invalidateConversation('c1')
    hub.publish(messageNew('c1', 'm2', T2)) // the "added" line, made at the moment she joined
    release()
    await hub.idle()

    expect(bob.got().map((e) => (e.t === 'message.new' ? e.message.id : e.t))).toEqual(['m1', 'm2'])
    expect(carol.got().map((e) => (e.t === 'message.new' ? e.message.id : e.t))).toEqual(['m2'])
  })

  it('the same holds for an edit of an older message, and a message at exactly joinedAt is delivered', async () => {
    const w = world({ members: { c1: ['ann', 'carol'] }, joined: { carol: '2026-06-01T10:00:00Z' } })
    hub = createHub(loadersOf(w))
    const carol = open(hub, 'carol')
    await hub.idle()
    carol.sent.length = 0
    hub.publish(messageOf('message.edited', 'c1', 'old', '2026-06-01T09:59:59.999Z'))
    hub.publish(messageOf('message.new', 'c1', 'edge', '2026-06-01T10:00:00Z'))
    await hub.idle()
    expect(carol.got().map((e) => (e.t === 'message.new' ? e.message.id : e.t))).toEqual(['edge'])
  })
})

describe('bounded cache', () => {
  it('does not store member lists of conversations that do not exist (client-chosen ids)', async () => {
    const l = loadersOf(world({ members: { c1: ['ann'] } }))
    hub = createHub(l)
    expect(await hub.isMember('ann', 'c1')).toBe(true)
    const before = hub.cacheSize()
    for (let i = 0; i < 1000; i++) expect(await hub.isMember('ann', `made-up-${i}-${Math.random()}`)).toBe(false)
    expect(hub.cacheSize()).toBe(before)
  })

  it('an event for a conversation with nobody in it reaches nobody and is not cached either', async () => {
    hub = createHub(loadersOf(world()))
    const ann = open(hub, 'ann')
    await hub.idle()
    const before = hub.cacheSize()
    hub.publish(changed('empty'))
    await hub.idle()
    expect(ann.sent).toEqual([])
    expect(hub.cacheSize()).toBe(before)
  })

  it('isMember reads again when the conversation was invalidated while it waited', async () => {
    const w = world({ members: { c1: ['ann'] } })
    const l = loadersOf(w)
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    l.members.mockImplementationOnce(async () => {
      const stale = [{ userId: 'ann', joinedAt: EARLY }]
      await gate
      return stale
    })
    hub = createHub(l)
    const answer = hub.isMember('ann', 'c1')
    w.members.c1 = []
    hub.invalidateConversation('c1')
    release()
    expect(await answer).toBe(false)
  })
})

describe('delivery order and failures', () => {
  it('keeps events in publish order when the first one waits for a loader', async () => {
    const l = loadersOf(world({ members: { c1: ['ann'], c2: ['ann'] } }))
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    l.members.mockImplementation(async (id: ID) => {
      if (id === 'c1') await gate
      return [{ userId: 'ann', joinedAt: EARLY }]
    })
    hub = createHub(l)
    const ann = open(hub, 'ann')
    hub.publish(changed('c2')) // warms the c2 list
    await hub.idle()
    ann.sent.length = 0
    hub.publish(changed('c1')) // slow load
    hub.publish(changed('c2')) // its list is cached, but it must still wait for c1
    release()
    await hub.idle()
    expect(ann.got()).toEqual([changed('c1'), changed('c2')])
  })

  it('drops the event when a loader fails, logs only the error name, and tries again next time', async () => {
    const l = loadersOf(world({ members: { c1: ['ann'] } }))
    l.members.mockRejectedValueOnce(Object.assign(new Error('password=hunter2 host=db'), { name: 'PgError' }))
    hub = createHub(l)
    const ann = open(hub, 'ann')
    await hub.idle()
    ann.sent.length = 0
    hub.publish(changed('c1'))
    await hub.idle()
    expect(ann.sent).toEqual([])
    const logged = vi.mocked(console.error).mock.calls.flat().join(' ')
    expect(logged).toContain('PgError')
    expect(logged).not.toContain('hunter2')
    hub.publish(changed('c1'))
    await hub.idle()
    expect(ann.got()).toEqual([changed('c1')])
  })

  it('logs "unsettled" and drops the event when a state keeps being invalidated while it loads', async () => {
    const l = loadersOf(world({ members: { c1: ['ann'] } }))
    hub = createHub(l)
    const ann = open(hub, 'ann')
    await hub.idle()
    ann.sent.length = 0
    l.blocked.mockImplementation(async (id: ID) => {
      await Promise.resolve()
      hub.invalidateUser(id) // every load is overtaken by an invalidation
      return false
    })
    hub.invalidateUser('ann')
    hub.publish(changed('c1'))
    await hub.idle()
    expect(ann.sent).toEqual([])
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('unsettled')
  })

  it('removes a socket whose send throws, and still serves the others', async () => {
    hub = createHub(loadersOf(world({ members: { c1: ['ann'] } })))
    const bad = open(hub, 'ann')
    bad.send = () => {
      throw new Error('socket is closed')
    }
    const good = open(hub, 'ann', 's-ann-2')
    await hub.idle()
    good.sent.length = 0
    expect(hub.size()).toBe(2)
    hub.publish(changed('c1'))
    await hub.idle()
    expect(good.got()).toEqual([changed('c1')])
    expect(hub.size()).toBe(1)
  })
})

describe('other audiences', () => {
  it('alert.changed goes only to its recipient', async () => {
    hub = createHub(loadersOf(world()))
    const ann = open(hub, 'ann')
    const bob = open(hub, 'bob')
    await hub.idle()
    ann.sent.length = bob.sent.length = 0
    hub.publish({ t: 'alert.changed', unread: 4 }, 'bob')
    await hub.idle()
    expect(ann.sent).toEqual([])
    expect(bob.got()).toEqual([{ t: 'alert.changed', unread: 4 }])
  })

  it('post.counts goes to everyone connected; feed.posted skips its author', async () => {
    hub = createHub(loadersOf(world()))
    const ann = open(hub, 'ann')
    const bob = open(hub, 'bob')
    await hub.idle()
    ann.sent.length = bob.sent.length = 0
    hub.publish({ t: 'post.counts', postId: 'p1', likeCount: 1, commentCount: 0, actorId: 'ann' })
    hub.publish({ t: 'feed.posted', authorId: 'ann' })
    await hub.idle()
    expect(ann.got().map((e) => e.t)).toEqual(['post.counts'])
    expect(bob.got().map((e) => e.t)).toEqual(['post.counts', 'feed.posted'])
  })
})

describe('blocked people', () => {
  it('get nothing, and are read once per connection', async () => {
    const w = world({ members: { c1: ['ann', 'bob'] }, banned: new Set(['bob']) })
    const l = loadersOf(w)
    hub = createHub(l)
    const ann = open(hub, 'ann')
    const bob = open(hub, 'bob')
    await hub.idle()
    ann.sent.length = bob.sent.length = 0
    hub.publish(changed('c1'))
    hub.publish(changed('c1'))
    await hub.idle()
    expect(ann.got()).toHaveLength(2)
    expect(bob.sent).toEqual([])
    expect(l.blocked.mock.calls.filter(([id]) => id === 'bob')).toHaveLength(1)
  })

  it('nobody gets the event when a block state cannot be read', async () => {
    const l = loadersOf(world({ members: { c1: ['ann', 'bob'] } }))
    l.blocked.mockImplementation(async (id: ID) => {
      if (id === 'bob') throw Object.assign(new Error('connection lost'), { name: 'PgError' })
      return false
    })
    hub = createHub(l)
    const ann = open(hub, 'ann')
    const bob = open(hub, 'bob')
    await hub.idle()
    ann.sent.length = bob.sent.length = 0
    hub.publish(changed('c1'))
    await hub.idle()
    expect(ann.sent).toEqual([])
    expect(bob.sent).toEqual([])
  })

  it('everyone and alert.changed skip a blocked person', async () => {
    hub = createHub(loadersOf(world({ banned: new Set(['bob']) })))
    const ann = open(hub, 'ann')
    const bob = open(hub, 'bob')
    await hub.idle()
    ann.sent.length = bob.sent.length = 0
    hub.publish({ t: 'post.counts', postId: 'p1', likeCount: 1, commentCount: 0, actorId: 'zed' })
    hub.publish({ t: 'alert.changed', unread: 2 }, 'bob')
    hub.publish({ t: 'alert.changed', unread: 2 }, 'ann')
    await hub.idle()
    expect(bob.sent).toEqual([])
    expect(ann.got().map((e) => e.t)).toEqual(['post.counts', 'alert.changed'])
  })

  it('invalidateUser makes the hub read the block state again', async () => {
    const w = world({ members: { c1: ['bob'] }, banned: new Set(['bob']) })
    hub = createHub(loadersOf(w))
    const bob = open(hub, 'bob')
    hub.publish(changed('c1'))
    await hub.idle()
    expect(bob.sent).toEqual([])
    w.banned.delete('bob')
    hub.invalidateUser('bob')
    hub.publish(changed('c1'))
    await hub.idle()
    expect(bob.got()).toEqual([changed('c1')])
  })
})

describe('presence', () => {
  const friends = { ann: ['bob', 'cy', 'dee'], bob: ['ann'], cy: ['ann'], dee: ['ann'] }

  it('the first socket tells friends who have it on; the last one tells them offline; other tabs say nothing', async () => {
    const w = world({ friends, hidden: new Set(['dee']) })
    hub = createHub(loadersOf(w))
    const bob = open(hub, 'bob')
    const cy = open(hub, 'cy')
    const dee = open(hub, 'dee') // has "Show when I'm online" off: neither sees nor is seen
    await hub.idle()
    for (const s of [bob, cy, dee]) s.sent.length = 0

    const a1 = open(hub, 'ann')
    await hub.idle()
    expect(bob.got()).toEqual([presence('ann', true)])
    expect(cy.got()).toEqual([presence('ann', true)])
    expect(dee.sent).toEqual([])
    expect(a1.sent).toEqual([]) // no presence about yourself

    const a2 = open(hub, 'ann', 's-ann-2')
    await hub.idle()
    expect(bob.got()).toHaveLength(1) // second tab: no new event

    hub.remove(a1)
    await hub.idle()
    expect(bob.got()).toHaveLength(1) // one tab still open: not offline

    hub.remove(a2)
    hub.remove(a2) // idempotent
    await hub.idle()
    expect(bob.got()).toEqual([presence('ann', true), presence('ann', false)])
    expect(dee.sent).toEqual([])
  })

  it('says nothing when the person it is about has it off', async () => {
    const w = world({ friends, hidden: new Set(['ann']) })
    hub = createHub(loadersOf(w))
    const bob = open(hub, 'bob')
    await hub.idle()
    open(hub, 'ann')
    await hub.idle()
    expect(bob.sent).toEqual([])
  })

  it('does not tell friends who are not connected, nor non-friends', async () => {
    const w = world({ friends: { ann: ['bob'], bob: ['ann'] } })
    const l = loadersOf(w)
    hub = createHub(l)
    const eve = open(hub, 'eve')
    await hub.idle()
    open(hub, 'ann')
    await hub.idle()
    expect(eve.sent).toEqual([])
    // bob has no socket: his "Show when I'm online" is not even read.
    expect(l.showsOnline.mock.calls.map(([id]) => id)).not.toContain('bob')
  })

  it('a friend change takes effect after invalidateUser', async () => {
    const w = world({ friends: { ann: [] } })
    hub = createHub(loadersOf(w))
    const bob = open(hub, 'bob')
    const a1 = open(hub, 'ann')
    await hub.idle()
    expect(bob.sent).toEqual([])
    w.friends.ann = ['bob']
    w.friends.bob = ['ann']
    hub.invalidateUser('ann')
    hub.invalidateUser('bob')
    hub.remove(a1)
    await hub.idle()
    expect(bob.got()).toEqual([presence('ann', false)])
  })

  describe('onlineFriends', () => {
    it('lists friends with a recently live socket when both have it on', async () => {
      const w = world({ friends: { ann: ['bob', 'cy', 'dee', 'far'] }, hidden: new Set(['cy']) })
      let t = 1_000_000
      hub = createHub(loadersOf(w), () => t)
      open(hub, 'ann')
      open(hub, 'bob')
      open(hub, 'cy')
      const dee = open(hub, 'dee')
      expect(await hub.onlineFriends('ann')).toEqual(['bob', 'dee']) // cy hides, far has no socket

      t += REALTIME.presenceMs // exactly at the window: still online
      expect(await hub.onlineFriends('ann')).toEqual(['bob', 'dee'])
      t += 1 // one ms past it: nobody was touched
      expect(await hub.onlineFriends('ann')).toEqual([])
      hub.touch(dee)
      expect(await hub.onlineFriends('ann')).toEqual(['dee'])
    })

    it('isOnline: a socket heard within the window, whatever the setting says (RC.7)', () => {
      const w = world({ hidden: new Set(['ann']) })
      let t = 1_000_000
      hub = createHub(loadersOf(w), () => t)
      expect(hub.isOnline('ann')).toBe(false)
      const sock = open(hub, 'ann')
      expect(hub.isOnline('ann')).toBe(true) // hidden people are still connected
      t += REALTIME.presenceMs
      expect(hub.isOnline('ann')).toBe(true)
      t += 1
      expect(hub.isOnline('ann')).toBe(false)
      hub.touch(sock)
      expect(hub.isOnline('ann')).toBe(true)
      hub.remove(sock)
      expect(hub.isOnline('ann')).toBe(false)
    })

    it('is empty for a person who has it off', async () => {
      const w = world({ friends: { ann: ['bob'] }, hidden: new Set(['ann']) })
      hub = createHub(loadersOf(w))
      open(hub, 'ann')
      open(hub, 'bob')
      expect(await hub.onlineFriends('ann')).toEqual([])
    })
  })
})

describe('sockets per person', () => {
  it('closes the 11th with 1008 and keeps the first ten', async () => {
    hub = createHub(loadersOf(world({ members: { c1: ['ann'] } })))
    const tabs = Array.from({ length: REALTIME.maxSocketsPerUser }, (_, i) => open(hub, 'ann', `s${i}`))
    expect(hub.size()).toBe(10)
    const extra = open(hub, 'ann', 's10')
    expect(extra.closed).toEqual([{ code: 1008, reason: expect.any(String) }])
    expect(hub.size()).toBe(10)
    hub.publish(changed('c1'))
    await hub.idle()
    expect(extra.sent).toEqual([])
    for (const s of tabs) expect(s.got()).toEqual([changed('c1')])
    // Someone else is not limited by it, and a freed slot can be used again.
    open(hub, 'bob')
    hub.remove(tabs[0]!)
    const again = open(hub, 'ann', 's11')
    expect(again.closed).toEqual([])
    expect(hub.size()).toBe(11)
  })
})

describe('session end', () => {
  it('closes with 4001 at expiresAt, not before', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-13T10:00:00Z'))
    hub = createHub(loadersOf(world()))
    const s = open(hub, 'ann', 's1', new Date('2026-12-13T10:00:10Z'))
    vi.advanceTimersByTime(9_999)
    expect(s.closed).toEqual([])
    expect(hub.size()).toBe(1)
    vi.advanceTimersByTime(1)
    expect(s.closed).toEqual([{ code: WS_CLOSE.sessionEnded, reason: expect.any(String) }])
    expect(WS_CLOSE.sessionEnded).toBe(4001)
    expect(hub.size()).toBe(0)
  })

  it('accepts expiresAt as epoch milliseconds, and closes at once when it has passed', () => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
    hub = createHub(loadersOf(world()))
    const later = open(hub, 'ann', 's1', 15_000)
    vi.advanceTimersByTime(5_000)
    expect(later.closed.map((c) => c.code)).toEqual([4001])
    const past = open(hub, 'bob', 's2', 9_000)
    expect(past.closed.map((c) => c.code)).toEqual([4001])
    expect(hub.size()).toBe(0)
  })

  it('a removed socket gets no timer close, and a long session does not fire early', () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    hub = createHub(loadersOf(world()))
    const gone = open(hub, 'ann', 's1', 5_000)
    hub.remove(gone)
    const thirtyDays = 30 * 86_400_000 // more than the 2^31 ms a timer can hold
    const long = open(hub, 'bob', 's2', thirtyDays)
    vi.advanceTimersByTime(5_000)
    expect(gone.closed).toEqual([])
    vi.advanceTimersByTime(2 ** 31)
    expect(long.closed).toEqual([])
    vi.advanceTimersByTime(thirtyDays - 5_000 - 2 ** 31 - 1)
    expect(long.closed).toEqual([])
    vi.advanceTimersByTime(1)
    expect(long.closed.map((c) => c.code)).toEqual([4001])
  })

  it('leaves no timer running after the last socket is removed', () => {
    vi.useFakeTimers()
    hub = createHub(loadersOf(world()))
    const s = open(hub, 'ann', 's1', Date.now() + 60_000)
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    hub.remove(s)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('add edge cases', () => {
  it('survives a socket whose close throws, for an expired session and for the 11th socket', () => {
    hub = createHub(loadersOf(world()))
    const boom = () => {
      throw new Error('already closed')
    }
    const expired = socket()
    expired.close = boom
    expect(() => hub.add('ann', 's', expired, Date.now() - 1)).not.toThrow()
    for (let i = 0; i < REALTIME.maxSocketsPerUser; i++) open(hub, 'bob', `s${i}`)
    const extra = socket()
    extra.close = boom
    expect(() => hub.add('bob', 's11', extra, EXPIRES)).not.toThrow()
    expect(hub.size()).toBe(10)
  })

  it('adding the same socket twice registers it once, with one timer', () => {
    vi.useFakeTimers()
    hub = createHub(loadersOf(world()))
    const s = socket()
    hub.add('ann', 's1', s, Date.now() + 60_000)
    hub.add('ann', 's1', s, Date.now() + 60_000)
    expect(hub.size()).toBe(1)
    expect(vi.getTimerCount()).toBe(1)
    hub.remove(s)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('closeSession and closeUser', () => {
  it('closeSession closes only that session, with 4001', async () => {
    hub = createHub(loadersOf(world({ members: { c1: ['ann'] } })))
    const phone = open(hub, 'ann', 'phone')
    const laptop = open(hub, 'ann', 'laptop')
    const laptop2 = open(hub, 'ann', 'laptop')
    hub.closeSession('laptop')
    expect(laptop.closed.map((c) => c.code)).toEqual([4001])
    expect(laptop2.closed.map((c) => c.code)).toEqual([4001])
    expect(phone.closed).toEqual([])
    expect(hub.size()).toBe(1)
    hub.publish(changed('c1'))
    await hub.idle()
    expect(phone.got()).toEqual([changed('c1')])
    expect(laptop.sent).toEqual([])
    hub.closeSession('nobody') // unknown session: no error
  })

  it('closeUser closes every socket of that person with the given code, and nobody else', () => {
    hub = createHub(loadersOf(world()))
    const a1 = open(hub, 'ann', 'a1')
    const a2 = open(hub, 'ann', 'a2')
    const bob = open(hub, 'bob')
    hub.closeUser('ann', WS_CLOSE.blocked)
    expect(a1.closed.map((c) => c.code)).toEqual([4003])
    expect(a2.closed.map((c) => c.code)).toEqual([4003])
    expect(bob.closed).toEqual([])
    expect(hub.size()).toBe(1)
    hub.closeUser('ann', 4003) // already gone
    expect(a1.closed).toHaveLength(1)
  })

  it('add with checkedAt refuses a socket whose session was closed after the check began (RC.9)', () => {
    let t = 1_000_000
    hub = createHub(loadersOf(world()), () => t)
    const add = (user: string, session: string, checkedAt: number) => {
      const s = socket()
      hub.add(user, session, s, t + 3_600_000, checkedAt)
      return s
    }
    hub.closeSession('gone')
    hub.closeUser('banned', WS_CLOSE.blocked)
    hub.closeUser('reset', WS_CLOSE.sessionEnded)
    // the check began before the close: refused, with that close's code, and not registered
    expect(add('ann', 'gone', t - 1).closed.map((c) => c.code)).toEqual([4001])
    expect(add('banned', 'x', t - 1).closed.map((c) => c.code)).toEqual([4003])
    expect(add('reset', 'x', t - 1).closed.map((c) => c.code)).toEqual([4001])
    expect(hub.size()).toBe(0)
    // the check began after it: accepted (a new sign-in), and so is a different session or person
    t += 5
    expect(add('ann', 'gone', t).closed).toEqual([])
    expect(add('ann', 'other', t - 3).closed).toEqual([])
    expect(hub.size()).toBe(2)
    // no checkedAt: no check against the record
    const plain = socket()
    hub.add('banned', 'y', plain, t + 3_600_000)
    expect(plain.closed).toEqual([])
  })

  it('forgets a close after a minute, and keeps the record bounded to that minute (RC.9)', () => {
    let t = 1_000_000
    hub = createHub(loadersOf(world()), () => t)
    hub.closeSession('old')
    t += 61_000
    hub.closeSession('new') // prunes 'old'
    const old = socket()
    hub.add('ann', 'old', old, t + 3_600_000, 0)
    expect(old.closed).toEqual([])
    const fresh = socket()
    hub.add('ann', 'new', fresh, t + 3_600_000, 0)
    expect(fresh.closed.map((c) => c.code)).toEqual([4001])
  })

  it('closing the last socket of a person publishes offline once', async () => {
    const w = world({ friends: { ann: ['bob'], bob: ['ann'] } })
    hub = createHub(loadersOf(w))
    const bob = open(hub, 'bob')
    open(hub, 'ann', 'a1')
    open(hub, 'ann', 'a2')
    await hub.idle()
    bob.sent.length = 0
    hub.closeUser('ann', 4003)
    await hub.idle()
    expect(bob.got()).toEqual([presence('ann', false)])
  })

  it('a socket that throws on close is still removed', () => {
    hub = createHub(loadersOf(world()))
    const s = open(hub, 'ann')
    s.close = () => {
      throw new Error('already closed')
    }
    expect(() => hub.closeUser('ann', 4001)).not.toThrow()
    expect(hub.size()).toBe(0)
  })
})

describe('getHub', () => {
  it('is one hub per process, even when the module is loaded twice', async () => {
    const first = getHub()
    vi.resetModules()
    const again = await import('./hub.ts')
    expect(again.getHub()).toBe(first)
    expect(again.getHub()).toBe(again.getHub())
    expect(Object.getOwnPropertySymbols(globalThis)).toContain(Symbol.for('promptpit.realtime'))
  })

  it('serves the loaders it is given', async () => {
    const h = getHub()
    h.setLoaders(loadersOf(world({ members: { c1: ['ann'] } })))
    expect(await h.isMember('ann', 'c1')).toBe(true)
    h.setLoaders(loadersOf(world()))
    expect(await h.isMember('ann', 'c1')).toBe(false)
  })
})

describe('a hub nobody configured', () => {
  it('sends nothing, and says so once', async () => {
    const KEY = Symbol.for('promptpit.realtime')
    const g = globalThis as { [KEY]?: Hub }
    const kept = g[KEY]
    delete g[KEY]
    try {
      const fresh = getHub()
      expect(fresh).not.toBe(kept)
      const s = socket()
      fresh.add('ann', 's1', s, EXPIRES)
      fresh.publish({ t: 'alert.changed', unread: 1 }, 'ann')
      fresh.publish({ t: 'post.counts', postId: 'p', likeCount: 0, commentCount: 0, actorId: 'x' })
      await fresh.idle()
      expect(s.sent).toEqual([])
      const said = vi.mocked(console.error).mock.calls.filter((c) => String(c[0]).includes('before setLoaders'))
      expect(said).toHaveLength(1)
      fresh.closeAll()
    } finally {
      g[KEY] = kept
    }
  })
})
