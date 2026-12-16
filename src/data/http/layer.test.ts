import { QueryClient, QueryObserver, onlineManager } from '@tanstack/react-query'
import { HttpResponse, delay } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  COMMENT,
  INFO,
  ME,
  OTHER,
  data,
  empty,
  failure,
  page,
  post,
  record,
  server,
  sessionHandlers,
  type Seen,
} from './test-server'
import type { DataLayer } from '../repos'
import type { Post } from '../types'
import { request } from './client'
import { keys, patchPost } from './keys'
import { createHttpDataLayer } from './layer'
import type { HttpSession } from './session'

const REQUEST = { id: 'r1', fromId: 'me', toId: 'u2', status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' }
const PREFS = { userId: 'me', like: true, comment: true, friend_request: true, friend_accept: true, friend_post: true, mention: true, listing_saved: true, listing_reviewed: true }

let queryClient: QueryClient
let layer: DataLayer
let seen: Seen[]

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  server.use(...sessionHandlers())
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  localStorage.clear()
})

/** Requests other than the ones that only learn who is signed in. */
const sent = () => seen.filter((s) => s.path !== '/api/auth/get-session' && s.path !== '/api/data/me')

const STARTED = { url: 'https://provider.test/authorize?state=s1', redirect: true }
const started = () => HttpResponse.json(STARTED)

type Row = [name: string, run: (l: DataLayer) => Promise<unknown>, expected: [string, string, unknown?], reply: () => Response]

const ROWS: Row[] = [
  ['users.get', (l) => l.users.get('u2'), ['GET', '/api/data/users/u2'], () => data({ ...OTHER })],
  ['users.getByHandle', (l) => l.users.getByHandle('omar'), ['GET', '/api/data/users/by-handle/omar'], () => data({ ...OTHER })],
  ['users.list', (l) => l.users.list(), ['GET', '/api/data/users'], () => data([])],
  ['media.cohort', (l) => l.media.cohort(), ['GET', '/api/data/media/cohort'], () => data({ usedBytes: 1, cap: 2, uploadsThisMonth: 3, uploadsCap: 4 })],
  ['users.update', (l) => l.users.update('me', { bio: 'x' }), ['PATCH', '/api/data/users/me', { bio: 'x' }], () => data({ ...ME })],
  [
    'posts.feed',
    (l) => l.posts.feed('me', { tab: 'friends', filter: 'prompts', limit: 10, before: 'abc' }),
    ['GET', '/api/data/feed?tab=friends&filter=prompts&limit=10&before=abc'],
    () => data(page([]) as never),
  ],
  ['posts.byAuthor', (l) => l.posts.byAuthor('u2', 10, 'abc'), ['GET', '/api/data/users/u2/posts?limit=10&before=abc'], () => data(page([]) as never)],
  ['posts.get', (l) => l.posts.get('p1'), ['GET', '/api/data/posts/p1'], () => data({ ...post('p1'), latestLiker: {} } as never)],
  [
    'posts.create',
    (l) => l.posts.create('me', { type: 'text', caption: 'hi' }),
    ['POST', '/api/data/posts', { type: 'text', caption: 'hi' }],
    () => data(post('p1') as never, 201),
  ],
  ['posts.update', (l) => l.posts.update('me', 'p1', { caption: 'y' }), ['PATCH', '/api/data/posts/p1', { caption: 'y' }], () => data(post('p1') as never)],
  ['posts.remove', (l) => l.posts.remove('me', 'p1'), ['DELETE', '/api/data/posts/p1'], empty],
  [
    'posts.refreshRepoRef',
    (l) => l.posts.refreshRepoRef('p1', { owner: 'a', name: 'b', url: 'https://github.com/a/b' }),
    ['PUT', '/api/data/posts/p1/repo', { owner: 'a', name: 'b', url: 'https://github.com/a/b' }],
    () => data(post('p1') as never),
  ],
  ['posts.byAuthor (projects)', (l) => l.posts.byAuthor('u2', 50, undefined, 'projects'), ['GET', '/api/data/users/u2/posts?limit=50&filter=projects'], () => data(page([]) as never)],
  ['posts.usedModels', (l) => l.posts.usedModels(), ['GET', '/api/data/models'], () => data(['m'])],
  ['comments.list', (l) => l.comments.list('p1', { latest: 2 }), ['GET', '/api/data/posts/p1/comments?latest=2'], () => data([])],
  ['comments.add', (l) => l.comments.add('me', 'p1', 'Nice'), ['POST', '/api/data/posts/p1/comments', { body: 'Nice' }], () => data({ ...COMMENT }, 201)],
  ['comments.edit', (l) => l.comments.edit('me', 'c1', 'Better'), ['PATCH', '/api/data/comments/c1', { body: 'Better' }], () => data({ ...COMMENT })],
  ['comments.remove', (l) => l.comments.remove('me', 'c1'), ['DELETE', '/api/data/comments/c1'], empty],
  ['likes.hasLiked', (l) => l.likes.hasLiked('me', 'p1'), ['GET', '/api/data/posts/p1/like'], () => data({ liked: true })],
  ['likes.likers', (l) => l.likes.likers('p1'), ['GET', '/api/data/posts/p1/likers'], () => data({ items: [], counts: {} })],
  ['friends.state', (l) => l.friends.state('me', 'u2'), ['GET', '/api/data/friends/state/u2'], () => data({ state: 'none' })],
  ['friends.send', (l) => l.friends.send('me', 'u2'), ['POST', '/api/data/friends/requests', { toId: 'u2' }], () => data({ ...REQUEST })],
  ['friends.cancel', (l) => l.friends.cancel('me', 'u2'), ['DELETE', '/api/data/friends/requests/to/u2'], empty],
  ['friends.accept', (l) => l.friends.accept('me', 'r1'), ['POST', '/api/data/friends/requests/r1/accept'], empty],
  ['friends.decline', (l) => l.friends.decline('me', 'r1'), ['POST', '/api/data/friends/requests/r1/decline'], empty],
  ['friends.unfriend', (l) => l.friends.unfriend('me', 'u2'), ['DELETE', '/api/data/friends/u2'], empty],
  ['friends.friendsOf', (l) => l.friends.friendsOf('u2'), ['GET', '/api/data/users/u2/friends'], () => data([])],
  ['friends.friendIds', (l) => l.friends.friendIds('u2'), ['GET', '/api/data/users/u2/friend-ids'], () => data([])],
  ['friends.incoming', (l) => l.friends.incoming('me'), ['GET', '/api/data/friends/incoming'], () => data([])],
  ['friends.suggestions', (l) => l.friends.suggestions('me', 3), ['GET', '/api/data/friends/suggestions?limit=3'], () => data([])],
  ['notifications.list', (l) => l.notifications.list('me', 20), ['GET', '/api/data/notifications?limit=20'], () => data([])],
  ['notifications.unreadCount', (l) => l.notifications.unreadCount('me'), ['GET', '/api/data/notifications/unread-count'], () => data({ count: 0 })],
  ['notifications.markRead', (l) => l.notifications.markRead('me', 'n1'), ['POST', '/api/data/notifications/n1/read'], empty],
  ['notifications.markAllRead', (l) => l.notifications.markAllRead('me'), ['POST', '/api/data/notifications/read-all'], empty],
  ['prefs.getAlerts', (l) => l.prefs.getAlerts('me'), ['GET', '/api/data/prefs/alerts'], () => data({ ...PREFS })],
  ['prefs.setAlerts', (l) => l.prefs.setAlerts('me', { like: false }), ['PATCH', '/api/data/prefs/alerts', { like: false }], () => data({ ...PREFS })],
  ['admin.accounts', (l) => l.admin.accounts(), ['GET', '/api/data/admin/accounts'], () => data([])],
  ['admin.setPassword', (l) => l.admin.setPassword('u2', 'password1'), ['POST', '/api/data/admin/accounts/u2/password', { newPassword: 'password1' }], empty],
  ['admin.setBlocked (block)', (l) => l.admin.setBlocked('u2', true), ['POST', '/api/data/admin/accounts/u2/block'], empty],
  ['admin.setBlocked (unblock)', (l) => l.admin.setBlocked('u2', false), ['POST', '/api/data/admin/accounts/u2/unblock'], empty],
  ['session.socialProviders', (l) => l.session.socialProviders(), ['GET', '/api/auth/providers'], () => HttpResponse.json({ providers: ['github'] })],
  [
    'session.startSocial (sign in)',
    (l) => l.session.startSocial('github', { next: '/people?x=1' }),
    ['POST', '/api/auth/sign-in/social', { provider: 'github', callbackURL: '/people?x=1', errorCallbackURL: '/welcome?next=%2Fpeople%3Fx%3D1' }],
    started,
  ],
  [
    'session.startSocial (sign up)',
    (l) => l.session.startSocial('google', { next: '/', inviteCode: 'Cohort-7' }),
    [
      'POST',
      '/api/auth/sign-in/social',
      { provider: 'google', callbackURL: '/', errorCallbackURL: '/welcome/create?next=%2F', requestSignUp: true, additionalData: { inviteCode: 'Cohort-7' } },
    ],
    started,
  ],
  [
    'session.connectedProviders',
    (l) => l.session.connectedProviders(),
    ['GET', '/api/auth/list-accounts'],
    () => HttpResponse.json([{ providerId: 'credential' }]),
  ],
  [
    'session.startConnect',
    (l) => l.session.startConnect('google'),
    ['POST', '/api/auth/link-social', { provider: 'google', callbackURL: '/settings', errorCallbackURL: '/settings' }],
    started,
  ],
  [
    'session.signUp',
    (l) => l.session.signUp({ name: 'Maya', email: 'm@x.test', password: 'password1', inviteCode: 'code' }),
    ['POST', '/api/auth/sign-up/email', { name: 'Maya', email: 'm@x.test', password: 'password1', inviteCode: 'code' }],
    () => HttpResponse.json({ user: { id: 'me' } }),
  ],
  [
    'session.signIn',
    (l) => l.session.signIn('m@x.test', 'password1'),
    ['POST', '/api/auth/sign-in/email', { email: 'm@x.test', password: 'password1' }],
    () => HttpResponse.json({ user: { id: 'me' } }),
  ],
  ['session.signOut', (l) => l.session.signOut(), ['POST', '/api/auth/sign-out', {}], () => HttpResponse.json({ success: true })],
  [
    'session.changePassword',
    (l) => l.session.changePassword('old-pass1', 'new-pass1'),
    ['POST', '/api/auth/change-password', { currentPassword: 'old-pass1', newPassword: 'new-pass1', revokeOtherSessions: true }],
    () => HttpResponse.json({ user: { id: 'me' } }),
  ],
  [
    'session.completeOnboarding',
    (l) => l.session.completeOnboarding({ handle: 'maya' }),
    ['POST', '/api/data/me/onboarding', { handle: 'maya' }],
    () => data(INFO as never),
  ],
]

