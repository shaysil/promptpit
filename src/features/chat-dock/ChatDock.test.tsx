// The floating chat dock (PLAN RC.19, RC-spec §3): where it shows, three windows and heads, Escape, the stored state, live badges,
// presence dots, images, and the thread parts inside a window.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES, type ConversationWire, type MessageWire } from '@shared/chat-api.ts'
import { OverlayHost } from '@/app/OverlayHost'
import { DataProvider, createHttpDataLayer } from '@/data'
import { createRealtime, type SocketLike } from '@/data/realtime'
import { ThemeProvider } from '@/design/theme'
import { isolate } from '@/lib/bidi'
import { PATHS, data, empty, failure, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { readUiPrefs } from '@/data/ui-prefs'
import { useOpenChat } from '@/features/messages/openChat'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { ME_USER, OMAR, PRIYA, YAEL, directWith, groupOf, minutesAgo, mountWith, person, resetViewport, setViewport, wireMessage } from '@/test/thread-test-kit'
import { ChatDock } from './ChatDock'
import { MessagesPopover } from './DockListPopover'
import { dockStore } from './dock-state'

const DANA = person('u5', 'dana', 'Dana Levi')
const PEOPLE = [OMAR, YAEL, PRIYA, DANA]

const DIRECT = `*${new URL(CHAT_ROUTES.direct('u2'), 'http://x').pathname}`
let conversations: Record<string, ConversationWire>
let messages: Record<string, MessageWire[]>
let unread: number
let online: string[]
let seen: Seen[]

/** The live socket of a test: frames go in by hand, as the server would send them. */
class FakeSocket implements SocketLike {
  onopen: SocketLike['onopen'] = null
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  onerror: SocketLike['onerror'] = null
  send() {}
  close() {}
  frame(value: unknown) {
    act(() => this.onmessage?.({ data: JSON.stringify(value) }))
  }
}
let sockets: FakeSocket[]

// The tests' own answers come before the session defaults: the first handler that matches wins.
const handlers = () => [
  http.get(`*${CHAT_ROUTES.unread()}`, () => data({ count: unread })),
  ...sessionHandlers(),
  http.get(`*${PATHS.users}`, () => data([ME_USER, ...PEOPLE] as never)),
  http.get(`*${PATHS.userFriends}`, () => data([] as never)),
  http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online })),
  http.get(DIRECT, () => data(null as never)),
  http.get(`*${CHAT_ROUTES.conversations()}`, () => data({ items: Object.values(conversations) } as never)),
  http.get(`*${PATHS.chatConversation}`, ({ params }) => (conversations[String(params.id)] ? data(conversations[String(params.id)] as never) : failure(404, 'not_found'))),
  http.get(`*${PATHS.chatMessages}`, ({ params }) => data({ items: messages[String(params.id)] ?? [], hasMore: false } as never)),
  http.put(`*${PATHS.chatRead}`, () => empty()),
  http.get(`*${PATHS.userByHandle}`, ({ params }) => {
    const found = PEOPLE.find((p) => p.handle === params.handle)
    return found ? data(found as never) : failure(404, 'not_found')
  }),
  http.get(`*${PATHS.user}`, ({ params }) => data((PEOPLE.find((p) => p.id === params.id) ?? OMAR) as never)),
  http.get(`*${PATHS.friendState}`, () => data({ state: 'friends' } as never)),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  // The dock and the viewer are lazy chunks: load them once, so no test waits on a cold import.
  await Promise.all([import('./Dock'), import('@/features/media/ImageViewer')])
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
  dockStore.reload()
  dockStore.bind('me')
  sockets = []
  unread = 0
  online = []
  conversations = {
    c1: directWith(OMAR, { id: 'c1' }),
    c2: directWith(YAEL, { id: 'c2' }),
    c3: groupOf('Project X', [PRIYA, DANA], { id: 'c3' }),
    c4: directWith(PRIYA, { id: 'c4' }),
    c5: directWith(DANA, { id: 'c5' }),
  }
  messages = {}
  server.use(...handlers())
  seen = record()
  Element.prototype.scrollIntoView = () => {}
  setViewport(1280)
})
afterEach(async () => {
  server.resetHandlers()
  server.events.removeAllListeners()
  resetViewport()
  await initI18n('en')
})

