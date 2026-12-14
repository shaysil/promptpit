// The thread screen (PLAN RC.15, RC-spec §1, §4, §5, §8): header and the one h1, states, read-only footers, reading marks,
// typing, the thread with no conversation yet, and the `#m-<id>` link.
import { onlineManager, type QueryClient } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES, type ConversationWire, type MessageWire } from '@shared/chat-api.ts'
import { createHttpDataLayer, useData } from '@/data'
import { keys } from '@/data/http/keys'
import { PATHS, data, empty, failure, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { ThreadPage } from './ThreadPage'
import type { ReactNode } from 'react'
import { ME_USER, OMAR, PRIYA, YAEL, directWith, groupOf, member, minutesAgo, mountWith, resetViewport, setViewport, wireMessage } from '@/test/thread-test-kit'

const DIRECT = `*${new URL(CHAT_ROUTES.direct('u2'), 'http://x').pathname}`
let conversation: ConversationWire
let messages: MessageWire[]
let seen: Seen[]
const mountPage = (ui: ReactNode, path = '/messages/c1', route = '/messages/:conversationId') => mountWith(ui, path, route, (queryClient) => createHttpDataLayer({ queryClient }))
let online: string[]
let friendState: { state: string }
const scrollIntoView = vi.fn()

const handlers = () => [
  ...sessionHandlers(),
  http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online })),
  http.get(`*${CHAT_ROUTES.conversation('c1')}`, () => data(conversation as never)),
  http.get(`*${CHAT_ROUTES.messages('c1')}`, () => data({ items: messages, hasMore: false } as never)),
  http.put(`*${CHAT_ROUTES.read('c1')}`, () => empty()),
  http.get(`*${PATHS.users}`, () => data([ME_USER, OMAR, YAEL] as never)),
  http.get(`*${PATHS.userFriends}`, () => data([] as never)),
  http.get(`*${PATHS.friendState}`, () => data(friendState as never)),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  conversation = directWith(OMAR)
  messages = []
  online = []
  friendState = { state: 'friends' }
  server.use(...handlers())
  seen = record()
  scrollIntoView.mockReset()
  Element.prototype.scrollIntoView = scrollIntoView
  setViewport(390)
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  resetViewport()
  vi.restoreAllMocks()
})

const open = (path = '/messages/c1') => mountPage(<ThreadPage />, path)
const reads = () => seen.filter((s) => s.method === 'PUT' && s.path.endsWith('/read'))

