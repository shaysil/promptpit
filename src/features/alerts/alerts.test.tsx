import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES, NOTIFICATIONS_MAX, type NotificationWire } from '@shared/data-api.ts'
import { MAIN_ID } from '@/app/layouts/SkipLink'
import { createHttpDataLayer, DataProvider, useUnreadCount } from '@/data'
import { data, empty, failure, ME, OTHER, PATHS, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { FriendState, User } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { AlertsPage } from './AlertsPage'

const person = (id: string, handle: string, displayName: string): User => ({ ...OTHER, id, handle, displayName })
const OMAR = person('u2', 'omar', 'Omar Haddad')
const YAEL = person('u3', 'yael', 'יעל כהן')
const PRIYA = person('u4', 'priya', 'Priya Natarajan')
const BEN = person('u5', 'ben', 'Ben Carter')

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
const alert = (id: string, type: NotificationWire['type'], actorIds: string[], extra: Partial<NotificationWire> = {}): NotificationWire => ({
  id,
  recipientId: ME.id,
  type,
  actorIds,
  createdAt: at(10),
  updatedAt: at(10),
  ...extra,
})

/** Four unread (the shape of the seeded demo person's alerts) and two read. */
const seeded = (): NotificationWire[] => [
  alert('n1', 'friend_request', [PRIYA.id], { requestId: 'r1', requestStatus: 'pending', updatedAt: at(1) }),
  alert('n2', 'like', [OMAR.id, YAEL.id, BEN.id], { postId: 'p1', updatedAt: at(5) }),
  alert('n3', 'comment', [YAEL.id], { postId: 'p1', quote: 'עובד גם עם React 19?', updatedAt: at(60) }),
  alert('n4', 'friend_post', [OMAR.id], { postId: 'p2', updatedAt: at(120) }),
  alert('n5', 'friend_accept', [BEN.id], { requestId: 'r0', requestStatus: 'accepted', readAt: at(1), updatedAt: at(3000) }),
  alert('n6', 'comment', [OMAR.id], { postId: 'p3', quote: 'Nice one', readAt: at(1), updatedAt: at(4000) }),
]

let alerts: NotificationWire[]
let people: User[]
let seen: Seen[]
let friend: FriendState

const handlers = () => [
  ...sessionHandlers(),
  http.get(`*${PATHS.users}`, () => data(people as never)),
  http.get(`*${PATHS.notifications}`, () => data(alerts as never)),
  http.get(`*${PATHS.unread}`, () => data({ count: alerts.filter((n) => !n.readAt).length })),
  http.post(`*${PATHS.notificationsReadAll}`, () => {
    alerts = alerts.map((n) => ({ ...n, readAt: n.readAt ?? at(0) }))
    return empty()
  }),
  http.post(`*${PATHS.notificationRead}`, ({ params }) => {
    alerts = alerts.map((n) => (n.id === params.id ? { ...n, readAt: at(0) } : n))
    return empty()
  }),
  http.get(`*${PATHS.friendState}`, () => data(friend as never)),
  http.post(`*${PATHS.friendAccept}`, () => {
    alerts = alerts.map((n) => (n.id === 'n1' ? { ...n, requestStatus: 'accepted' as const } : n))
    friend = { state: 'friends' }
    return empty()
  }),
  http.post(`*${PATHS.friendDecline}`, () => {
    alerts = alerts.filter((n) => n.id !== 'n1')
    friend = { state: 'none' }
    return empty()
  }),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  alerts = seeded()
  people = [ME, OMAR, YAEL, PRIYA, BEN]
  friend = { state: 'incoming', requestId: 'r1' }
  server.use(...handlers())
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

/** The nav badge's number, as the shell reads it. */
const Badge = () => <output data-testid="badge">{useUnreadCount()}</output>

function open() {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      { path: '/alerts', element: <AlertsPage /> },
      { path: '*', element: <p>elsewhere</p> },
    ],
    { initialEntries: ['/alerts'] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <Badge />
        <main id={MAIN_ID} tabIndex={-1}>
          <RouterProvider router={router} />
        </main>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { queryClient, router }
}

const unreadList = () => screen.findByRole('list', { name: en.alerts.new })
const readList = () => screen.getByRole('list', { name: en.alerts.earlier })
const rows = (list: HTMLElement) => within(list).getAllByRole('listitem')
const sentences = (list: HTMLElement) => rows(list).map((li) => within(li).getByRole('link').textContent)
const card = (row: HTMLElement) => row.querySelector<HTMLElement>('[data-slot="card"]')!
const badge = () => screen.getByTestId('badge')
const markAll = () => screen.queryByRole('button', { name: en.alerts.markAll })
const writes = () => seen.filter((s) => s.method !== 'GET').map((s) => `${s.method} ${s.path}`)

describe('Alerts states (SPEC §6.10)', () => {
  it('shows skeletons while loading, under the one h1', async () => {
    server.use(http.get(`*${PATHS.notifications}`, () => delay('infinite')))
    open()
    const loading = await screen.findByRole('status', { name: en.alerts.loading })
    expect(loading.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(1)
    expect(screen.getByRole('heading', { level: 1, name: en.alerts.title })).toBeInTheDocument()
  })

  it('offers Retry when the alerts cannot be read', async () => {
    server.use(http.get(`*${PATHS.notifications}`, () => failure(500, 'server')))
    open()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    server.use(...handlers())
    await userEvent.click(retry)
    expect(await unreadList()).toBeInTheDocument()
  })

  it('offers Retry when the people cannot be read', async () => {
    server.use(http.get(`*${PATHS.users}`, () => failure(500, 'server')))
    open()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    server.use(...handlers())
    await userEvent.click(retry)
    expect(await unreadList()).toBeInTheDocument()
  })

  it('says it is offline instead of showing what it had', async () => {
    open()
    await unreadList()
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
    expect(markAll()).toBeNull()
    await waitFor(() => expect(document.querySelectorAll('svg[data-expression="offline"] [data-pit="body"]')).toHaveLength(1))
    expect(document.querySelectorAll('svg[data-expression="offline"]')).toHaveLength(1)
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(screen.getByText(en.states.offlineHint)).toBeInTheDocument()
  })

  it('shows no Pit while loading', async () => {
    server.use(http.get(`*${PATHS.notifications}`, () => delay('infinite')))
    open()
    await screen.findByRole('status', { name: en.alerts.loading })
    expect(document.querySelector('svg[data-expression]')).toBeNull()
  })

  it('shows Pit resting with its hint when there are none', async () => {
    alerts = []
    open()
    expect(await screen.findByText(en.alerts.emptyHint)).toBeInTheDocument()
    await waitFor(() => expect(document.querySelectorAll('svg[data-expression="rest"] [data-pit="body"]')).toHaveLength(1))
    expect(document.querySelectorAll('svg[data-expression="rest"]')).toHaveLength(1)
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
  })

  it('shows the error Pit when the alerts cannot be read', async () => {
    server.use(http.get(`*${PATHS.notifications}`, () => failure(500, 'server')))
    open()
    await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    await waitFor(() => expect(document.querySelectorAll('svg[data-expression="error"] [data-pit="body"]')).toHaveLength(1))
    expect(document.querySelectorAll('svg[data-expression="error"]')).toHaveLength(1)
  })

  it('shows no Pit above a list with alerts', async () => {
    open()
    await unreadList()
    expect(document.querySelector('svg[data-expression]')).toBeNull()
  })

  it('says so when there are none, with a way to People and nothing to mark', async () => {
    alerts = []
    open()
    expect(await screen.findByText(en.alerts.empty)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.alerts.findPeople })).toHaveAttribute('href', '/people')
    expect(markAll()).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('leaves out an empty section', async () => {
    alerts = seeded().filter((n) => n.readAt)
    open()
    expect(await screen.findByRole('list', { name: en.alerts.earlier })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: en.alerts.new })).toBeNull()
    expect(markAll()).toBeNull()
  })
})

describe('the rows (SPEC §7.4)', () => {
  it('puts unread under New and read under Earlier, newest first', async () => {
    open()
    expect(sentences(await unreadList())).toEqual([
      `${isolate('Priya Natarajan')} sent you a friend request`,
      `${isolate('Omar Haddad')} and 2 others liked your post`,
      `${isolate('יעל כהן')} commented on your post`,
      `${isolate('Omar Haddad')} shared a new post`,
    ])
    expect(sentences(readList())).toEqual([
      `${isolate('Ben Carter')} accepted your friend request`,
      `${isolate('Omar Haddad')} commented on your post`,
    ])
  })

  it('marks an unread row with the unread fill and a dot at the inline-end, and a read row with neither', async () => {
    open()
    for (const row of rows(await unreadList())) {
      expect(card(row)).toHaveClass('bg-unread')
      expect(card(row).lastElementChild).toHaveAttribute('data-slot', 'unread-dot')
      expect(card(row).lastElementChild).toHaveClass('bg-brand-mark')
    }
    for (const row of rows(readList())) {
      expect(card(row)).toHaveClass('bg-bg')
      expect(row.querySelector('[data-slot="unread-dot"]')).toBeNull()
    }
  })

  it('shows two overlapping avatars for a group and one for one person, with the time', async () => {
    open()
    const list = rows(await unreadList())
    expect(list[1]!.querySelectorAll('[data-slot="avatar"]')).toHaveLength(2)
    expect(list[2]!.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1)
    expect(within(list[1]!).getByText('5 min ago')).toHaveAttribute('datetime', alerts[1]!.updatedAt)
  })

  it("rings a group's front avatar with the card's own fill", async () => {
    alerts = [...seeded(), alert('n7', 'like', [OMAR.id, BEN.id], { postId: 'p4', readAt: at(1), updatedAt: at(5000) })]
    open()
    // The ring is on the avatar's outer box (the caller's classes go there, RC.20), around the face.
    const ringed = (row: HTMLElement) => row.querySelector('.ring-2:has(> [data-slot="avatar"])')!
    const unread = ringed(rows(await unreadList())[1]!)
    expect(unread).toHaveClass('ring-unread')
    expect(unread).not.toHaveClass('ring-bg')
    expect(ringed(rows(readList())[2]!)).toHaveClass('ring-bg')
  })

  it('quotes a comment in its own box, with the direction of the text', async () => {
    open()
    const hebrew = within(rows(await unreadList())[2]!).getByText('עובד גם עם React 19?')
    expect(hebrew).toHaveAttribute('dir', 'rtl')
    expect(hebrew).toHaveClass('bg-bg', 'rounded-panel')
    expect(within(readList()).getByText('Nice one')).toHaveAttribute('dir', 'ltr')
    expect(rows(await unreadList())[1]!.querySelector('[data-slot="alert-quote"]')).toBeNull()
  })

  it('is one centred column of at most 760 px with full-bleed cards on phones', async () => {
    open()
    const list = await unreadList()
    expect(list.closest('[data-slot="alerts"]')).toHaveClass('mx-auto', 'max-w-[760px]')
    for (const row of rows(list)) expect(card(row)).toHaveClass('max-sm:-mx-2.5', 'max-sm:rounded-none', 'max-sm:border-x-0')
  })

  it('asks for the people again when an alert names somebody it does not know', async () => {
    people = [ME, YAEL, PRIYA, BEN]
    open()
    const list = await unreadList()
    expect(sentences(list)[3]).toBe(`${isolate(en.feed.unknownAuthor)} shared a new post`)
    people = [ME, OMAR, YAEL, PRIYA, BEN]
    await waitFor(() => expect(seen.filter((s) => s.path === DATA_ROUTES.users())).toHaveLength(2))
  })

  it('asks for the newest alerts the server will give', async () => {
    open()
    await unreadList()
    expect(seen.map((s) => s.path)).toContain(DATA_ROUTES.notifications(NOTIFICATIONS_MAX))
  })
})

describe('a friend request in the list', () => {
  it('from a blocked account has Decline only (SPEC §6.12)', async () => {
    people = [ME, OMAR, YAEL, { ...PRIYA, blocked: true }, BEN]
    open()
    const row = rows(await unreadList())[0]!
    expect(await within(row).findByRole('button', { name: en.friend.decline })).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: en.friend.accept })).toBeNull()
  })

  it('has Accept (primary) and Decline (secondary)', async () => {
    open()
    const row = rows(await unreadList())[0]!
    expect(await within(row).findByRole('button', { name: en.friend.accept })).toHaveClass('bg-brand')
    expect(within(row).getByRole('button', { name: en.friend.decline })).not.toHaveClass('bg-brand')
  })

  it('has no buttons once answered', async () => {
    alerts = [alert('n1', 'friend_request', [PRIYA.id], { requestId: 'r1', requestStatus: 'accepted' })]
    open()
    const row = rows(await unreadList())[0]!
    expect(within(row).getByRole('link')).toHaveTextContent(`You and ${isolate('Priya Natarajan')} are now friends`)
    expect(within(row).queryByRole('button')).toBeNull()
  })

  it('Accept turns it into "now friends", still unread, and keeps the focus in the row', async () => {
    open()
    await userEvent.click(await screen.findByRole('button', { name: en.friend.accept }))
    const link = await screen.findByRole('link', { name: `You and ${isolate('Priya Natarajan')} are now friends` })
    await waitFor(() => expect(screen.queryByRole('button', { name: en.friend.friends })).toBeNull())
    await waitFor(() => expect(link).toHaveFocus())
    expect(writes()).toEqual([`POST ${DATA_ROUTES.friendRequestAccept('r1')}`])
    expect(sentences(await unreadList())).toHaveLength(4)
  })

  it('never offers Unfriend while the list still calls it a request', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    open()
    const accept = await screen.findByRole('button', { name: en.friend.accept })
    server.use(
      http.get(`*${PATHS.notifications}`, async () => {
        await held
        return data(alerts as never)
      }),
    )
    await userEvent.click(accept)
    await waitFor(() => expect(screen.queryByRole('button', { name: en.friend.accept })).toBeNull())
    const row = rows(await unreadList())[0]!
    expect(within(row).getByRole('link')).toHaveTextContent('sent you a friend request')
    expect(within(row).queryByRole('button')).toBeNull()
    act(() => release())
    const link = await screen.findByRole('link', { name: `You and ${isolate('Priya Natarajan')} are now friends` })
    await waitFor(() => expect(link).toHaveFocus())
  })

  it('has its buttons although an older state of that person was still cached', async () => {
    const { queryClient } = open()
    queryClient.setQueryData(['friendState', PRIYA.id], { state: 'none' })
    expect(await screen.findByRole('button', { name: en.friend.accept })).toBeInTheDocument()
  })

  it('Decline removes it, the badge follows and the focus is not lost', async () => {
    open()
    await waitFor(() => expect(badge()).toHaveTextContent('4'))
    await userEvent.click(await screen.findByRole('button', { name: en.friend.decline }))
    await waitFor(async () => expect(rows(await unreadList())).toHaveLength(3))
    await waitFor(() => expect(badge()).toHaveTextContent('3'))
    expect(document.activeElement).not.toBe(document.body)
  })
})