/** A button that opens a chat the way a Message button does (`useOpenChat`). */
function Opener({ id = 'c1' }: { id?: string }) {
  const open = useOpenChat()
  return <button onClick={() => open({ conversationId: id })}>open chat</button>
}

let layer: ReturnType<typeof createHttpDataLayer>
const mount = (path = '/people', { overlayHost = true }: { overlayHost?: boolean } = {}) =>
  mountWith(
    <>
      <MessagesPopover />
      <Opener />
      <ChatDock />
      {overlayHost ? <OverlayHost /> : null}
    </>,
    path,
    '*',
    (queryClient) => (layer = createHttpDataLayer({ queryClient })),
  )
/** Like `mount`, with a live socket that the test feeds (`sockets[0].frame(...)`). */
function mountLive(path = '/people') {
  const queryClient = new QueryClient()
  const realtime = createRealtime({
    queryClient,
    url: 'ws://localhost/api/ws',
    me: 'me',
    socket: () => {
      const socket = new FakeSocket()
      sockets.push(socket)
      return socket
    },
  })
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <>
            <MessagesPopover />
            <ChatDock />
            <OverlayHost />
          </>
        ),
      },
    ],
    { initialEntries: [path] },
  )
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })} realtime={realtime}>
        <ThemeProvider>
          <RouterProvider router={router} />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  realtime.start()
  act(() => sockets[0]!.onopen?.({}))
  return { queryClient, router, realtime, ...utils }
}
const windows = () => screen.queryAllByRole('dialog').filter((d) => d.matches('[data-slot="dock-window"]'))
const heads = () => document.querySelectorAll<HTMLElement>('[data-slot="chat-head"]')
const dockEl = () => document.querySelector<HTMLElement>('[data-slot="chat-dock"]')
const navMessages = () => document.querySelector<HTMLElement>('[data-slot="nav-messages"]')
/** What is stored for the dock, without the account. */
const stored = () => {
  const dock = readUiPrefs().dock
  return dock && { open: dock.open, minimized: dock.minimized }
}