describe('the header and the states', () => {
  it('has the conversation name as the one h1, a Back link to /messages on a phone, and the message list', async () => {
    messages = [wireMessage({ id: 'm001', body: 'hello from Omar' })]
    open()
    expect(await screen.findByText('hello from Omar')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: 'Omar Haddad' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.common.back })).toHaveAttribute('href', '/messages')
    expect(document.title).toBe('Omar Haddad | PromptPit')
  })

  it('has no Back link in the two panes (from 1120 px), where the list is beside it', async () => {
    setViewport(1280)
    open()
    await screen.findByRole('heading', { level: 1, name: 'Omar Haddad' })
    expect(screen.queryByRole('link', { name: en.common.back })).toBeNull()
  })

  it('names a group, counts its members and links to the info screen', async () => {
    conversation = groupOf('Project X', [OMAR, YAEL, PRIYA], {
      members: [member(ME_USER), member(OMAR), member(YAEL), member(PRIYA, { blocked: true }), member({ ...OMAR, id: 'u7', displayName: 'Gone' }, { active: false })],
    })
    open()
    expect(await screen.findByRole('heading', { level: 1, name: 'Project X' })).toBeInTheDocument()
    expect(screen.getByText('3 members')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.chat.thread.info })).toHaveAttribute('href', '/messages/c1/info')
  })

  it('shows the person online under the name in a direct chat', async () => {
    online = ['u2']
    open()
    await screen.findByRole('heading', { level: 1, name: 'Omar Haddad' })
    expect(await screen.findByText(en.messages.online, { selector: 'p' })).toBeInTheDocument()
  })

  it('shows the not-found page for a conversation the person is not in', async () => {
    server.use(http.get(`*${CHAT_ROUTES.conversation('c1')}`, () => failure(404, 'not_found')))
    open()
    expect(await screen.findByRole('heading', { level: 1, name: en.notFound.title })).toBeInTheDocument()
  })

  it('shows skeletons while it loads, with the one h1', async () => {
    server.use(http.get(`*${CHAT_ROUTES.conversation('c1')}`, async () => (await delay(200), data(conversation as never))))
    open()
    expect(await screen.findByRole('status', { name: en.chat.thread.loading })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    await screen.findByRole('heading', { level: 1, name: 'Omar Haddad' })
  })

  it('shows a retry state when the conversation fails to load', async () => {
    server.use(http.get(`*${CHAT_ROUTES.conversation('c1')}`, () => failure(500, 'server')))
    open()
    expect(await screen.findByRole('button', { name: en.states.retry })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('shows the empty thread', async () => {
    open()
    expect(await screen.findByText(en.chat.thread.empty)).toBeInTheDocument()
  })

  it('shows a retry state when the messages fail to load', async () => {
    server.use(http.get(`*${CHAT_ROUTES.messages('c1')}`, () => failure(500, 'server')))
    open()
    expect(await screen.findByRole('button', { name: en.states.retry })).toBeInTheDocument()
  })

  it('keeps the thread, its messages and its queued sends while offline', async () => {
    messages = [wireMessage({ id: 'm001', body: 'still here' })]
    open()
    await screen.findByText('still here')
    act(() => onlineManager.setOnline(false))
    await waitFor(() => expect(onlineManager.isOnline()).toBe(false))
    expect(screen.getByText('still here')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Omar Haddad' })).toBeInTheDocument()
  })

  it('leaves a clear slot for the composer', async () => {
    const { container } = open()
    await screen.findByRole('heading', { level: 1, name: 'Omar Haddad' })
    expect(container.querySelector('[data-slot="chat-composer-slot"]')).toBeInTheDocument()
  })
})

describe('read-only footers (RC-spec §4, §5)', () => {
  it('"You\'re no longer friends" with Add friend, and no composer slot', async () => {
    conversation = directWith(OMAR, { readOnly: 'not_friends' })
    friendState = { state: 'none' }
    const { container } = open()
    expect(await screen.findByText(en.chat.readOnly.notFriends)).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Add friend/ })).toBeInTheDocument()
    expect(container.querySelector('[data-slot="chat-composer-slot"]')).toBeNull()
  })

  it('"This account is blocked" with no Add friend', async () => {
    conversation = directWith(OMAR, { readOnly: 'blocked' })
    open()
    expect(await screen.findByText(en.chat.readOnly.blocked)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /friend/i })).toBeNull()
  })

  it('says a person who left a group can only read it', async () => {
    conversation = groupOf('Project X', [OMAR, YAEL], { readOnly: 'left' })
    open()
    expect(await screen.findByText(en.chat.readOnly.left)).toBeInTheDocument()
  })

  it('has the Hebrew copy', async () => {
    await initI18n('he')
    try {
      conversation = directWith(OMAR, { readOnly: 'blocked' })
      open()
      expect(await screen.findByText(he.chat.readOnly.blocked)).toBeInTheDocument()
    } finally {
      await initI18n('en')
    }
  })
})

describe('typing (RC-spec §4)', () => {
  async function typing(ids: string[], queryClient: QueryClient) {
    await act(async () => queryClient.setQueryData(keys.typing('c1'), ids))
  }

  it('shows one, two, and "Several people" for three, from live events', async () => {
    conversation = groupOf('Project X', [OMAR, YAEL, PRIYA])
    const { queryClient } = open()
    await screen.findByRole('heading', { level: 1, name: 'Project X' })
    await typing(['u2'], queryClient)
    expect(await screen.findByText(`${isolate('Omar Haddad')} is typing…`)).toBeInTheDocument()
    await typing(['u2', 'u3'], queryClient)
    expect(await screen.findByText(`${isolate('Omar Haddad')} and ${isolate('יעל כהן')} are typing…`)).toBeInTheDocument()
    await typing(['u2', 'u3', 'u4'], queryClient)
    expect(await screen.findByText(en.chat.typing.many)).toBeInTheDocument()
    await typing([], queryClient)
    await waitFor(() => expect(screen.queryByText(en.chat.typing.many)).toBeNull())
  })

  it('never counts me', async () => {
    const { queryClient } = open()
    await screen.findByRole('heading', { level: 1, name: 'Omar Haddad' })
    await typing(['me', 'u2'], queryClient)
    expect(await screen.findByText(`${isolate('Omar Haddad')} is typing…`)).toBeInTheDocument()
  })
})