describe('each method sends the expected request', () => {
  it.each(ROWS)('%s', async (_name, run, [method, path, body], reply) => {
    server.use(http.all('*', ({ request: r }) => (r.url.endsWith(path) && r.method === method ? reply() : undefined)))
    await run(layer)
    const hit = sent().find((s) => s.method === method && s.path === path)
    expect(hit, JSON.stringify(sent())).toBeDefined()
    await vi.waitFor(() => expect(hit!.body).toEqual(body)) // the recorder reads bodies asynchronously
    expect(sent()).toHaveLength(1)
  })

  it.each([
    [false, 'PUT'],
    [true, 'DELETE'],
  ])('likes.toggle when liked is %s sends %s', async (liked, method) => {
    server.use(
      http.get('*/api/data/posts/p1/like', () => data({ liked })),
      http.all('*/api/data/posts/p1/like', () => data({ liked: !liked, likeCount: 1 })),
    )
    expect(await layer.likes.toggle('me', 'p1')).toEqual({ liked: !liked, likeCount: 1 })
    expect(sent().map((s) => s.method)).toEqual(['GET', method])
  })
})

describe('social sign-in', () => {
  afterEach(() => vi.unstubAllGlobals())

  // The server takes nothing else on these three (SPEC §6.2).
  it('sends sign-up, sign-in and a provider start as application/json', async () => {
    const types: (string | null)[] = []
    server.use(
      http.post('*/api/auth/*', ({ request: r }) => {
        types.push(r.headers.get('content-type'))
        return failure(400, 'invalid_input')
      }),
    )
    await expect(layer.session.signUp({ name: 'Maya', email: 'm@x.test', password: 'password1', inviteCode: 'code' })).rejects.toThrow()
    await expect(layer.session.signIn('m@x.test', 'password1')).rejects.toThrow()
    await expect(layer.session.startSocial('github', { next: '/' })).rejects.toThrow()
    expect(types).toEqual(['application/json', 'application/json', 'application/json'])
  })

  it('gives the configured providers and the connected ones as plain lists', async () => {
    server.use(
      http.get('*/api/auth/providers', () => HttpResponse.json({ providers: ['github', 'google'] })),
      http.get('*/api/auth/list-accounts', () => HttpResponse.json([{ providerId: 'credential' }, { providerId: 'github' }])),
    )
    expect(await layer.session.socialProviders()).toEqual(['github', 'google'])
    expect(await layer.session.connectedProviders()).toEqual(['credential', 'github'])
  })

  it.each<[string, (l: DataLayer) => Promise<string>]>([
    ['startSocial', (l) => l.session.startSocial('github', { next: '/' })],
    ['startConnect', (l) => l.session.startConnect('github')],
  ])('%s gives the URL to visit and does not go there', async (_name, run) => {
    server.use(http.post('*/api/auth/sign-in/social', started), http.post('*/api/auth/link-social', started))
    // jsdom does not navigate, so only a stand-in can tell that nothing tried to.
    const { origin, href } = window.location
    const location = { origin, href, assign: vi.fn(), replace: vi.fn() }
    vi.stubGlobal('location', location)
    expect(await run(layer)).toBe(STARTED.url)
    expect(location.href).toBe(href)
    expect(location.assign).not.toHaveBeenCalled()
    expect(location.replace).not.toHaveBeenCalled()
  })

  // The URL goes straight to `location.assign`.
  it.each(['http://provider.test/a', 'javascript:alert(1)', 'data:text/html,x', '//provider.test/a', '/welcome', ''])(
    'refuses to hand over %j as the URL to visit',
    async (url) => {
      const reply = () => HttpResponse.json({ url, redirect: true })
      server.use(http.post('*/api/auth/sign-in/social', reply), http.post('*/api/auth/link-social', reply))
      await expect(layer.session.startSocial('github', { next: '/' })).rejects.toMatchObject({ code: 'server' })
      await expect(layer.session.startConnect('github')).rejects.toMatchObject({ code: 'server' })
    },
  )

  it('an invite code that is undefined is a plain sign-in, not a sign-up', async () => {
    server.use(http.post('*/api/auth/sign-in/social', started))
    await layer.session.startSocial('github', { next: '/', inviteCode: undefined as string | undefined })
    await vi.waitFor(() =>
      expect(sent()[0]?.body).toStrictEqual({ provider: 'github', callbackURL: '/', errorCallbackURL: '/welcome?next=%2F' }),
    )
  })

  it.each([
    ['accepted', started],
    ['refused', () => failure(403, 'forbidden', 'bad_invite')],
  ])('an %s sign-up start keeps the invite code nowhere', async (_name, reply) => {
    server.use(http.post('*/api/auth/sign-in/social', reply))
    await layer.session.startSocial('github', { next: '/', inviteCode: 'Secret-Cohort-7' }).catch(() => {})
    await vi.waitFor(() => expect(JSON.stringify(sent()[0]?.body)).toContain('Secret-Cohort-7'))
    const kept = JSON.stringify([
      Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i), localStorage.getItem(localStorage.key(i)!)]),
      queryClient.getQueryCache().getAll().map((query) => [query.queryKey, query.state]),
      queryClient.getMutationCache().getAll().map((mutation) => [mutation.options.mutationKey, mutation.state]),
    ])
    expect(kept).not.toContain('Secret-Cohort-7')
  })

  it.each([
    [403, 'forbidden', 'bad_invite'],
    [429, 'rate_limited', undefined],
  ])('a start answered %i rejects %s', async (status, code, reason) => {
    server.use(http.post('*/api/auth/sign-in/social', () => failure(status, code, reason)))
    const listener = vi.fn()
    layer.session.subscribe(listener)
    await expect(layer.session.startSocial('github', { next: '/', inviteCode: 'no' })).rejects.toMatchObject(
      reason ? { code, reason } : { code },
    )
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('account changes by an admin', () => {
  const CHANGES: [string, (l: DataLayer) => Promise<unknown>][] = [
    ['setBlocked', (l) => l.admin.setBlocked('u2', true)],
    ['setPassword', (l) => l.admin.setPassword('u2', 'password1')],
  ]

  it.each(CHANGES)('%s makes the account list stale', async (_name, run) => {
    server.use(http.post('*/api/data/admin/accounts/u2/*', empty))
    queryClient.setQueryData(keys.accounts, [])
    await run(layer)
    expect(queryClient.getQueryState(keys.accounts)?.isInvalidated).toBe(true)
  })

  // The row says so as soon as the change resolves, not one read later, so the button cannot send it again.
  it.each([true, false])('setBlocked(%s) writes the cached row before the list is read again', async (blocked) => {
    server.use(http.post('*/api/data/admin/accounts/u2/*', empty))
    queryClient.setQueryData(keys.accounts, [
      { userId: 'u2', blocked: !blocked },
      { userId: 'u3', blocked: !blocked },
    ])
    await layer.admin.setBlocked('u2', blocked)
    expect(queryClient.getQueryData(keys.accounts)).toEqual([
      { userId: 'u2', blocked },
      { userId: 'u3', blocked: !blocked },
    ])
  })

  it('a failed setBlocked leaves the cached row as it was', async () => {
    server.use(http.post('*/api/data/admin/accounts/u2/*', () => failure(500, 'server_error')))
    queryClient.setQueryData(keys.accounts, [{ userId: 'u2', blocked: false }])
    await expect(layer.admin.setBlocked('u2', true)).rejects.toMatchObject({ code: 'server' })
    expect(queryClient.getQueryData(keys.accounts)).toEqual([{ userId: 'u2', blocked: false }])
  })

  // A reset is several steps on the server, and a 404 means the row on screen is gone.
  it.each(CHANGES)('a failed %s makes it stale too', async (_name, run) => {
    server.use(http.post('*/api/data/admin/accounts/u2/*', () => failure(404, 'not_found')))
    queryClient.setQueryData(keys.accounts, [])
    await expect(run(layer)).rejects.toMatchObject({ code: 'not_found' })
    expect(queryClient.getQueryState(keys.accounts)?.isInvalidated).toBe(true)
  })
})

describe('a chat mention in the alert list (RC.8)', () => {
  it('keeps the conversation, the message and the group name the server sent', async () => {
    const row = {
      id: 'n1',
      recipientId: 'me',
      type: 'mention',
      actorIds: ['u2'],
      conversationId: 'k1',
      messageId: 'm7',
      conversationName: 'Project X',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    server.use(http.get('*/api/data/notifications', () => data([row] as never)))
    expect(await layer.notifications.list('me', 20)).toEqual([row])
  })
})

describe('the code market on the wire (MK.3)', () => {
  const feed = () => layer.posts.feed('me', { tab: 'everyone', filter: 'all', limit: 10 })
  const listingOf = (category: string) => ({ title: 'Debounce', category, tags: ['react'], listed: false })

  it('reads a code post with its language and source, and a prompt post with an unlisted listing', async () => {
    const code = post('p1', { type: 'code', code: '\tconst a = 1\r\n', language: 'TypeScript', sourceUrl: 'https://gist.github.com/m/1' } as Partial<Post>)
    const prompt = post('p2', { type: 'prompt', prompt: 'p', listing: listingOf('prompts') } as Partial<Post>)
    server.use(http.get('*/api/data/feed', () => data(page([code, prompt]) as never)))
    const items = (await feed()).items
    expect(items[0]).toMatchObject({ type: 'code', code: '\tconst a = 1\r\n', language: 'TypeScript', sourceUrl: 'https://gist.github.com/m/1' })
    expect(items[1]).toMatchObject({ listing: { title: 'Debounce', category: 'prompts', listed: false } })
  })

  it('refuses a listing with a category that is not one of the eight', async () => {
    const bad = post('p2', { type: 'prompt', prompt: 'p', listing: listingOf('gadgets') } as Partial<Post>)
    server.use(http.get('*/api/data/feed', () => data(page([bad]) as never)))
    await expect(feed()).rejects.toMatchObject({ code: 'server' })
  })

  it('keeps the stars of a rating alert', async () => {
    const row = {
      id: 'n2',
      recipientId: 'me',
      type: 'listing_reviewed',
      actorIds: ['u2'],
      postId: 'p1',
      stars: 4,
      quote: 'Works well',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    server.use(http.get('*/api/data/notifications', () => data([row] as never)))
    expect(await layer.notifications.list('me', 20)).toEqual([row])
  })
})

describe('Live this week', () => {
  it('a refresh that changes the live URL makes it stale: its live URL is what puts a post there', async () => {
    const repo = { owner: 'a', name: 'b', url: 'https://github.com/a/b' }
    server.use(http.put('*/api/data/posts/p1/repo', () => data(post('p1', { type: 'link', url: repo.url, repo: { ...repo, liveUrl: 'https://b.example/' } } as never) as never)))
    queryClient.setQueryData(keys.post('p1'), post('p1', { type: 'link', url: repo.url, repo } as never))
    queryClient.setQueryData(keys.live, [])
    await layer.posts.refreshRepoRef('p1', repo)
    expect(queryClient.getQueryState(keys.live)?.isInvalidated).toBe(true)
  })
})

describe('the repo refresh (M6.5 fix round, I4)', () => {
  const repo = { owner: 'a', name: 'b', url: 'https://github.com/a/b' }
  const stored = (id: string, stars: number) => post(id, { type: 'link', url: repo.url, repo: { ...repo, snapshot: { stars, pushedAt: '2026-01-01T00:00:00Z', defaultBranch: 'main', fetchedAt: '2026-01-01T00:00:00Z' } } } as never)

  it('puts the answer into the cached post, feeds and projects, and reads no feed again', async () => {
    server.use(http.put('*/api/data/posts/p1/repo', () => data(stored('p1', 99) as never)))
    queryClient.setQueryData(keys.feed('everyone', 'all'), { pages: [page([stored('p1', 1), post('p2')])], pageParams: [undefined] })
    queryClient.setQueryData(keys.userProjects('u2'), [stored('p1', 1)])
    queryClient.setQueryData(keys.post('p1'), stored('p1', 1))
    await layer.posts.refreshRepoRef('p1', repo)
    const starsOf = (p: unknown) => (p as { repo: { snapshot: { stars: number } } }).repo.snapshot.stars
    const feed = queryClient.getQueryData<{ pages: { items: unknown[] }[] }>(keys.feed('everyone', 'all'))!
    expect(starsOf(feed.pages[0]!.items[0])).toBe(99)
    expect(starsOf(queryClient.getQueryData<unknown[]>(keys.userProjects('u2'))![0])).toBe(99)
    expect(starsOf(queryClient.getQueryData(keys.post('p1')))).toBe(99)
    expect(queryClient.getQueryState(keys.feed('everyone', 'all'))?.isInvalidated).toBe(false)
    expect(seen.filter((r) => r.method === 'GET')).toEqual([])
  })

  // The PUT may be on its way while the viewer likes, comments or edits: its older counts and text must not win.
  it('patches only the repo: a like made while the refresh is in flight keeps its count', async () => {
    let answer!: () => void
    const sent = new Promise<void>((resolve) => (answer = resolve))
    server.use(
      http.put('*/api/data/posts/p1/repo', async () => {
        await sent
        return data({ ...stored('p1', 99), likeCount: 0, commentCount: 0, caption: 'old' } as never)
      }),
    )
    const mine = { ...stored('p1', 1), likeCount: 0, commentCount: 0, caption: 'old' } as never
    queryClient.setQueryData(keys.feed('everyone', 'all'), { pages: [page([mine])], pageParams: [undefined] })
    queryClient.setQueryData(keys.userProjects('u2'), [mine])
    queryClient.setQueryData(keys.post('p1'), mine)
    const refresh = layer.posts.refreshRepoRef('p1', repo)
    // An optimistic like, a comment and a caption edit land while the PUT is on its way.
    patchPost(queryClient, 'p1', (p) => ({ ...p, likeCount: 1, commentCount: 1, caption: 'new' }))
    queryClient.setQueriesData<Post[]>({ queryKey: keys.userProjectsAll }, (items) => items?.map((p) => ({ ...p, likeCount: 1, commentCount: 1, caption: 'new' })))
    answer()
    await refresh
    const feed = queryClient.getQueryData<{ pages: { items: Post[] }[] }>(keys.feed('everyone', 'all'))!
    for (const copy of [feed.pages[0]!.items[0], queryClient.getQueryData<Post[]>(keys.userProjects('u2'))![0], queryClient.getQueryData<Post>(keys.post('p1'))]) {
      expect(copy).toMatchObject({ likeCount: 1, commentCount: 1, caption: 'new', repo: { snapshot: { stars: 99 } } })
    }
  })

  it('sends one request per post in a session, however many cards ask', async () => {
    server.use(http.put('*/api/data/posts/:id/repo', ({ params }) => data(stored(String(params.id), 2) as never)))
    await Promise.all([1, 2, 3].map(() => layer.posts.refreshRepoRef('p1', repo)))
    await layer.posts.refreshRepoRef('p1', repo)
    await Promise.all(['p2', 'p3'].map((id) => layer.posts.refreshRepoRef(id, repo)))
    expect(seen.filter((r) => r.method === 'PUT').map((r) => r.path).sort()).toEqual(['/api/data/posts/p1/repo', '/api/data/posts/p2/repo', '/api/data/posts/p3/repo'])
  })
})

describe('editing and deleting a post', () => {
  const lists = () => ({ pages: [page([post('p1', { caption: 'old' })])], pageParams: [undefined] })
  const seed = () => {
    queryClient.setQueryData(keys.feed('everyone', 'all'), lists())
    queryClient.setQueryData(keys.post('p1'), post('p1', { caption: 'old' }))
  }
  const stale = () => [keys.feed('everyone', 'all'), keys.post('p1')].map((key) => queryClient.getQueryState(key)?.isInvalidated)

  it('shows a saved edit in every cached copy at once', async () => {
    seed()
    server.use(http.patch('*/api/data/posts/p1', () => data(post('p1', { caption: 'new', editedAt: '2026-01-05T00:00:00.000Z' }) as never)))
    await layer.posts.update('me', 'p1', { caption: 'new' })
    expect(queryClient.getQueryData(keys.post('p1'))).toMatchObject({ caption: 'new', editedAt: '2026-01-05T00:00:00.000Z' })
    expect(queryClient.getQueryData<ReturnType<typeof lists>>(keys.feed('everyone', 'all'))?.pages[0]?.items[0]).toMatchObject({ caption: 'new' })
  })

  it('asks for the image usage again after a post is deleted and after an edit of its images, not after a caption edit', async () => {
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    const usage = () => spy.mock.calls.filter(([filter]) => JSON.stringify(filter?.queryKey) === JSON.stringify(keys.mediaUsage)).length
    server.use(http.patch('*/api/data/posts/p1', () => data(post('p1') as never)), http.delete('*/api/data/posts/p1', empty))
    await layer.posts.update('me', 'p1', { caption: 'new' })
    expect(usage()).toBe(0)
    await layer.posts.update('me', 'p1', { images: [{ mediaId: 'm2' }] })
    expect(usage()).toBe(1)
    await layer.posts.remove('me', 'p1')
    expect(usage()).toBe(2)
    // The cohort total (the admin's line) changes with each of them.
    const cohort = spy.mock.calls.filter(([filter]) => JSON.stringify(filter?.queryKey) === JSON.stringify(keys.mediaCohort)).length
    expect(cohort).toBe(2)
  })

  it('takes a deleted post out of the cached feed and profile pages at once', async () => {
    const two = () => ({ pages: [page([post('p1'), post('p2')])], pageParams: [undefined] })
    const cached = [keys.feed('everyone', 'all'), keys.userPosts('me')]
    for (const key of cached) queryClient.setQueryData(key, two())
    server.use(http.delete('*/api/data/posts/p1', empty))
    await layer.posts.remove('me', 'p1')
    for (const key of cached) {
      expect(queryClient.getQueryData<ReturnType<typeof two>>(key)?.pages[0]?.items.map((p) => p.id)).toEqual(['p2'])
    }
  })

  it.each<[string, number, string, (l: DataLayer) => Promise<unknown>]>([
    ['update', 403, 'forbidden', (l) => l.posts.update('me', 'p1', { caption: 'new' })],
    ['update', 404, 'not_found', (l) => l.posts.update('me', 'p1', { caption: 'new' })],
    ['remove', 403, 'forbidden', (l) => l.posts.remove('me', 'p1')],
    ['remove', 404, 'not_found', (l) => l.posts.remove('me', 'p1')],
  ])('%s answered %i makes the cached copies stale, so the server version is read again', async (_name, status, code, run) => {
    seed()
    server.use(http.all('*/api/data/posts/p1', () => failure(status, code)))
    await expect(run(layer)).rejects.toMatchObject({ code })
    expect(stale()).toEqual([true, true])
  })

  it('keeps the caches as they are when the server fails', async () => {
    seed()
    server.use(http.patch('*/api/data/posts/p1', () => failure(500, 'server')))
    await expect(layer.posts.update('me', 'p1', { caption: 'new' })).rejects.toMatchObject({ code: 'server' })
    expect(stale()).toEqual([false, false])
  })
})

describe('changing the avatar', () => {
  it('asks for the image usage again when the photo is replaced or removed, not after another profile edit', async () => {
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    const asked = (key: readonly string[]) => spy.mock.calls.filter(([filter]) => JSON.stringify(filter?.queryKey) === JSON.stringify(key)).length
    server.use(http.patch('*/api/data/users/me', () => data({ ...ME } as never)))
    await layer.users.update('me', { bio: 'x' })
    expect(asked(keys.mediaUsage)).toBe(0)
    await layer.users.update('me', { avatarMediaId: 'm9' })
    expect(asked(keys.mediaUsage)).toBe(1)
    expect(asked(keys.mediaCohort)).toBe(1)
    await layer.users.update('me', { avatarMediaId: null })
    expect(asked(keys.mediaUsage)).toBe(2)
  })
})

describe('a friend action', () => {
  it('resolves only once the new friend state is in the cache, so a button never shows the old one again', async () => {
    let state = 'none'
    server.use(
      http.get('*/api/data/friends/state/u2', async () => {
        await delay(20)
        return data({ state })
      }),
      http.post('*/api/data/friends/requests', () => {
        state = 'outgoing'
        return data({ ...REQUEST })
      }),
    )
    await layer.session.current()
    const observer = new QueryObserver(queryClient, { queryKey: keys.friendState('u2'), queryFn: () => layer.friends.state('me', 'u2') })
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.friendState('u2'))).toEqual({ state: 'none' }))
    await layer.friends.send('me', 'u2')
    expect(queryClient.getQueryData(keys.friendState('u2'))).toEqual({ state: 'outgoing' })
    stop()
  })

  it('reads the state again after a refusal', async () => {
    let state = 'incoming'
    server.use(
      http.get('*/api/data/friends/state/u2', () => data({ state })),
      http.post('*/api/data/friends/requests/r1/accept', () => {
        state = 'none'
        return failure(404, 'not_found')
      }),
    )
    await layer.session.current()
    const observer = new QueryObserver(queryClient, { queryKey: keys.friendState('u2'), queryFn: () => layer.friends.state('me', 'u2') })
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.friendState('u2'))).toEqual({ state: 'incoming' }))
    await expect(layer.friends.accept('me', 'r1')).rejects.toMatchObject({ code: 'not_found' })
    expect(queryClient.getQueryData(keys.friendState('u2'))).toEqual({ state: 'none' })
    stop()
  })
})