describe('where the dock shows', () => {
  it('is one labelled region even while it holds no window and no head, and the same element when a window comes', async () => {
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    const before = dockEl()
    expect(screen.getByRole('complementary', { name: en.dock.label })).toBe(before)
    act(() => dockStore.open('c1'))
    await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(dockEl()).toBe(before)
  })

  it('is a labelled region along the bottom at the inline-end, from 1120 px', async () => {
    dockStore.open('c1')
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    expect(dockEl()).toBe(screen.getByRole('complementary', { name: en.dock.label }))
    expect(dockEl()!.className).toMatch(/\bpe-4\b/)
    expect(dockEl()!.className).not.toMatch(/\b(left|right|pr|pl)-/)
  })

  it('is not there at 1119 px, even with windows stored; at 1120 px the same state shows', async () => {
    dockStore.open('c1')
    setViewport(1119)
    const first = mount()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(dockEl()).toBeNull()
    expect(windows()).toHaveLength(0)
    expect(seen.some((s) => s.path.includes('/conversations') && !s.path.endsWith('/unread'))).toBe(false)
    first.unmount()
    setViewport(1120)
    mount()
    expect(await screen.findByRole('dialog', { name: 'Omar Haddad' })).toBeInTheDocument()
  })

  it.each(['/messages', '/messages/x', '/messages/to/omar'])('is hidden on %s, where the page already shows the chats, and shows off it', async (path) => {
    dockStore.open('c1')
    const { router } = mount(path)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(dockEl()).toBeNull()
    expect(windows()).toHaveLength(0)
    await act(() => router.navigate('/people'))
    expect(await screen.findByRole('dialog', { name: 'Omar Haddad' })).toBeInTheDocument()
  })

  it('shows nothing of a dock stored for another account, and the stored one of this account', async () => {
    localStorage.setItem('pp.ui', JSON.stringify({ dock: { user: 'somebody-else', open: ['c1'], minimized: [] } }))
    dockStore.reload()
    const first = mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(windows()).toHaveLength(0)
    expect(heads()).toHaveLength(0)
    first.unmount()
    localStorage.setItem('pp.ui', JSON.stringify({ dock: { user: 'me', open: ['c1'], minimized: [] } }))
    dockStore.reload()
    mount()
    expect(await screen.findByRole('dialog', { name: 'Omar Haddad' })).toBeInTheDocument()
  })

  it('is cleared when the session ends (sign-out or a 401): the next person starts with an empty dock', async () => {
    dockStore.open('c1')
    mount()
    await screen.findByRole('dialog', { name: 'Omar Haddad' })
    act(() => (layer.session as unknown as { expire(): void }).expire())
    await waitFor(() => expect(windows()).toHaveLength(0))
    expect(readUiPrefs().dock).toBeUndefined()
    dockStore.reload()
    dockStore.bind('another')
    expect(dockStore.get().dock).toEqual({ open: [], minimized: [] })
  })

  it('keeps the page, the toasts and the install banner clear of it with --dock-clearance', async () => {
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    expect(document.documentElement.style.getPropertyValue('--dock-clearance')).toBe('88px')
    act(() => dockStore.open('c1'))
    await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(document.documentElement.style.getPropertyValue('--dock-clearance')).toBe('440px')
    act(() => dockStore.minimize('c1'))
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--dock-clearance')).toBe('144px'))
  })
})

