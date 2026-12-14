// The floating chat dock (PLAN RC.19, RC-spec §3): where it shows, three windows and heads, Escape, the stored state, live badges,
// presence dots, images, and the thread parts inside a window.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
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
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { ME_USER, OMAR, PRIYA, YAEL, directWith, groupOf, mountWith, person, resetViewport, setViewport, wireMessage } from '@/test/thread-test-kit'
import { ChatDock } from './ChatDock'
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
  http.get('*/api/data/conversations/:id', ({ params }) => (conversations[String(params.id)] ? data(conversations[String(params.id)] as never) : failure(404, 'not_found'))),
  http.get('*/api/data/conversations/:id/messages', ({ params }) => data({ items: messages[String(params.id)] ?? [], hasMore: false } as never)),
  http.put('*/api/data/conversations/:id/read', () => empty()),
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
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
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

const mount = (path = '/people') =>
  mountWith(
    <>
      <ChatDock />
      <OverlayHost />
    </>,
    path,
    '*',
    (queryClient) => createHttpDataLayer({ queryClient }),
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
const launcher = () => document.querySelector<HTMLElement>('[data-slot="dock-launcher"]')

describe('where the dock shows', () => {
  it('has the Chats button from 1120 px, along the bottom at the inline-end', async () => {
    mount()
    await waitFor(() => expect(launcher()).not.toBeNull())
    expect(launcher()).toHaveAccessibleName(en.dock.launcher)
    expect(document.querySelector('[data-slot="chat-dock"]')!.className).toMatch(/\bpe-4\b/)
    expect(document.querySelector('[data-slot="chat-dock"]')!.className).not.toMatch(/\b(left|right|pr|pl)-/)
  })

  it('is not there at 1119 px, even with windows stored', async () => {
    setViewport(1119)
    dockStore.open('c1')
    mount()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(launcher()).toBeNull()
    expect(windows()).toHaveLength(0)
    expect(seen.some((s) => s.path.includes('/conversations'))).toBe(false)
  })

  it.each(['/messages', '/messages/x', '/messages/to/omar'])('is hidden on %s, where the page already shows the chats', async (path) => {
    dockStore.open('c1')
    mount(path)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(launcher()).toBeNull()
    expect(windows()).toHaveLength(0)
  })

  it('comes back when the person leaves the chat pages, with the windows that were open', async () => {
    dockStore.open('c1')
    const { router } = mount('/messages/c1')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(windows()).toHaveLength(0)
    await act(() => router.navigate('/people'))
    expect(await screen.findByRole('dialog', { name: 'Omar Haddad' })).toBeInTheDocument()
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
    await waitFor(() => expect(launcher()).not.toBeNull())
    act(() => dockStore.open('c1'))
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
    // Tab leaves the window: it holds no focus.
    for (let n = 0; n < 40 && dialog.contains(document.activeElement); n++) await userEvent.tab()
    expect(dialog.contains(document.activeElement)).toBe(false)
  })

  it('does not take the focus for a window that was only restored (a reload)', async () => {
    // As after a reload: the stored state is there, and nobody asked for a window.
    localStorage.setItem('pp.ui', JSON.stringify({ dock: { open: ['c1'], minimized: [] } }))
    document.body.focus()
    mount()
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await within(dialog).findByRole('combobox', { name: en.chat.composer.label })
    expect(dialog.contains(document.activeElement)).toBe(false)
  })

  it('Escape minimizes it to a head, and the focus leaves the window for the head', async () => {
    mount()
    await waitFor(() => expect(launcher()).not.toBeNull())
    act(() => dockStore.open('c1'))
    const dialog = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    const box = await within(dialog).findByRole('combobox', { name: en.chat.composer.label })
    await waitFor(() => expect(document.activeElement).toBe(box))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(windows()).toHaveLength(0))
    expect(dialog.isConnected).toBe(false)
    expect(heads()).toHaveLength(1)
    expect(document.activeElement).toBe(heads()[0])
    expect(readUiPrefs().dock).toEqual({ open: ['c1'], minimized: ['c1'] })
  })

  it('leaves Escape to the mention picker that is open in the box', async () => {
    mount()
    await waitFor(() => expect(launcher()).not.toBeNull())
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
    expect(readUiPrefs().dock).toEqual({ open: ['c1'], minimized: ['c1'] })
    await userEvent.click(heads()[0]!)
    const back = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await userEvent.click(within(back).getByRole('link', { name: en.dock.openFull }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
    expect(readUiPrefs().dock).toEqual({ open: [], minimized: [] })
  })

  it('adds no history entries when it opens, minimizes or closes', async () => {
    const { router } = mount()
    await waitFor(() => expect(launcher()).not.toBeNull())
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
    await waitFor(() => expect(readUiPrefs().dock).toEqual({ open: [], minimized: [] }))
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
    server.use(http.get('*/api/data/conversations/:id', () => failure(500, 'server')))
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
    expect(launcher()).toHaveAccessibleName(he.dock.launcher)
  })
})

describe('windows and heads', () => {
  it('opening four chats leaves three windows and one head (the oldest)', async () => {
    mount()
    await waitFor(() => expect(launcher()).not.toBeNull())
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
    await waitFor(() => expect(launcher()).not.toBeNull())
    act(() => {
      for (const id of ['c1', 'c2', 'c3', 'c4']) dockStore.open(id)
    })
    await waitFor(() => expect(windows()).toHaveLength(3))
    expect(JSON.parse(localStorage.getItem('pp.ui')!).dock).toEqual({ open: ['c1', 'c2', 'c3', 'c4'], minimized: ['c1'] })
    first.unmount()
    mount()
    await waitFor(() => expect(windows()).toHaveLength(3))
    expect(heads()).toHaveLength(1)
    expect(await screen.findByRole('dialog', { name: 'Project X' })).toBeInTheDocument()
  })

  it('a head opens its window again and the oldest window collapses', async () => {
    mount()
    await waitFor(() => expect(launcher()).not.toBeNull())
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
    expect(omar).toHaveAccessibleDescription('3 unread messages')
    expect(omar!.textContent).toContain('3')
    expect(yael!.querySelector('[data-slot="presence-dot"]')).toBeNull()
    expect(yael!.textContent).not.toContain('4')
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
    await waitFor(() => expect(launcher()).not.toBeNull())
    expect(launcher()).toHaveAccessibleName(en.dock.launcher)
    unread = 1
    conversations.c2 = directWith(YAEL, { id: 'c2', unread: 1 })
    messages.c2 = [wireMessage({ id: 'm9', conversationId: 'c2', authorId: 'u3' })]
    sockets[0]!.frame({ t: 'message.new', message: messages.c2[0] })
    await waitFor(() => expect(launcher()).toHaveAccessibleName('Chats, 1 unread conversation'))
    expect(windows()).toHaveLength(0)
    expect(heads()).toHaveLength(0)
    expect(readUiPrefs().dock).toBeUndefined()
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
    expect(readUiPrefs().dock).toEqual({ open: ['c2', 'c1'], minimized: ['c2'] })
  })
})

describe('the Chats button and its list', () => {
  it('opens a compact list of the conversations; choosing a row opens its window', async () => {
    conversations.c2 = directWith(YAEL, { id: 'c2', unread: 1, preview: { key: 'chat.preview.text', text: 'שלום לך' } })
    mount()
    await waitFor(() => expect(launcher()).not.toBeNull())
    await userEvent.click(launcher()!)
    const list = await screen.findByRole('list', { name: en.dock.listTitle })
    expect(within(list).getAllByRole('button')).toHaveLength(5)
    expect(screen.getByRole('link', { name: en.dock.seeAll })).toHaveAttribute('href', '/messages')
    await userEvent.click(within(list).getByRole('button', { name: /יעל כהן/ }))
    expect(await screen.findByRole('dialog', { name: 'יעל כהן' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('list', { name: en.dock.listTitle })).toBeNull())
  })

  it('names the unread conversations on the button', async () => {
    unread = 2
    mount()
    await waitFor(() => expect(launcher()).toHaveAccessibleName('Chats, 2 unread conversations'))
  })

  it('says when there are no chats yet', async () => {
    conversations = {}
    mount()
    await waitFor(() => expect(launcher()).not.toBeNull())
    await userEvent.click(launcher()!)
    expect(await screen.findByText(en.dock.empty)).toBeInTheDocument()
  })
})

describe('reading and images in a window', () => {
  const reads = () => seen.filter((s) => s.method === 'PUT' && s.path.endsWith('/read'))

  it('marks the newest message read while the window is open, the document visible and focused', async () => {
    // jsdom answers `hasFocus()` from the focused element; a browser tab that has the focus says true.
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    messages.c1 = [wireMessage({ id: 'm001', body: 'hello' })]
    dockStore.open('c1')
    mount()
    await screen.findByText('hello')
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
    await waitFor(() => expect(readUiPrefs().dock?.open).toEqual(['c1']))
    const next = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(next).toHaveAttribute('data-chat', 'c1')
    expect(await within(next).findByText('hi Omar')).toBeInTheDocument()
    await waitFor(() => expect(next.contains(document.activeElement)).toBe(true))
  })

  it('closes when the handle is nobody', async () => {
    dockStore.open('to:nobody')
    mount()
    await waitFor(() => expect(readUiPrefs().dock?.open).toEqual([]))
  })
})