describe('a refused request to a blocked account', () => {
  it('reads the people again, so the account is marked blocked and leaves the lists (SPEC §6.12)', async () => {
    let blocked = false
    server.use(
      http.get('*/api/data/users', () => data([{ id: 'u2', handle: 'omar', displayName: 'Omar', role: 'member', locale: 'en', createdAt: '2026-01-01T00:00:00.000Z', ...(blocked ? { blocked: true } : {}) }] as never)),
      http.post('*/api/data/friends/requests', () => {
        blocked = true
        return failure(403, 'forbidden', 'blocked')
      }),
    )
    await layer.session.current()
    const observer = new QueryObserver(queryClient, { queryKey: keys.users, queryFn: () => layer.users.list() })
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(queryClient.getQueryData<{ blocked?: true }[]>(keys.users)?.[0]).not.toHaveProperty('blocked'))
    await expect(layer.friends.send('me', 'u2')).rejects.toMatchObject({ code: 'forbidden', reason: 'blocked' })
    await vi.waitFor(() => expect(queryClient.getQueryData<{ blocked?: true }[]>(keys.users)?.[0]?.blocked).toBe(true))
    stop()
  })
})

describe('acting as someone else', () => {
  it.each<[string, (l: DataLayer) => Promise<unknown>]>([
    ['posts.create', (l) => l.posts.create('u2', { type: 'text', caption: 'x' })],
    ['posts.feed', (l) => l.posts.feed('u2', { tab: 'everyone', filter: 'all', limit: 10 })],
    ['comments.add', (l) => l.comments.add('u2', 'p1', 'x')],
    ['likes.toggle', (l) => l.likes.toggle('u2', 'p1')],
    ['friends.send', (l) => l.friends.send('u2', 'u3')],
    ['notifications.markAllRead', (l) => l.notifications.markAllRead('u2')],
    ['users.update', (l) => l.users.update('u2', { bio: 'x' })],
    ['prefs.setAlerts', (l) => l.prefs.setAlerts('u2', { like: false })],
  ])('%s rejects forbidden without a request', async (_name, run) => {
    await expect(run(layer)).rejects.toMatchObject({ code: 'forbidden' })
    expect(sent()).toEqual([])
  })
})