describe('a chat window', () => {
  it('is a non-modal dialog labelled by the conversation name, with Minimize, Open full page and Close', async () => {
    dockStore.open('c1')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(dialog).toHaveAttribute('aria-modal', 'false')
    expect(dialog.className).toMatch(/w-\[328px\]/)
    expect(dialog.className).toMatch(/h-\[440px\]/)
    expect(within(dialog).getByRole('button', { name: en.dock.minimize })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: en.dock.openFull })).toHaveAttribute('href', '/messages/c1')
    expect(within(dialog).getByRole('button', { name: en.dock.close })).toBeInTheDocument()
  })

  it('has 44 px controls in its header (a 34 px box with a larger hit area would overlap its neighbours at 4 px apart)', async () => {
    dockStore.open('c1')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    for (const control of [
      within(dialog).getByRole('button', { name: en.dock.minimize }),
      within(dialog).getByRole('link', { name: en.dock.openFull }),
      within(dialog).getByRole('button', { name: en.dock.close }),
    ]) {
      expect(control.className).toMatch(/\bsize-11\b/)
    }
  })

  it('shows the thread parts: messages, typing area and the box', async () => {
    messages.c1 = [wireMessage({ id: 'm001', body: 'hello from Omar' })]
    dockStore.open('c1')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(await within(dialog).findByText('hello from Omar')).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: en.chat.composer.label })).toBeInTheDocument()
    expect(within(dialog).queryAllByRole('heading')).toHaveLength(0)
  })

  it('moves the focus into the window that was just opened (into its box), and holds nobody there', async () => {
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    act(() => dockStore.open('c1'))
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
    // Tab leaves the window: it holds no focus.
    for (let n = 0; n < 40 && dialog.contains(document.activeElement); n++) await userEvent.tab()
    expect(dialog.contains(document.activeElement)).toBe(false)
  })

  it('does not take the focus for a window that was only restored (a reload)', async () => {
    // As after a reload: the stored state is there, and nobody asked for a window.
    localStorage.setItem('pp.ui', JSON.stringify({ dock: { user: 'me', open: ['c1'], minimized: [] } }))
    dockStore.reload()
    document.body.focus()
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await within(dialog).findByRole('combobox', { name: en.chat.composer.label })
    expect(dialog.contains(document.activeElement)).toBe(false)
  })

  it('Escape minimizes it to a head, and the focus leaves the window for the head', async () => {
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    act(() => dockStore.open('c1'))
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    const box = await within(dialog).findByRole('combobox', { name: en.chat.composer.label })
    await waitFor(() => expect(document.activeElement).toBe(box))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(windows()).toHaveLength(0))
    expect(dialog.isConnected).toBe(false)
    expect(heads()).toHaveLength(1)
    expect(document.activeElement).toBe(heads()[0])
    expect(stored()).toEqual({ open: ['c1'], minimized: ['c1'] })
  })

  it('leaves Escape to the mention picker that is open in the box', async () => {
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    act(() => dockStore.open('c3'))
    const dialog = await screen.findByRole('dialog', { name: 'Project X' })
    const box = await within(dialog).findByRole('combobox', { name: en.chat.composer.label })
    await userEvent.click(box)
    await userEvent.type(box, '@pr')
    await screen.findByRole('listbox')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(windows()).toHaveLength(1)
  })

  it('Minimize and Close buttons work; Open full page closes the window and goes to the thread', async () => {
    dockStore.open('c1')
    dockStore.open('c2')
    const { router } = mount()
    const first = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await userEvent.click(within(first).getByRole('button', { name: en.dock.minimize }))
    await waitFor(() => expect(windows()).toHaveLength(1))
    expect(heads()).toHaveLength(1)
    const second = screen.getByRole('dialog', { name: 'יעל כהן' })
    await userEvent.click(within(second).getByRole('button', { name: en.dock.close }))
    await waitFor(() => expect(windows()).toHaveLength(0))
    expect(stored()).toEqual({ open: ['c1'], minimized: ['c1'] })
    await userEvent.click(heads()[0]!)
    const back = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await userEvent.click(within(back).getByRole('link', { name: en.dock.openFull }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
    expect(stored()).toEqual({ open: [], minimized: [] })
  })

  it('adds no history entries when it opens, minimizes or closes', async () => {
    const { router } = mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    const key = router.state.location.key
    act(() => dockStore.open('c1'))
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await userEvent.click(within(dialog).getByRole('button', { name: en.dock.minimize }))
    await userEvent.click(heads()[0]!)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.dock.close }))
    expect(router.state.location.key).toBe(key)
    expect(router.state.historyAction).toBe('POP')
  })

  it('closes itself when the conversation is not the person\'s (an id left from another account)', async () => {
    dockStore.open('gone')
    mount()
    await waitFor(() => expect(stored()).toEqual({ open: [], minimized: [] }))
    expect(windows()).toHaveLength(0)
  })

  it('shows the group name and its member count, and a read-only footer in place of the box', async () => {
    conversations.c3 = groupOf('Project X', [PRIYA, DANA], { id: 'c3', readOnly: 'left' })
    dockStore.open('c3')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Project X' })
    expect(await within(dialog).findByText('3 members')).toBeInTheDocument()
    expect(await within(dialog).findByText(en.chat.readOnly.left)).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox')).toBeNull()
  })

  it('shows a retry when the conversation fails to load', async () => {
    server.use(http.get(`*${PATHS.chatConversation}`, () => failure(500, 'server')))
    dockStore.open('c1')
    mount()
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByRole('button', { name: en.states.retry })).toBeInTheDocument()
  })

  it('has Hebrew names for its buttons and lays out at the inline-end', async () => {
    await initI18n('he')
    dockStore.open('c1')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(within(dialog).getByRole('button', { name: he.dock.minimize })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: he.dock.openFull })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: he.dock.close })).toBeInTheDocument()
    expect(navMessages()).toHaveAccessibleName(he.nav.messages)
  })
})