describe('marking read (RC-spec §4)', () => {
  const state = { visibility: 'visible', focused: true }
  beforeEach(() => {
    state.visibility = 'visible'
    state.focused = true
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state.visibility })
    document.hasFocus = () => state.focused
  })
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).visibilityState
  })

  it('marks the newest message of someone else as read once it is in view', async () => {
    messages = [wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' }), wireMessage({ id: 'm003', authorId: 'me' })]
    open()
    await screen.findByText('text m002')
    await waitFor(() => expect(reads()).toHaveLength(1))
    expect(reads()[0]).toMatchObject({ path: CHAT_ROUTES.read('c1'), body: { messageId: 'm002' } })
  })

  it('does not mark anything while the document is hidden, and marks when it shows again', async () => {
    state.visibility = 'hidden'
    messages = [wireMessage({ id: 'm001' })]
    open()
    await screen.findByText('text m001')
    await new Promise((r) => setTimeout(r, 100))
    expect(reads()).toHaveLength(0)
    state.visibility = 'visible'
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(reads()).toHaveLength(1))
  })

  it('does not mark anything while the window has no focus', async () => {
    state.focused = false
    messages = [wireMessage({ id: 'm001' })]
    open()
    await screen.findByText('text m001')
    await new Promise((r) => setTimeout(r, 100))
    expect(reads()).toHaveLength(0)
    state.focused = true
    act(() => void window.dispatchEvent(new Event('focus')))
    await waitFor(() => expect(reads()).toHaveLength(1))
  })

  it('does not mark messages the person has already read', async () => {
    conversation = directWith(OMAR, { members: [member(ME_USER, { lastReadMessageId: 'm002' }), member(OMAR)] })
    messages = [wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' })]
    open()
    await screen.findByText('text m002')
    await new Promise((r) => setTimeout(r, 100))
    expect(reads()).toHaveLength(0)
  })

  it('does not mark a thread opened on a #m-<id> link, even with a newer message from the other person', async () => {
    messages = [wireMessage({ id: 'm001' }), wireMessage({ id: 'm002', body: 'the mention' }), wireMessage({ id: 'm003' })]
    open('/messages/c1#m-m002')
    await screen.findByText('the mention')
    await new Promise((r) => setTimeout(r, 150))
    expect(reads()).toHaveLength(0)
  })

  it('does not mark a message that arrives while scrolled up, until the person is at the bottom again', async () => {
    messages = [wireMessage({ id: 'm001' })]
    const { queryClient } = open()
    const log = await screen.findByRole('log')
    await waitFor(() => expect(reads()).toHaveLength(1))
    Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => 1000 })
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 400 })
    log.scrollTop = 100
    fireEvent.scroll(log)
    act(() => void queryClient.setQueryData(keys.messages('c1'), { items: [wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' })], hasMore: false }))
    const pill = await screen.findByRole('button', { name: en.chat.thread.newMessages })
    await new Promise((r) => setTimeout(r, 150))
    expect(reads()).toHaveLength(1)
    await userEvent.click(pill)
    await waitFor(() => expect(reads()).toHaveLength(2))
    expect(reads()[1]).toMatchObject({ body: { messageId: 'm002' } })
  })

  it('does not mark when the only messages are my own', async () => {
    messages = [wireMessage({ id: 'm001', authorId: 'me' })]
    open()
    await screen.findByText('text m001')
    await new Promise((r) => setTimeout(r, 100))
    expect(reads()).toHaveLength(0)
  })

  it('shows "Seen" under my newest message that the other person has read', async () => {
    conversation = directWith(OMAR, { members: [member(ME_USER), member(OMAR, { lastReadMessageId: 'm001' })] })
    messages = [wireMessage({ id: 'm001', authorId: 'me', body: 'first' }), wireMessage({ id: 'm002', authorId: 'me', body: 'second' })]
    open()
    const first = (await screen.findByText('first')).closest('li')!
    expect(first.nextElementSibling).toHaveTextContent(en.chat.receipt.seen)
    expect(screen.getAllByText(en.chat.receipt.seen)).toHaveLength(1)
  })
})