describe('reading', () => {
  it('tapping an unread alert marks it read, opens the post and lowers the badge', async () => {
    const { router } = open()
    const list = await unreadList()
    await waitFor(() => expect(badge()).toHaveTextContent('4'))
    await userEvent.click(within(rows(list)[1]!).getByRole('link'))
    expect(router.state.location.pathname).toBe('/p/p1')
    await waitFor(() => expect(badge()).toHaveTextContent('3'))
    expect(writes()).toEqual([`POST ${DATA_ROUTES.notificationRead('n2')}`])
  })

  it('a friend alert opens the profile, and a read one is not marked again', async () => {
    const { router } = open()
    await unreadList()
    await userEvent.click(within(rows(readList())[0]!).getByRole('link'))
    expect(router.state.location.pathname).toBe('/u/ben')
    expect(writes()).toEqual([])
  })

  it('Mark all as read moves everything to Earlier, clears the badge and goes away', async () => {
    open()
    await unreadList()
    await waitFor(() => expect(badge()).toHaveTextContent('4'))
    await userEvent.click(markAll()!)
    await waitFor(() => expect(screen.queryByRole('list', { name: en.alerts.new })).toBeNull())
    await waitFor(() => expect(badge()).toHaveTextContent('0'))
    expect(rows(readList())).toHaveLength(6)
    expect(markAll()).toBeNull()
    expect(writes()).toEqual([`POST ${DATA_ROUTES.notificationsReadAll()}`])
    expect(document.activeElement).not.toBe(document.body)
  })

  it('one request however fast Mark all as read is tapped, and says so when it fails', async () => {
    server.use(
      http.post(`*${PATHS.notificationsReadAll}`, async () => {
        await delay(30)
        return failure(500, 'server')
      }),
    )
    open()
    await unreadList()
    await userEvent.dblClick(markAll()!)
    await waitFor(() => expect(markAll()).not.toHaveAttribute('aria-disabled'))
    expect(writes()).toEqual([`POST ${DATA_ROUTES.notificationsReadAll()}`])
    expect(sentences(await unreadList())).toHaveLength(4)
  })

  it('a changed list refreshes the badge without waiting for its own poll', async () => {
    const { queryClient } = open()
    await unreadList()
    await waitFor(() => expect(badge()).toHaveTextContent('4'))
    alerts = [alert('n7', 'like', [BEN.id], { postId: 'p9', updatedAt: at(0) }), ...alerts]
    await act(() => queryClient.refetchQueries({ queryKey: ['notifications', 'list'] }))
    await waitFor(() => expect(badge()).toHaveTextContent('5'))
  })
})