describe('session', () => {
  it('current() asks get-session first, then /me, and caches', async () => {
    expect(await layer.session.current()).toEqual(INFO)
    expect(await layer.session.current()).toEqual(INFO)
    expect(seen.map((s) => s.path)).toEqual(['/api/auth/get-session', '/api/data/me'])
  })

  it('stale() makes the next current() read the server, even when the cache is fresh', async () => {
    await layer.session.current()
    ;(layer.session as HttpSession).stale()
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(null)))
    expect(await layer.session.current()).toBeNull()
  })

  it('is null when signed out, without asking /me', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(null)))
    expect(await layer.session.current()).toBeNull()
    expect(seen.map((s) => s.path)).toEqual(['/api/auth/get-session'])
    await expect(layer.posts.create('me', { type: 'text', caption: 'x' })).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(seen).toHaveLength(1)
  })

  it('signOut clears every cached query and tells subscribers', async () => {
    server.use(http.post('*/api/auth/sign-out', () => HttpResponse.json({ success: true })))
    await layer.session.current()
    queryClient.setQueryData(keys.hasLiked('p1'), 'like')
    const listener = vi.fn()
    layer.session.subscribe(listener)
    await layer.session.signOut()
    expect(queryClient.getQueryData(keys.hasLiked('p1'))).toBeUndefined()
    expect(await layer.session.current()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('keeps bad_invite on a refused sign-up', async () => {
    server.use(http.post('*/api/auth/sign-up/email', () => failure(403, 'forbidden', 'bad_invite')))
    await expect(
      layer.session.signUp({ name: 'a', email: 'a@x.test', password: 'password1', inviteCode: 'no' }),
    ).rejects.toMatchObject({ code: 'forbidden', reason: 'bad_invite' })
  })

  it('a wrong password is not a session expiry', async () => {
    server.use(http.post('*/api/auth/sign-in/email', () => failure(401, 'unauthenticated', 'bad_credentials')))
    const listener = vi.fn()
    layer.session.subscribe(listener)
    await expect(layer.session.signIn('a@x.test', 'wrong-pass')).rejects.toMatchObject({
      code: 'unauthenticated',
      reason: 'bad_credentials',
    })
    expect(listener).not.toHaveBeenCalled()
  })
})

/** A response held back until `release()`. */
function held(reply: () => Response) {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  return {
    release: () => release(),
    resolver: async () => {
      await gate
      return reply()
    },
  }
}

const OTHER_INFO = { user: OTHER, email: 'omar@example.test', onboarded: true }
const signedInAs = (info: unknown) => [
  http.get('*/api/auth/get-session', () => HttpResponse.json({ user: { id: 'u2' } })),
  http.get('*/api/data/me', () => data(info as never)),
]
const expire = () => (layer.session as HttpSession).expire()

describe('the person changes', () => {
  afterEach(() => vi.useRealTimers())

  it.each([
    ['A to B', () => signedInAs(OTHER_INFO), OTHER_INFO],
    ['A to null', () => [http.get('*/api/auth/get-session', () => HttpResponse.json(null))], null],
  ])('a re-read that finds %s empties the cache and tells subscribers', async (_name, handlers, expected) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await layer.session.current()
    queryClient.setQueryData(keys.hasLiked('p1'), 'like')
    const listener = vi.fn()
    layer.session.subscribe(listener)
    server.use(...handlers())
    vi.setSystemTime(Date.now() + 31_000)
    expect(await layer.session.current()).toEqual(expected)
    expect(queryClient.getQueryData(keys.hasLiked('p1'))).toBeUndefined()
    expect(queryClient.getQueryData(keys.session)).toEqual(expected)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('a re-read that finds the same person keeps the cache', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await layer.session.current()
    queryClient.setQueryData(keys.hasLiked('p1'), 'like')
    const listener = vi.fn()
    layer.session.subscribe(listener)
    vi.setSystemTime(Date.now() + 31_000)
    await layer.session.current()
    expect(queryClient.getQueryData(keys.hasLiked('p1'))).toBe('like')
    expect(listener).not.toHaveBeenCalled()
  })

  it('a like chain stops when the person changes: no follow-up request, no cache write, and the next tap starts afresh', async () => {
    const likeCalls = () => sent().filter((s) => s.path.endsWith('/like')).map((s) => s.method)
    const put = held(() => data({ liked: true, likeCount: 1 }))
    server.use(
      http.get('*/api/data/posts/p1/like', () => data({ liked: false })),
      http.put('*/api/data/posts/p1/like', put.resolver),
      http.delete('*/api/data/posts/p1/like', () => data({ liked: false, likeCount: 0 })),
    )
    const first = layer.likes.toggle('me', 'p1')
    await vi.waitFor(() => expect(likeCalls()).toEqual(['GET', 'PUT']))
    await layer.likes.toggle('me', 'p1') // the person taps again: they want it unliked
    server.use(http.post('*/api/auth/sign-in/email', () => HttpResponse.json({ user: { id: 'u2' } })), ...signedInAs(OTHER_INFO))
    await layer.session.signIn('o@x.test', 'password1')
    put.release()
    await first
    await new Promise((resolve) => setTimeout(resolve, 50))
    // No DELETE for the next session's cookie, and the old answer wrote nothing.
    expect(likeCalls()).toEqual(['GET', 'PUT'])
    expect(queryClient.getQueryData(keys.hasLiked('p1'))).toBeUndefined()
    // A tap now is not joined to the old chain: it reads and sends for itself.
    await layer.likes.toggle('u2', 'p1')
    expect(likeCalls()).toEqual(['GET', 'PUT', 'GET', 'PUT'])
  })

  it('signIn empties the cache before /me answers', async () => {
    const me = held(() => failure(503, 'server_error'))
    server.use(
      http.post('*/api/auth/sign-in/email', () => HttpResponse.json({ user: { id: 'u2' } })),
      http.get('*/api/data/me', me.resolver),
    )
    queryClient.setQueryData(keys.hasLiked('p1'), 'like')
    const signIn = layer.session.signIn('o@x.test', 'password1').catch((error: unknown) => error)
    await vi.waitFor(() => expect(seen.map((s) => s.path)).toContain('/api/data/me'))
    expect(queryClient.getQueryData(keys.hasLiked('p1'))).toBeUndefined()
    me.release()
    expect(await signIn).toMatchObject({ code: 'server' })
  })

  it('a profile update answering after someone else signed in does not touch the session', async () => {
    const patch = held(() => data({ ...ME, displayName: 'Late' }))
    server.use(
      http.patch('*/api/data/users/me', patch.resolver),
      http.post('*/api/auth/sign-in/email', () => HttpResponse.json({ user: { id: 'u2' } })),
    )
    const update = layer.users.update('me', { bio: 'x' })
    await vi.waitFor(() => expect(sent().map((s) => s.method)).toEqual(['PATCH']))
    server.use(...signedInAs(OTHER_INFO))
    await layer.session.signIn('o@x.test', 'password1')
    patch.release()
    await update
    expect(await layer.session.current()).toEqual(OTHER_INFO)
    expect(queryClient.getQueryData(keys.session)).toEqual(OTHER_INFO)
  })

  it('a feed answering after expire() primes nothing', async () => {
    const feed = held(() =>
      data(
        page([post('p1')], { likedIds: ['p1'], latestComments: { p1: [COMMENT] }, latestLiker: { p1: OTHER }, authors: { me: ME } }) as never,
      ),
    )
    server.use(http.get('*/api/data/feed', feed.resolver))
    const read = layer.posts.feed('me', { tab: 'everyone', filter: 'all', limit: 10 })
    await vi.waitFor(() => expect(sent()).toHaveLength(1))
    expire()
    feed.release()
    await read
    for (const key of [keys.hasLiked('p1'), keys.latestLiker('p1'), keys.comments('p1', 2), keys.user('me')]) {
      expect(queryClient.getQueryData(key)).toBeUndefined()
    }
  })

  it('a feed read from before a profile edit does not bring the old profile back', async () => {
    const feed = held(() => data(page([post('p1')], { authors: { me: ME } }) as never))
    server.use(
      http.get('*/api/data/feed', feed.resolver),
      http.patch('*/api/data/users/me', () => data({ ...ME, bio: 'new' } as never)),
    )
    await layer.session.current()
    seen.length = 0
    const read = layer.posts.feed('me', { tab: 'everyone', filter: 'all', limit: 10 })
    await vi.waitFor(() => expect(sent()).toHaveLength(1))
    await layer.users.update('me', { bio: 'new' })
    feed.release()
    await read
    expect(queryClient.getQueryData(keys.user('me'))).toBeUndefined()
  })

  it('onboarding answering after expire() does not sign the person back in', async () => {
    const onboarding = held(() => data(INFO as never))
    server.use(http.post('*/api/data/me/onboarding', onboarding.resolver))
    await layer.session.current()
    seen.length = 0
    const save = layer.session.completeOnboarding({ handle: 'maya' })
    await vi.waitFor(() => expect(sent()).toHaveLength(1))
    expire()
    onboarding.release()
    await save
    expect(queryClient.getQueryData(keys.session)).toBeNull()
  })

  it("onboarding that turns out to be another person's drops what was cached", async () => {
    server.use(http.post('*/api/data/me/onboarding', () => data({ ...INFO, user: OTHER } as never)))
    await layer.session.current()
    queryClient.setQueryData(keys.alertPrefs, PREFS)
    await layer.session.completeOnboarding({ handle: 'omar' })
    expect(queryClient.getQueryData(keys.alertPrefs)).toBeUndefined()
    expect(queryClient.getQueryData(keys.session)).toMatchObject({ user: { id: 'u2' } })
  })

  it('alert prefs: the cache shows the change at once, and the server answer replaces it', async () => {
    queryClient.setQueryData(keys.alertPrefs, PREFS)
    const patch = held(() => data({ ...PREFS, like: false }))
    server.use(http.patch('*/api/data/prefs/alerts', patch.resolver))
    const save = layer.prefs.setAlerts('me', { like: false })
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.alertPrefs)).toEqual({ ...PREFS, like: false }))
    expect(sent()).toHaveLength(1)
    patch.release()
    await save
    expect(queryClient.getQueryData(keys.alertPrefs)).toEqual({ ...PREFS, like: false })
  })

  it('alert prefs: a failed save puts back only the keys it changed', async () => {
    queryClient.setQueryData(keys.alertPrefs, PREFS)
    const patch = held(() => failure(500, 'server_error'))
    server.use(http.patch('*/api/data/prefs/alerts', patch.resolver))
    const save = layer.prefs.setAlerts('me', { like: false })
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.alertPrefs)).toMatchObject({ like: false }))
    // Another type changed meanwhile: that stays.
    queryClient.setQueryData(keys.alertPrefs, { ...PREFS, like: false, comment: false })
    patch.release()
    await expect(save).rejects.toMatchObject({ code: 'server' })
    expect(queryClient.getQueryData(keys.alertPrefs)).toEqual({ ...PREFS, comment: false })
  })

  it('alert prefs saved after expire() are not cached', async () => {
    const patch = held(() => data({ ...PREFS }))
    server.use(http.patch('*/api/data/prefs/alerts', patch.resolver))
    const save = layer.prefs.setAlerts('me', { like: false })
    await vi.waitFor(() => expect(sent()).toHaveLength(1))
    expire()
    patch.release()
    await save
    expect(queryClient.getQueryData(keys.alertPrefs)).toBeUndefined()
  })
})