describe('the thread with no conversation yet (RC-spec §1)', () => {
  beforeEach(() => {
    server.use(
      http.get(`*${PATHS.userByHandle}`, ({ params }) => (params.handle === 'omar' ? data(OMAR as never) : params.handle === 'maya' ? data(ME_USER as never) : failure(404, 'not_found'))),
      http.get(DIRECT, () => data(null)),
    )
  })
  const unsent = (path = '/messages/to/omar') => mountPage(<ThreadPage />, path, '/messages/to/:handle')

  it('shows the person as the one h1, an empty thread and the composer slot', async () => {
    const { container } = unsent()
    expect(await screen.findByRole('heading', { level: 1, name: 'Omar Haddad' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(await screen.findByText(en.chat.thread.empty)).toBeInTheDocument()
    expect(container.querySelector('[data-slot="chat-composer-slot"]')).toBeInTheDocument()
    expect(seen.filter((s) => s.method !== 'GET')).toHaveLength(0)
  })

  it('keeps the person, the empty thread and the composer slot when the device goes offline (a first message can be queued)', async () => {
    const { container } = unsent()
    await screen.findByText(en.chat.thread.empty)
    act(() => onlineManager.setOnline(false))
    await waitFor(() => expect(onlineManager.isOnline()).toBe(false))
    expect(screen.getByRole('heading', { level: 1, name: 'Omar Haddad' })).toBeInTheDocument()
    expect(container.querySelector('[data-slot="chat-composer-slot"]')).toBeInTheDocument()
    expect(screen.queryByText(en.states.offline)).toBeNull()
  })

  it('keeps the not-found page for a handle nobody has when the device goes offline', async () => {
    unsent('/messages/to/nobody')
    expect(await screen.findByRole('heading', { level: 1, name: en.notFound.title })).toBeInTheDocument()
    act(() => onlineManager.setOnline(false))
    await waitFor(() => expect(onlineManager.isOnline()).toBe(false))
    expect(screen.getByRole('heading', { level: 1, name: en.notFound.title })).toBeInTheDocument()
    expect(screen.queryByText(en.states.offline)).toBeNull()
  })

  it('still says it is offline when the conversation lookup was never answered online', async () => {
    server.use(http.get(DIRECT, async () => (await delay('infinite'), data(null))))
    unsent()
    await screen.findByRole('status', { name: en.chat.thread.loading })
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: en.chat.composer.label })).toBeNull()
  })

  it('opens the conversation that already exists, replacing the URL', async () => {
    server.use(http.get(DIRECT, () => data(directWith(OMAR) as never)))
    messages = [wireMessage({ id: 'm001', body: 'old chat' })]
    const { router } = unsent()
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('shows a thread with someone who is not a friend as read-only, with its own copy and Add friend', async () => {
    friendState = { state: 'none' }
    const { container } = unsent()
    expect(await screen.findByText(en.chat.readOnly.neverFriends)).toBeInTheDocument()
    expect(screen.queryByText(en.chat.readOnly.notFriends)).toBeNull()
    expect(await screen.findByRole('button', { name: /Add friend/ })).toBeInTheDocument()
    expect(container.querySelector('[data-slot="chat-composer-slot"]')).toBeNull()
  })

  it('shows a blocked person as read-only with the blocked copy: no composer, no Add friend (SPEC §6.12)', async () => {
    friendState = { state: 'none' }
    server.use(http.get(`*${PATHS.userByHandle}`, () => data({ ...OMAR, blocked: true } as never)))
    const { container } = unsent()
    expect(await screen.findByText(en.chat.readOnly.blocked)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add friend/ })).toBeNull()
    expect(container.querySelector('[data-slot="chat-composer-slot"]')).toBeNull()
  })

  it('is not found for an unknown handle', async () => {
    unsent('/messages/to/nobody')
    expect(await screen.findByRole('heading', { level: 1, name: en.notFound.title })).toBeInTheDocument()
  })

  it('is not found for my own handle', async () => {
    unsent('/messages/to/maya')
    expect(await screen.findByRole('heading', { level: 1, name: en.notFound.title })).toBeInTheDocument()
  })

  it('shows the first message as "Sending…" while it waits, then moves to the conversation', async () => {
    let created = false
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get(DIRECT, () => data((created ? directWith(OMAR) : null) as never)),
      http.post(`*${CHAT_ROUTES.directMessages()}`, async () => {
        await held
        created = true
        messages = [wireMessage({ id: 'm001', authorId: 'me', body: 'hi Omar', clientId: 'CLIENT' })]
        return data({ conversationId: 'c1', message: messages[0] } as never)
      }),
    )
    function Sender() {
      const { chat } = useData()
      return <button onClick={() => void chat.send({ userId: 'u2' }, { body: 'hi Omar', clientId: '01ARZ3NDEKTSV4RRFFQ69G5FAV' })}>send now</button>
    }
    const { router } = mountPage(
      <>
        <ThreadPage />
        <Sender />
      </>,
      '/messages/to/omar',
      '/messages/to/:handle',
    )
    await userEvent.click(await screen.findByRole('button', { name: 'send now' }))
    const bubble = (await screen.findByText('hi Omar')).closest('li')!
    expect(within(bubble).getByText(en.chat.thread.sending)).toBeInTheDocument()
    release()
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
  })
})