describe('windows and heads', () => {
  it('opening four chats leaves three windows and one head (the oldest)', async () => {
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    act(() => {
      for (const id of ['c1', 'c2', 'c3', 'c4']) dockStore.open(id)
    })
    await waitFor(() => expect(windows()).toHaveLength(3))
    expect(heads()).toHaveLength(1)
    expect(heads()[0]).toHaveAccessibleName(`Open chat with ${isolate('Omar Haddad')}`)
    expect(screen.queryByRole('dialog', { name: 'Omar Haddad' })).toBeNull()
    expect(await screen.findByRole('dialog', { name: 'Project X' })).toBeInTheDocument()
  })

  it('survives a reload: the same three windows and head come back from the device storage', async () => {
    const first = mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    act(() => {
      for (const id of ['c1', 'c2', 'c3', 'c4']) dockStore.open(id)
    })
    await waitFor(() => expect(windows()).toHaveLength(3))
    expect(JSON.parse(localStorage.getItem('pp.ui')!).dock).toEqual({ user: 'me', open: ['c1', 'c2', 'c3', 'c4'], minimized: ['c1'] })
    first.unmount()
    mount()
    await waitFor(() => expect(windows()).toHaveLength(3))
    expect(heads()).toHaveLength(1)
    expect(await screen.findByRole('dialog', { name: 'Project X' })).toBeInTheDocument()
  })

  it('a head opens its window again and the oldest window collapses', async () => {
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    act(() => {
      for (const id of ['c1', 'c2', 'c3', 'c4']) dockStore.open(id)
    })
    await waitFor(() => expect(heads()).toHaveLength(1))
    await userEvent.click(heads()[0]!)
    await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'יעל כהן' })).toBeNull())
    expect(heads()[0]).toHaveAccessibleName(/Open chat with .*יעל כהן/)
  })

  it('shows the unread count on a head, not for a muted chat, and a presence dot on a friend who is online', async () => {
    conversations.c1 = directWith(OMAR, { id: 'c1', unread: 3 })
    conversations.c2 = directWith(YAEL, { id: 'c2', unread: 4, muted: true })
    online = ['u2']
    for (const id of ['c1', 'c2']) {
      dockStore.open(id)
      dockStore.minimize(id)
    }
    mount()
    await waitFor(() => expect(heads()).toHaveLength(2))
    const [omar, yael] = [...heads()]
    await waitFor(() => expect(omar!.querySelector('[data-slot="presence-dot"]')).not.toBeNull())
    expect(omar).toHaveAccessibleDescription('3 unread messages. Online')
    expect(omar!.textContent).toContain('3')
    expect(yael!.querySelector('[data-slot="presence-dot"]')).toBeNull()
    expect(yael!.querySelector('[data-slot="badge"]')).toBeNull()
    expect(yael).toHaveAccessibleDescription('4 unread messages. Muted')
  })

  it('shows a presence dot on the window of a friend who is online', async () => {
    online = ['u2']
    dockStore.open('c1')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await waitFor(() => expect(dialog.querySelector('[data-slot="presence-dot"]')).not.toBeNull())
    expect(within(dialog).getByText(en.messages.online, { selector: 'p' })).toBeInTheDocument()
  })

  it('a group head has the two faces and no presence dot', async () => {
    dockStore.open('c3')
    dockStore.minimize('c3')
    mount()
    await waitFor(() => expect(heads()).toHaveLength(1))
    expect(heads()[0]!.querySelectorAll('[data-slot="presence-dot"]')).toHaveLength(0)
  })
})