describe('transport', () => {
  it('offline: a change rejects `offline` and nothing is sent', async () => {
    await layer.session.current()
    seen.length = 0
    onlineManager.setOnline(false)
    await expect(layer.posts.create('me', { type: 'text', caption: 'x' })).rejects.toMatchObject({ code: 'offline' })
    expect(seen).toEqual([])
  })

  it('a network failure is `offline`', async () => {
    server.use(http.get('*/api/data/models', () => HttpResponse.error()))
    await expect(layer.posts.usedModels()).rejects.toMatchObject({ code: 'offline' })
  })

  it('a change answering 503 is rejected after exactly one request', async () => {
    server.use(http.post('*/api/data/posts', () => failure(503, 'server_error')))
    await expect(layer.posts.create('me', { type: 'text', caption: 'x' })).rejects.toMatchObject({ code: 'server' })
    expect(sent()).toHaveLength(1)
  })

  it('a response that fails its schema is `server`', async () => {
    server.use(http.get('*/api/data/users', () => data([{ id: 1 }])))
    await expect(layer.users.list()).rejects.toMatchObject({ code: 'server' })
  })

  it('a missing user or post is undefined', async () => {
    server.use(
      http.get('*/api/data/users/nope', () => failure(404, 'not_found')),
      http.get('*/api/data/posts/nope', () => failure(404, 'not_found')),
    )
    expect(await layer.users.get('nope')).toBeUndefined()
    expect(await layer.posts.get('nope')).toBeUndefined()
  })

  it('reads image posts with the size and type of each image, on image, prompt and link posts (IM.16)', async () => {
    const images = [{ mediaId: 'm1', alt: 'Dash', width: 800, height: 600, mime: 'image/webp', thumbReady: true }, { mediaId: 'm2', width: 64, height: 64, mime: 'image/gif', thumbReady: false }]
    server.use(
      http.get('*/api/data/posts/i1', () => data({ ...post('i1', { type: 'image' } as Partial<Post>), images, latestLiker: {} } as never)),
      http.get('*/api/data/posts/i2', () => data({ ...post('i2', { type: 'prompt', prompt: 'p' } as Partial<Post>), images: [images[0]], latestLiker: {} } as never)),
      http.get('*/api/data/posts/i3', () => data({ ...post('i3', { type: 'link', url: 'https://a.co' } as Partial<Post>), images, latestLiker: {} } as never)),
    )
    // The GIF without a thumbnail starts a watcher (gif-thumbs.test.ts); its timer must not outlive this test.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      expect(await layer.posts.get('i1')).toMatchObject({ type: 'image', images })
      expect(await layer.posts.get('i2')).toMatchObject({ type: 'prompt', images: [images[0]] })
      expect(await layer.posts.get('i3')).toMatchObject({ type: 'link', images })
    } finally {
      vi.useRealTimers()
    }
  })

  it('adds the query option to the path', async () => {
    server.use(http.get('*/api/data/x', () => data(1)))
    await request('GET', '/api/data/x', { schema: z.number(), query: { a: 1, b: undefined } })
    expect(seen.at(-1)!.path).toBe('/api/data/x?a=1')
  })
})