describe('the unsent thread after a Message button (RC.18)', () => {
  it('replaces its history entry with the conversation: Back goes to where the button was, not to the unsent thread', async () => {
    let created = false
    server.use(
      http.get(`*${PATHS.userByHandle}`, () => data(OMAR as never)),
      http.get(DIRECT, () => data((created ? directWith(OMAR) : null) as never)),
      http.post(`*${CHAT_ROUTES.directMessages()}`, () => {
        created = true
        messages = [wireMessage({ id: 'm001', authorId: 'me', body: 'hi Omar', clientId: 'CLIENT' })]
        return data({ conversationId: 'c1', message: messages[0] } as never)
      }),
    )
    function Sender() {
      const { chat } = useData()
      return <button onClick={() => void chat.send({ userId: 'u2' }, { body: 'hi Omar', clientId: '01ARZ3NDEKTSV4RRFFQ69G5FAV' })}>send now</button>
    }
    // The person is on /messages, and the Message button pushes the unsent thread.
    const { router } = mountPage(
      <>
        <ThreadPage />
        <Sender />
      </>,
      '/messages',
      '/messages/to/:handle',
    )
    await act(() => router.navigate('/messages/to/omar'))
    await userEvent.click(await screen.findByRole('button', { name: 'send now' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
    expect(router.state.historyAction).toBe('REPLACE')
    await act(() => router.navigate(-1))
    expect(router.state.location.pathname).toBe('/messages')
  })
})

describe('the #m-<id> link and images (RC-spec §1)', () => {
  it('scrolls to the message and marks it', async () => {
    messages = [wireMessage({ id: 'm001' }), wireMessage({ id: 'm002', body: 'the mention' }), wireMessage({ id: 'm003' })]
    open('/messages/c1#m-m002')
    const row = (await screen.findByText('the mention')).closest('li')!
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled())
    expect(row).toHaveAttribute('id', 'm-m002')
    expect(row).toHaveAttribute('data-highlighted', 'true')
  })

  it('opens an image through the overlay: ?view=image&msg=<id>&i=<n>', async () => {
    messages = [wireMessage({ id: 'm001', images: [{ mediaId: 'a', width: 40, height: 30, mime: 'image/webp' }] })]
    const { router } = open()
    await userEvent.click(await screen.findByRole('button', { name: /Image 1 of 1/ }))
    expect(router.state.location.search).toBe('?view=image&msg=m001&i=0')
  })
})

describe('Hebrew', () => {
  it('shows a Hebrew thread right to left with the code left to right', async () => {
    await initI18n('he')
    try {
      conversation = directWith(YAEL)
      messages = [
        wireMessage({ id: 'm001', authorId: 'u3', body: 'שלום, הנה הקוד', code: { text: 'const x = 1', label: 'קוד' } }),
        wireMessage({ id: 'm002', authorId: 'u3', body: 'see you', createdAt: minutesAgo(1) }),
      ]
      open()
      expect(await screen.findByText('שלום, הנה הקוד')).toHaveAttribute('dir', 'rtl')
      expect(screen.getByText('see you')).toHaveAttribute('dir', 'ltr')
      expect(screen.getByRole('group', { name: 'קוד' })).toHaveAttribute('dir', 'ltr')
      expect(screen.getByRole('heading', { level: 1, name: 'יעל כהן' })).toHaveAttribute('dir', 'rtl')
      expect(screen.getByRole('link', { name: he.common.back })).toBeInTheDocument()
    } finally {
      await initI18n('en')
    }
  })
})