describe('live updates', () => {
  it('a message for a chat that is not open changes only the badge: no window pops up', async () => {
    mountLive()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    expect(navMessages()).toHaveAccessibleName(en.nav.messages)
    unread = 1
    conversations.c2 = directWith(YAEL, { id: 'c2', unread: 1 })
    messages.c2 = [wireMessage({ id: 'm9', conversationId: 'c2', authorId: 'u3' })]
    sockets[0]!.frame({ t: 'message.new', message: messages.c2[0] })
    await waitFor(() => expect(navMessages()).toHaveAccessibleName('Messages, 1 unread conversation'))
    expect(windows()).toHaveLength(0)
    expect(heads()).toHaveLength(0)
    expect(stored()).toBeUndefined()
  })

  it('a message for a head updates its badge and leaves the windows alone', async () => {
    dockStore.open('c2')
    dockStore.minimize('c2')
    dockStore.open('c1')
    mountLive()
    await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await waitFor(() => expect(heads()).toHaveLength(1))
    expect(heads()[0]!.textContent).not.toMatch(/\d/)
    unread = 1
    conversations.c2 = directWith(YAEL, { id: 'c2', unread: 2 })
    sockets[0]!.frame({ t: 'message.new', message: wireMessage({ id: 'm9', conversationId: 'c2', authorId: 'u3' }) })
    await waitFor(() => expect(heads()[0]!.textContent).toContain('2'))
    expect(windows()).toHaveLength(1)
    expect(stored()).toEqual({ open: ['c2', 'c1'], minimized: ['c2'] })
  })
})

describe('the Messages item and its list', () => {
  it('opens a compact list of the conversations; choosing a row opens its window', async () => {
    conversations.c2 = directWith(YAEL, { id: 'c2', unread: 1, preview: { key: 'chat.preview.text', text: 'שלום לך' } })
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    await userEvent.click(navMessages()!)
    const list = await screen.findByRole('list', { name: en.dock.listTitle })
    expect(within(list).getAllByRole('button')).toHaveLength(5)
    expect(screen.getByRole('link', { name: en.dock.seeAll })).toHaveAttribute('href', '/messages')
    await userEvent.click(within(list).getByRole('button', { name: /יעל כהן/ }))
    const dialog = await screen.findByRole('dialog', { name: 'יעל כהן' })
    await waitFor(() => expect(screen.queryByRole('list', { name: en.dock.listTitle })).toBeNull())
    // The closing popover does not pull the focus back to its trigger: it stays in the new window.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
  })

  it('opens with Enter and puts the focus inside the list; Escape closes it and gives the focus back to the item', async () => {
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    const user = userEvent.setup()
    navMessages()!.focus()
    await user.keyboard('{Enter}')
    const list = await screen.findByRole('list', { name: en.dock.listTitle })
    const popup = list.closest('[data-slot="popover-content"]') as HTMLElement
    await waitFor(() => expect(popup.contains(document.activeElement)).toBe(true))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('list', { name: en.dock.listTitle })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(navMessages()))
  })

  it('names the unread conversations on the button', async () => {
    unread = 2
    mount()
    await waitFor(() => expect(navMessages()).toHaveAccessibleName('Messages, 2 unread conversations'))
  })

  it('says when there are no chats yet', async () => {
    conversations = {}
    mount()
    await waitFor(() => expect(dockEl()).not.toBeNull())
    await userEvent.click(navMessages()!)
    expect(await screen.findByText(en.dock.empty)).toBeInTheDocument()
  })
})