describe('device and demo', () => {
  it('drafts round-trip save, get, clear', async () => {
    const draft = { type: 'prompt' as const, caption: 'c', fields: { prompt: 'p' }, savedAt: '2026-01-01T00:00:00.000Z' }
    await layer.drafts.save('me', draft)
    expect(localStorage.getItem('pp.draft.me')).not.toBeNull()
    expect(await layer.drafts.get('me')).toEqual(draft)
    await layer.drafts.clear('me')
    expect(await layer.drafts.get('me')).toBeUndefined()
    expect(seen).toEqual([])
  })

  it.each<[string, () => DOMException]>([
    ['QuotaExceededError', () => new DOMException('full', 'QuotaExceededError')],
    ['NS_ERROR_DOM_QUOTA_REACHED', () => new DOMException('full', 'NS_ERROR_DOM_QUOTA_REACHED')],
    ['code 22', () => Object.defineProperty(new DOMException('full', 'Other'), 'code', { value: 22 })],
    ['code 1014', () => Object.defineProperty(new DOMException('full', 'Other'), 'code', { value: 1014 })],
  ])('a full storage (%s) is `quota`', async (_name, thrown) => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw thrown()
    })
    await expect(layer.drafts.save('me', { type: 'text', caption: '', fields: {}, savedAt: '' })).rejects.toMatchObject({
      code: 'quota',
    })
    set.mockRestore()
  })

  it('a draft still saves after the session expired and while offline', async () => {
    const draft = { type: 'text' as const, caption: 'kept', fields: {}, savedAt: '2026-01-01T00:00:00.000Z' }
    await layer.session.current()
    expire()
    onlineManager.setOnline(false)
    seen.length = 0
    await layer.drafts.save('me', draft)
    expect(await layer.drafts.get('me')).toEqual(draft)
    expect(seen).toEqual([])
  })

  it('disabled demo tools reject without a request', async () => {
    expect(layer.demo.enabled).toBe(false)
    await expect(layer.demo.actAs('u2')).rejects.toMatchObject({ code: 'not_found' })
    await expect(layer.demo.simulateActivity('u2')).rejects.toMatchObject({ code: 'not_found' })
    await expect(layer.demo.reset()).rejects.toMatchObject({ code: 'not_found' })
    expect(seen).toEqual([])
  })

  it('enabled demo tools post to the dev routes; Act as then reads the new person and drops the old cache', async () => {
    const demo = createHttpDataLayer({ queryClient, demoEnabled: true })
    expect(demo.demo.enabled).toBe(true)
    let who = INFO
    server.use(
      http.get('*/api/data/me', () => data(who as never)),
      http.post('*/api/data/dev/act-as', () => {
        who = { ...INFO, user: OTHER }
        return empty()
      }),
      http.post('*/api/data/dev/simulate', () => data({ actions: 4 })),
      http.post('*/api/data/dev/reset', () => data({ inserted: 120 })),
    )
    expect((await demo.session.current())?.user.id).toBe('me')
    queryClient.setQueryData(keys.users, [ME])
    const changed = vi.fn()
    demo.session.subscribe(changed)

    await demo.demo.actAs('u2')
    expect((await demo.session.current())?.user.id).toBe('u2')
    expect(queryClient.getQueryData(keys.users)).toBeUndefined()
    expect(changed).toHaveBeenCalled()

    expect(await demo.demo.simulateActivity('u2')).toBe(4)
    await demo.demo.reset()
    expect(sent().map((s) => [s.method, s.path, s.body])).toEqual([
      ['POST', '/api/data/dev/act-as', { userId: 'u2' }],
      ['POST', '/api/data/dev/simulate', { targetUserId: 'u2' }],
      ['POST', '/api/data/dev/reset', {}],
    ])
  })

  it('storageEstimate is null where there is no estimate', async () => {
    expect(await layer.device.storageEstimate()).toBeNull()
  })
})