describe('mention alerts (IM-spec §5)', () => {
  const ZED = person('01J00000000000000000000009', 'zed2', 'Zed Quill')
  const token = `<@${ZED.id}>`

  it('says where it happened and opens the post, or the comment for a mention in a comment', async () => {
    alerts = [
      alert('m1', 'mention', [OMAR.id], { postId: 'p5', updatedAt: at(1) }),
      alert('m2', 'mention', [YAEL.id], { postId: 'p6', commentId: 'c9', updatedAt: at(2) }),
    ]
    const { router } = open()
    const list = await unreadList()
    expect(sentences(list)).toEqual([
      `${isolate('Omar Haddad')} mentioned you in a post`,
      `${isolate('יעל כהן')} mentioned you in a comment`,
    ])
    const links = within(list).getAllByRole('link')
    expect(links[0]).toHaveAttribute('href', '/p/p5')
    expect(links[1]).toHaveAttribute('href', '/p/p6#c-c9')
    await userEvent.click(links[1]!)
    expect(router.state.location.pathname).toBe('/p/p6')
    expect(router.state.location.hash).toBe('#c-c9')
    await waitFor(() => expect(writes()).toEqual([`POST ${DATA_ROUTES.notificationRead('m2')}`]))
  })

  it('says where a chat mention was and opens that message of its conversation (RC-spec §6)', async () => {
    alerts = [
      alert('m1', 'mention', [OMAR.id], { conversationId: 'k1', messageId: 'm7', conversationName: 'Project X', updatedAt: at(1) }),
      alert('m2', 'mention', [YAEL.id], { conversationId: 'k2', messageId: 'm8', updatedAt: at(2) }),
    ]
    const { router } = open()
    const list = await unreadList()
    expect(sentences(list)).toEqual([
      `${isolate('Omar Haddad')} mentioned you in ${isolate('Project X')}`,
      `${isolate('יעל כהן')} mentioned you in a message`,
    ])
    const links = within(list).getAllByRole('link')
    expect(links[0]).toHaveAttribute('href', '/messages/k1#m-m7')
    expect(links[1]).toHaveAttribute('href', '/messages/k2#m-m8')
    await userEvent.click(links[0]!)
    expect(router.state.location.pathname).toBe('/messages/k1')
    expect(router.state.location.hash).toBe('#m-m7')
    await waitFor(() => expect(writes()).toEqual([`POST ${DATA_ROUTES.notificationRead('m1')}`]))
  })

  it('has the Hebrew chat mention sentences', async () => {
    await initI18n('he')
    try {
      alerts = [
        alert('m1', 'mention', [OMAR.id], { conversationId: 'k1', messageId: 'm7', conversationName: 'Project X', updatedAt: at(1) }),
        alert('m2', 'mention', [OMAR.id], { conversationId: 'k2', messageId: 'm8', updatedAt: at(2) }),
      ]
      open()
      const list = await screen.findByRole('list', { name: he.alerts.new })
      expect(sentences(list)).toEqual([
        he.alerts.mention.group.replace('{{a}}', isolate('Omar Haddad')).replace('{{name}}', isolate('Project X')),
        he.alerts.mention.direct.replace('{{a}}', isolate('Omar Haddad')),
      ])
    } finally {
      await initI18n('en')
    }
  })

  it('shows a mention alert and a comment alert for the same comment as two rows', async () => {
    alerts = [
      alert('m1', 'mention', [OMAR.id], { postId: 'p5', commentId: 'c9', updatedAt: at(1) }),
      alert('n1', 'comment', [OMAR.id], { postId: 'p5', quote: 'Hi', updatedAt: at(2) }),
    ]
    open()
    expect(sentences(await unreadList())).toEqual([
      `${isolate('Omar Haddad')} mentioned you in a comment`,
      `${isolate('Omar Haddad')} commented on your post`,
    ])
  })

  it('quotes a comment with each mention as its current @handle, not as a token', async () => {
    people = [ME, OMAR, ZED]
    alerts = [alert('n1', 'comment', [OMAR.id], { postId: 'p5', quote: `thanks ${token} for this`, updatedAt: at(1) })]
    open()
    const quote = within(rows(await unreadList())[0]!).getByText(/thanks/)
    await waitFor(() => expect(quote).toHaveTextContent('thanks @zed2 for this'))
    expect(quote.textContent).not.toContain('<@')
    expect(quote.querySelector('a')).toBeNull()
  })

  it('shows @unknown in a quote for a person nobody knows', async () => {
    alerts = [alert('n1', 'comment', [OMAR.id], { postId: 'p5', quote: `cc ${token}`, updatedAt: at(1) })]
    open()
    const quote = within(rows(await unreadList())[0]!).getByText(/cc/)
    await waitFor(() => expect(quote).toHaveTextContent('cc @unknown'))
  })

  it('reads the direction of a quote from its words, not from the mention tokens', async () => {
    people = [ME, OMAR, ZED]
    alerts = [alert('n1', 'comment', [OMAR.id], { postId: 'p5', quote: `תודה ${token} על העזרה`, updatedAt: at(1) })]
    open()
    const quote = within(rows(await unreadList())[0]!).getByText(/תודה/)
    expect(quote).toHaveAttribute('dir', 'rtl')
  })

  it('has the Hebrew mention sentences', async () => {
    await initI18n('he')
    try {
      alerts = [
        alert('m1', 'mention', [OMAR.id], { postId: 'p5', updatedAt: at(1) }),
        alert('m2', 'mention', [OMAR.id], { postId: 'p6', commentId: 'c9', updatedAt: at(2) }),
      ]
      open()
      const list = await screen.findByRole('list', { name: he.alerts.new })
      expect(sentences(list)).toEqual([
        he.alerts.mention.post.replace('{{a}}', isolate('Omar Haddad')),
        he.alerts.mention.comment.replace('{{a}}', isolate('Omar Haddad')),
      ])
    } finally {
      await initI18n('en')
    }
  })
})

describe('Hebrew', () => {
  it('has the Hebrew sections, sentences and plural for two', async () => {
    await initI18n('he')
    try {
      open()
      const list = await screen.findByRole('list', { name: he.alerts.new })
      expect(screen.getByRole('heading', { level: 1, name: he.alerts.title })).toBeInTheDocument()
      expect(screen.getByRole('list', { name: he.alerts.earlier })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: he.alerts.markAll })).toBeInTheDocument()
      expect(sentences(list)[1]).toBe(he.alerts.like.many_two.replace('{{a}}', isolate('Omar Haddad')))
    } finally {
      await initI18n('en')
    }
  })
})