describe('reading and images in a window', () => {
  const reads = () => seen.filter((s) => s.method === 'PUT' && s.path.endsWith('/read'))

  it('marks the newest message read while the window is open, the document visible and the focus inside the window', async () => {
    // jsdom answers `hasFocus()` from the focused element; a browser tab that has the focus says true.
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    messages.c1 = [wireMessage({ id: 'm001', body: 'hello' })]
    dockStore.open('c1')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await screen.findByText('hello')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(reads()).toHaveLength(0)
    await userEvent.click(await within(dialog).findByRole('combobox', { name: en.chat.composer.label }))
    await waitFor(() => expect(reads()).toHaveLength(1))
    focus.mockRestore()
    expect(reads()[0]!.path).toContain('/conversations/c1/read')
  })

  it('does not mark a minimized chat read', async () => {
    messages.c1 = [wireMessage({ id: 'm001', body: 'hello' })]
    dockStore.open('c1')
    dockStore.minimize('c1')
    mount()
    await waitFor(() => expect(heads()).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(reads()).toHaveLength(0)
    expect(seen.some((s) => s.path.endsWith('/conversations/c1/messages'))).toBe(false)
  })

  it('does not mark it read while the window has no focus', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    messages.c1 = [wireMessage({ id: 'm001', body: 'hello' })]
    dockStore.open('c1')
    mount()
    await screen.findByText('hello')
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(reads()).toHaveLength(0)
    focus.mockRestore()
  })

  it('with three windows restored, none is read until one of them has the focus (RC-spec §4)', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    messages.c1 = [wireMessage({ id: 'm001', conversationId: 'c1', body: 'from Omar' })]
    messages.c2 = [wireMessage({ id: 'm002', conversationId: 'c2', authorId: 'u3', body: 'from Yael' })]
    messages.c3 = [wireMessage({ id: 'm003', conversationId: 'c3', authorId: 'u4', body: 'from Priya' })]
    localStorage.setItem('pp.ui', JSON.stringify({ dock: { user: 'me', open: ['c1', 'c2', 'c3'], minimized: [] } }))
    dockStore.reload()
    mount()
    await screen.findByText('from Omar')
    await screen.findByText('from Yael')
    await screen.findByText('from Priya')
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(reads()).toHaveLength(0)
    const second = screen.getByRole('dialog', { name: 'יעל כהן' })
    await userEvent.click(await within(second).findByRole('combobox', { name: en.chat.composer.label }))
    await waitFor(() => expect(reads()).toHaveLength(1))
    expect(reads()[0]!.path).toContain('/conversations/c2/read')
    focus.mockRestore()
  })

  it('opens an image in the viewer, carrying the conversation, though the page is not the thread', async () => {
    messages.c1 = [wireMessage({ id: 'm001', images: [{ mediaId: 'a', width: 40, height: 30, mime: 'image/webp' }] })]
    dockStore.open('c1')
    const { router } = mount('/people')
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await userEvent.click(await within(dialog).findByRole('button', { name: /Image 1 of 1/ }))
    await waitFor(() => expect(router.state.location.search).toBe('?view=image&msg=m001&conv=c1&i=0'))
    const viewer = await screen.findByRole('dialog', { name: en.media.viewer.title })
    expect(await within(viewer).findByAltText('Image 1 of 1, by Omar Haddad')).toBeInTheDocument()
    expect(within(viewer).queryByRole('alert')).toBeNull()
  })
})