describe('the device’s session hint (§6.13)', () => {
  const hint = () => localStorage.getItem('pp.signedIn')

  it('holds the onboarded member’s id once the session is read', async () => {
    await layer.session.current()
    expect(hint()).toBe(ME.id)
  })

  it('is cleared by sign-out', async () => {
    server.use(http.post('*/api/auth/sign-out', () => HttpResponse.json({ success: true })))
    await layer.session.current()
    await layer.session.signOut()
    expect(hint()).toBeNull()
  })

  it('is cleared when the session expires (a 401)', async () => {
    await layer.session.current()
    ;(layer.session as HttpSession).expire()
    expect(hint()).toBeNull()
  })

  it('is cleared when the server says nobody is signed in', async () => {
    localStorage.setItem('pp.signedIn', ME.id)
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(null)))
    expect(await layer.session.current()).toBeNull()
    expect(hint()).toBeNull()
  })

  it('is not kept for an account that is not onboarded', async () => {
    localStorage.setItem('pp.signedIn', ME.id)
    server.use(http.get('*/api/data/me', () => data({ ...INFO, onboarded: false })))
    await layer.session.current()
    expect(hint()).toBeNull()
  })
})

describe('the first load on a device that last saw someone signed in (SPEC §10.2)', () => {
  const HINT = 'pp.signedIn'

  it('asks /me at the same time as get-session, so the two answers cost one round trip', async () => {
    localStorage.setItem(HINT, 'me')
    const authReply = held(() => HttpResponse.json({ user: { id: 'me' }, session: {} }))
    server.use(http.get('*/api/auth/get-session', authReply.resolver))
    const read = layer.session.current()
    await vi.waitFor(() => expect(seen.map((s) => s.path).sort()).toEqual(['/api/auth/get-session', '/api/data/me']))
    authReply.release()
    expect(await read).toEqual(INFO)
  })

  it('without the hint /me still waits for get-session', async () => {
    const authReply = held(() => HttpResponse.json({ user: { id: 'me' }, session: {} }))
    server.use(http.get('*/api/auth/get-session', authReply.resolver))
    const read = layer.session.current()
    await vi.waitFor(() => expect(seen.map((s) => s.path)).toEqual(['/api/auth/get-session']))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(seen.map((s) => s.path)).toEqual(['/api/auth/get-session'])
    authReply.release()
    await read
  })

  it('signed out after all: the answer is nobody, whatever /me said', async () => {
    localStorage.setItem(HINT, 'me')
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(null)),
      http.get('*/api/data/me', () => failure(401, 'unauthenticated')),
    )
    expect(await layer.session.current()).toBeNull()
  })

  it('the feed for that person goes out without waiting for the session', async () => {
    localStorage.setItem(HINT, 'me')
    const authReply = held(() => HttpResponse.json({ user: { id: 'me' }, session: {} }))
    server.use(
      http.get('*/api/auth/get-session', authReply.resolver),
      http.get('*/api/data/feed', () => data(page([post('p1')]) as never)),
    )
    const feed = await layer.posts.feed('me', { tab: 'everyone', filter: 'all', limit: 10 })
    expect(feed.items.map((p) => p.id)).toEqual(['p1'])
    expect(seen.map((s) => s.path)).not.toContain('/api/data/me')
    authReply.release()
  })

  it('another person is still refused before any request', async () => {
    localStorage.setItem(HINT, 'me')
    await expect(layer.posts.feed('u2', { tab: 'everyone', filter: 'all', limit: 10 })).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('nobody is signed in after all: what the early feed read cached is dropped', async () => {
    localStorage.setItem(HINT, 'me')
    queryClient.setQueryData(keys.feed('everyone', 'all'), { pages: [page([post('p1')])], pageParams: [undefined] })
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(null)))
    expect(await layer.session.current()).toBeNull()
    expect(queryClient.getQueryData(keys.feed('everyone', 'all'))).toBeUndefined()
  })

  it('someone else is signed in (another tab switched): the remembered person\'s feed is dropped', async () => {
    localStorage.setItem(HINT, 'u2')
    queryClient.setQueryData(keys.feed('everyone', 'all'), { pages: [page([post('p1')])], pageParams: [undefined] })
    expect(await layer.session.current()).toEqual(INFO) // The session answers for `me`, not the remembered `u2`.
    expect(queryClient.getQueryData(keys.feed('everyone', 'all'))).toBeUndefined()
  })

  it('the remembered person is signed in: their cached feed stays', async () => {
    localStorage.setItem(HINT, 'me')
    queryClient.setQueryData(keys.feed('everyone', 'all'), { pages: [page([post('p1')])], pageParams: [undefined] })
    expect(await layer.session.current()).toEqual(INFO)
    expect(queryClient.getQueryData(keys.feed('everyone', 'all'))).toBeDefined()
  })
})