describe('a friend\'s unsent thread in a window', () => {
  it('shows the friend\'s name and the box, and no conversation is read', async () => {
    dockStore.open('to:omar')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(await within(dialog).findByRole('combobox', { name: en.chat.composer.label })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: en.dock.openFull })).toHaveAttribute('href', '/messages/to/omar')
  })

  it('becomes the conversation\'s window after the first send, with the cursor in its box', async () => {
    let made = false
    server.use(
      http.get(DIRECT, () => data((made ? conversations.c1 : null) as never)),
      http.post(`*${CHAT_ROUTES.directMessages()}`, () => {
        made = true
        const message = wireMessage({ id: 'm001', authorId: 'me', body: 'hi Omar' })
        messages.c1 = [message]
        return data({ conversationId: 'c1', message } as never)
      }),
    )
    dockStore.open('to:omar')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    const box = await within(dialog).findByRole('combobox', { name: en.chat.composer.label })
    await userEvent.type(box, 'hi Omar')
    await userEvent.click(within(dialog).getByRole('button', { name: en.chat.composer.send }))
    await waitFor(() => expect(stored()?.open).toEqual(['c1']))
    const next = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(next).toHaveAttribute('data-chat', 'c1')
    expect(await within(next).findByText('hi Omar')).toBeInTheDocument()
    await waitFor(() => expect(next.contains(document.activeElement)).toBe(true))
  })

  it('keeps the friend and the box when the device goes offline (a first message can be queued)', async () => {
    dockStore.open('to:omar')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await within(dialog).findByRole('combobox', { name: en.chat.composer.label })
    try {
      act(() => onlineManager.setOnline(false))
      await waitFor(() => expect(onlineManager.isOnline()).toBe(false))
      expect(screen.getByRole('dialog', { name: 'Omar Haddad' })).toBe(dialog)
      expect(within(dialog).getByRole('combobox', { name: en.chat.composer.label })).toBeInTheDocument()
      expect(within(dialog).queryByText(en.states.offline)).toBeNull()
    } finally {
      act(() => onlineManager.setOnline(true))
    }
  })

  it('still says it is offline when the conversation lookup was never answered online', async () => {
    server.use(http.get(DIRECT, async () => (await delay('infinite'), data(null))))
    dockStore.open('to:omar')
    mount()
    await screen.findByRole('dialog', { name: 'Omar Haddad' })
    try {
      act(() => onlineManager.setOnline(false))
      const dialog = screen.getByRole('dialog', { name: 'Omar Haddad' })
      expect(await within(dialog).findByText(en.states.offline)).toBeInTheDocument()
      expect(within(dialog).queryByRole('combobox', { name: en.chat.composer.label })).toBeNull()
    } finally {
      act(() => onlineManager.setOnline(true))
    }
  })

  it('closes when the handle is nobody', async () => {
    dockStore.open('to:nobody')
    mount()
    await waitFor(() => expect(stored()?.open).toEqual([]))
  })
})

describe('focus after Close, and keys from menus', () => {
  it('Close hands the focus to the newest window left (its frame)', async () => {
    dockStore.open('c1')
    dockStore.open('c2')
    mount()
    const second = await screen.findByRole('dialog', { name: 'יעל כהן' })
    await userEvent.click(within(second).getByRole('button', { name: en.dock.close }))
    const first = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await waitFor(() => expect(document.activeElement).toBe(first))
  })

  it('Close hands the focus to the newest head when no window is left', async () => {
    dockStore.open('c1')
    dockStore.minimize('c1')
    dockStore.open('c2')
    mount()
    const only = await screen.findByRole('dialog', { name: 'יעל כהן' })
    await userEvent.click(within(only).getByRole('button', { name: en.dock.close }))
    await waitFor(() => expect(document.activeElement).toBe(heads()[0]))
  })

  it('Close of the last chat puts the focus on the chat bubble', async () => {
    dockStore.open('c1')
    mount()
    const only = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await userEvent.click(within(only).getByRole('button', { name: en.dock.close }))
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-slot="chat-bubble"]')))
  })

  it('Escape in the message menu or the delete dialog (both rendered outside the window) does not minimize it', async () => {
    messages.c1 = [wireMessage({ id: 'm001', authorId: 'me', body: 'mine', createdAt: minutesAgo(2) })]
    dockStore.open('c1')
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await userEvent.click(await within(dialog).findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.delete }))
    const confirm = await screen.findByRole('dialog', { name: en.chat.thread.deleteTitle })
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(confirm.isConnected).toBe(false))
    expect(windows()).toHaveLength(1)
    expect(heads()).toHaveLength(0)
    await userEvent.click(within(dialog).getByRole('button', { name: en.chat.thread.options }))
    await screen.findByRole('menu')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(windows()).toHaveLength(1)
  })
})

describe('the Message button path (useOpenChat)', () => {
  it('closes the dialog that is open, opens the window and moves the focus into it', async () => {
    const { router } = mount('/people?view=live&post=p1', { overlayHost: false })
    await waitFor(() => expect(dockEl()).not.toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'open chat' }))
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await waitFor(() => expect(router.state.location.search).toBe(''))
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
  })
})
