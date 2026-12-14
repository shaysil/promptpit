// The conversation list (PLAN RC.14, RC-spec §2): rows, previews, mute, paging, states, and the two panes from 1120 px.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CHAT_ROUTES, type ConversationRowWire } from '@shared/chat-api.ts'
import { ToasterHost } from '@/components/ToasterHost'
import { createHttpDataLayer, DataProvider } from '@/data'
import { OTHER, data, empty, failure, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import type { User } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { MessagesLayout, MessagesPlaceholder } from './MessagesLayout'
import { MessagesPage } from './MessagesPage'

const person = (id: string, handle: string, displayName: string, extra: Partial<User> = {}): User => ({ ...OTHER, id, handle, displayName, ...extra })
const OMAR = person('u2', 'omar', 'Omar Haddad')
const YAEL = person('u3', 'yael', 'יעל כהן', { locale: 'he' })
const PRIYA = person('u4', 'priya', 'Priya Natarajan')

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
const direct = (id: string, other: User, extra: Partial<ConversationRowWire> = {}): ConversationRowWire => ({
  id,
  kind: 'direct',
  other,
  avatars: [other],
  preview: { key: 'chat.preview.text', text: 'hello there' },
  lastMessageAt: at(5),
  unread: 0,
  muted: false,
  ...extra,
})
const group = (id: string, name: string, extra: Partial<ConversationRowWire> = {}): ConversationRowWire => ({
  id,
  kind: 'group',
  name,
  avatars: [OMAR, YAEL],
  preview: { key: 'chat.preview.text', text: 'standup at 10' },
  lastMessageAt: at(60),
  unread: 0,
  muted: false,
  ...extra,
})

let pages: Record<string, { items: ConversationRowWire[]; nextCursor?: string }>
let online: string[]
let seen: Seen[]

const handlers = () => [
  ...sessionHandlers(),
  http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online })),
  http.get(`*${CHAT_ROUTES.conversations()}`, ({ request }) => data((pages[new URL(request.url).searchParams.get('cursor') ?? ''] ?? { items: [] }) as never)),
  http.put(`*${CHAT_ROUTES.mute('c1')}`, () => empty()),
  http.delete(`*${CHAT_ROUTES.mute('c1')}`, () => empty()),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  pages = { '': { items: [] } }
  online = []
  server.use(...handlers())
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  window.matchMedia = original
})

const original = window.matchMedia
function setWidth(px: number) {
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query)
    return { matches: min ? px >= Number(min[1]) : false, media: query, addEventListener: () => {}, removeEventListener: () => {} }
  }) as unknown as typeof window.matchMedia
}

function open(path = '/messages') {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      {
        path: 'messages',
        element: <MessagesLayout />,
        children: [
          { index: true, element: <MessagesPage /> },
          { path: ':conversationId', element: <MessagesPlaceholder /> },
        ],
      },
      { path: '*', element: <p>elsewhere</p> },
    ],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <ToasterHost />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { queryClient, router }
}

const list = () => screen.findByRole('list', { name: en.messages.list })
const rowOf = async (name: string | RegExp) => (await within(await list()).findByRole('link', { name })).closest('li')!
const writes = () => seen.filter((s) => s.method !== 'GET').map((s) => `${s.method} ${s.path}`)

describe('the rows (RC-spec §2)', () => {
  it('shows a person, a group, the preview, a relative time and the one h1', async () => {
    pages[''] = { items: [direct('c1', OMAR, { lastMessageAt: at(5) }), group('c2', 'Project X', { lastMessageAt: at(180) })] }
    setWidth(390)
    open()
    const items = within(await list()).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]!).getByRole('link', { name: 'Omar Haddad' })).toHaveAttribute('href', '/messages/c1')
    expect(items[0]).toHaveTextContent('hello there')
    expect(items[0]).toHaveTextContent('5 min')
    expect(within(items[1]!).getByRole('link', { name: 'Project X' })).toHaveAttribute('href', '/messages/c2')
    expect(items[1]).toHaveTextContent('3 h')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: en.nav.messages })).toBeInTheDocument()
  })

  it('overlaps the first two members for a group, and shows one avatar for a person', async () => {
    pages[''] = { items: [direct('c1', OMAR), group('c2', 'Project X')] }
    setWidth(390)
    open()
    const [one, two] = within(await list()).getAllByRole('listitem')
    expect(one!.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1)
    expect(two!.querySelectorAll('[data-slot="avatar"]')).toHaveLength(2)
  })

  it.each([
    ['text', { key: 'chat.preview.text', text: 'see @omar for it' }, 'see @omar for it'],
    ['photo', { key: 'chat.preview.photo' }, en.chat.preview.photo],
    ['code', { key: 'chat.preview.code' }, en.chat.preview.code],
    ['shared post', { key: 'chat.preview.sharedPost' }, en.chat.preview.sharedPost],
    ['deleted', { key: 'chat.preview.deleted' }, en.chat.preview.deleted],
  ] as const)('shows the %s preview', async (_kind, preview, expected) => {
    pages[''] = { items: [direct('c1', OMAR, { preview })] }
    setWidth(390)
    open()
    expect(await rowOf('Omar Haddad')).toHaveTextContent(expected)
  })

  it.each([
    ['created', { kind: 'created', actorId: 'u2' }, [OMAR], `${isolate('Omar Haddad')} created the group`],
    ['added', { kind: 'added', actorId: 'u2', targetIds: ['u4'] }, [OMAR, PRIYA], `${isolate('Omar Haddad')} added ${isolate('Priya Natarajan')}`],
    ['removed', { kind: 'removed', actorId: 'u2', targetIds: ['u4'] }, [OMAR, PRIYA], `${isolate('Omar Haddad')} removed ${isolate('Priya Natarajan')}`],
    ['left', { kind: 'left', actorId: 'u4' }, [PRIYA], `${isolate('Priya Natarajan')} left`],
    ['renamed', { kind: 'renamed', actorId: 'u2', name: 'Project Y' }, [OMAR], `${isolate('Omar Haddad')} renamed the group to ${isolate('Project Y')}`],
  ] as const)('shows the %s system line with the names', async (_kind, system, users, expected) => {
    pages[''] = { items: [group('c1', 'Project X', { preview: { key: 'chat.preview.system', system: system as never, users: [...users] } })] }
    setWidth(390)
    open()
    expect(await rowOf('Project X')).toHaveTextContent(expected)
  })

  it('names the people by id: a missing actor is an unknown person, several targets are joined as a list', async () => {
    pages[''] = {
      items: [
        group('c1', 'Project X', {
          preview: { key: 'chat.preview.system', system: { kind: 'added', actorId: 'gone', targetIds: ['u4', 'u3', 'u2'] }, users: [PRIYA, YAEL, OMAR] },
        }),
      ],
    }
    setWidth(390)
    open()
    const list = new Intl.ListFormat('en', { type: 'conjunction' }).format([isolate('Priya Natarajan'), isolate('יעל כהן'), isolate('Omar Haddad')])
    expect(await rowOf('Project X')).toHaveTextContent(`${isolate(en.feed.unknownAuthor)} added ${list}`)
  })

  it('takes the direction of a name and of a preview from the letter-counting rule', async () => {
    pages[''] = {
      items: [direct('c1', YAEL, { preview: { key: 'chat.preview.text', text: 'שלום, מה שלומך?' } }), direct('c2', OMAR, { preview: { key: 'chat.preview.text', text: 'hi there' } })],
    }
    setWidth(390)
    open()
    const hebrew = await rowOf('יעל כהן')
    expect(within(hebrew).getByRole('link', { name: 'יעל כהן' })).toHaveAttribute('dir', 'rtl')
    expect(within(hebrew).getByText('שלום, מה שלומך?')).toHaveAttribute('dir', 'rtl')
    const latin = await rowOf('Omar Haddad')
    expect(within(latin).getByText('hi there')).toHaveAttribute('dir', 'ltr')
    expect(document.querySelector('a[dir="auto"], p[dir="auto"]')).toBeNull()
  })

  it('shows unread as bold with a dot, and a muted unread conversation bold with no dot', async () => {
    pages[''] = {
      items: [
        direct('c1', OMAR, { unread: 3 }),
        direct('c2', PRIYA, { unread: 2, muted: true }),
        direct('c3', YAEL, { unread: 0 }),
        direct('c4', person('u5', 'ben', 'Ben Carter'), { unread: 150 }),
      ],
    }
    setWidth(390)
    open()
    const unread = await rowOf('Omar Haddad')
    const dot = unread.querySelector('[data-slot="unread-dot"]')
    expect(dot).toHaveClass('size-2.5', 'bg-brand-mark')
    expect(unread.querySelector('[data-slot="badge"]')).toBeNull()
    expect(within(unread).getByRole('link', { name: 'Omar Haddad' })).toHaveAccessibleDescription(/hello there.*3 unread messages/)
    expect(within(unread).getByRole('link', { name: 'Omar Haddad' })).not.toHaveClass('font-normal')
    expect(within(unread).getByText('hello there')).toHaveClass('font-semibold', 'text-ink')
    expect(within(unread).queryByRole('img', { name: en.messages.muted })).toBeNull()

    const muted = await rowOf('Priya Natarajan')
    expect(muted.querySelector('[data-slot="unread-dot"]')).toBeNull()
    expect(within(muted).getByText('hello there')).toHaveClass('font-semibold', 'text-ink')
    expect(within(muted).getByRole('img', { name: en.messages.muted })).toBeInTheDocument()
    const mutedLink = within(muted).getByRole('link', { name: 'Priya Natarajan' })
    expect(mutedLink).not.toHaveClass('font-normal')
    expect(mutedLink).toHaveAccessibleDescription(/2 unread messages/)
    expect(mutedLink).toHaveAccessibleDescription(new RegExp(en.messages.muted))

    const read = await rowOf('יעל כהן')
    expect(read.querySelector('[data-slot="unread-dot"]')).toBeNull()
    expect(within(read).getByText('hello there')).not.toHaveClass('font-semibold')
    expect(within(read).getByRole('link', { name: 'יעל כהן' })).toHaveClass('font-normal')
    expect(within(read).getByRole('link', { name: 'יעל כהן' })).toHaveAccessibleDescription(/^hello there\s*$/)

    expect(within(await rowOf('Ben Carter')).getByRole('link', { name: 'Ben Carter' })).toHaveAccessibleDescription(/150 unread messages/)
  })

  it('names an online friend in the link description', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    online = [OMAR.id]
    setWidth(390)
    open()
    const link = within(await rowOf('Omar Haddad')).getByRole('link', { name: 'Omar Haddad' })
    await waitFor(() => expect(link).toHaveAccessibleDescription(new RegExp(en.messages.online)))
  })

  it('shows a muted icon on a muted conversation that is read', async () => {
    pages[''] = { items: [direct('c1', OMAR, { muted: true })] }
    setWidth(390)
    open()
    expect(within(await rowOf('Omar Haddad')).getByRole('img', { name: en.messages.muted })).toBeInTheDocument()
  })

  it('shows a presence dot on the rows of friends who are online, and none on groups', async () => {
    pages[''] = { items: [direct('c1', OMAR), direct('c2', PRIYA), group('c3', 'Project X', { online: true })] }
    online = [OMAR.id]
    setWidth(390)
    open()
    const omar = await rowOf('Omar Haddad')
    await waitFor(() => expect(within(omar).getByRole('img', { name: en.messages.online })).toBeInTheDocument())
    expect(within(await rowOf('Priya Natarajan')).queryByRole('img', { name: en.messages.online })).toBeNull()
    expect(within(await rowOf('Project X')).queryByRole('img', { name: en.messages.online })).toBeNull()
  })

  it('uses the row online flag until the presence list is read', async () => {
    pages[''] = { items: [direct('c1', OMAR, { online: true })] }
    server.use(http.get(`*${CHAT_ROUTES.presence()}`, () => delay('infinite')))
    setWidth(390)
    open()
    expect(within(await rowOf('Omar Haddad')).getByRole('img', { name: en.messages.online })).toBeInTheDocument()
  })

  it('keeps the targets at least 44 px: the row link covers the row and the menu is a 44 px button', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    setWidth(390)
    open()
    const row = await rowOf('Omar Haddad')
    expect(within(row).getByRole('link', { name: 'Omar Haddad' }).className).toContain('after:inset-0')
    expect(within(row).getByRole('button', { name: 'Options for Omar Haddad' })).toHaveClass('size-11')
  })
})

describe('mute from the row menu', () => {
  it('mutes a conversation: PUT, then the list is read again', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    setWidth(390)
    open()
    const row = await rowOf('Omar Haddad')
    await userEvent.click(within(row).getByRole('button', { name: 'Options for Omar Haddad' }))
    pages[''] = { items: [direct('c1', OMAR, { muted: true })] }
    await userEvent.click(await screen.findByRole('menuitem', { name: en.messages.mute }))
    await waitFor(() => expect(writes()).toEqual([`PUT ${CHAT_ROUTES.mute('c1')}`]))
    await waitFor(async () => expect(within(await rowOf('Omar Haddad')).getByRole('img', { name: en.messages.muted })).toBeInTheDocument())
  })

  it('offers Unmute on a muted conversation: DELETE', async () => {
    pages[''] = { items: [direct('c1', OMAR, { muted: true, unread: 2 })] }
    setWidth(390)
    open()
    const row = await rowOf('Omar Haddad')
    await userEvent.click(within(row).getByRole('button', { name: 'Options for Omar Haddad' }))
    expect(screen.queryByRole('menuitem', { name: en.messages.mute })).toBeNull()
    await userEvent.click(await screen.findByRole('menuitem', { name: en.messages.unmute }))
    await waitFor(() => expect(writes()).toEqual([`DELETE ${CHAT_ROUTES.mute('c1')}`]))
  })

  it('says so when the change fails, and the row stays as it was', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    server.use(http.put(`*${CHAT_ROUTES.mute('c1')}`, () => failure(500, 'server')))
    setWidth(390)
    open()
    const row = await rowOf('Omar Haddad')
    await userEvent.click(within(row).getByRole('button', { name: 'Options for Omar Haddad' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.messages.mute }))
    expect(await screen.findByText(en.common.actionFailed)).toBeInTheDocument()
    expect(within(await rowOf('Omar Haddad')).queryByRole('img', { name: en.messages.muted })).toBeNull()
  })
})

describe('paging', () => {
  it('loads 20 at a time: Load more reads the next page and goes away at the end', async () => {
    pages[''] = { items: [direct('c1', OMAR), direct('c2', PRIYA)], nextCursor: 'n1' }
    pages['n1'] = { items: [direct('c3', YAEL)] }
    setWidth(390)
    open()
    await list()
    await userEvent.click(await screen.findByRole('button', { name: en.messages.loadMore }))
    expect(await rowOf('יעל כהן')).toBeInTheDocument()
    expect(within(await list()).getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: en.messages.loadMore })).toBeNull()
    expect(seen.filter((s) => s.method === 'GET' && s.path.includes('cursor=n1'))).toHaveLength(1)
  })

  it('has no Load more with one page', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    setWidth(390)
    open()
    await list()
    expect(screen.queryByRole('button', { name: en.messages.loadMore })).toBeNull()
  })
})

describe('a page that fails to load', () => {
  it('says so by Load more, and Load more tries again', async () => {
    pages[''] = { items: [direct('c1', OMAR)], nextCursor: 'n1' }
    let fail = true
    server.use(
      http.get(`*${CHAT_ROUTES.conversations()}`, ({ request }) => {
        if (new URL(request.url).searchParams.get('cursor') === 'n1') return fail ? failure(500, 'server') : data({ items: [direct('c2', PRIYA)] } as never)
        return data(pages[''] as never)
      }),
    )
    setWidth(390)
    open()
    await list()
    await userEvent.click(await screen.findByRole('button', { name: en.messages.loadMore }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.common.actionFailed)
    expect(screen.getByRole('button', { name: en.messages.loadMore })).toBeInTheDocument()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: en.messages.loadMore }))
    expect(await rowOf('Priya Natarajan')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('states', () => {
  it('shows skeletons while loading, under the one h1', async () => {
    server.use(http.get(`*${CHAT_ROUTES.conversations()}`, () => delay('infinite')))
    setWidth(390)
    open()
    const loading = await screen.findByRole('status', { name: en.messages.loading })
    expect(loading.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(1)
    expect(screen.getByRole('heading', { level: 1, name: en.nav.messages })).toBeInTheDocument()
  })

  it('shows the waving Pit, "No messages yet" and a Find friends link to People when there are none', async () => {
    setWidth(390)
    open()
    expect(await screen.findByText(en.messages.empty)).toBeInTheDocument()
    expect(document.querySelector('svg[data-expression="wave"]')).not.toBeNull()
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(screen.getByRole('link', { name: en.messages.findFriends })).toHaveAttribute('href', '/people')
    expect(screen.getByRole('heading', { level: 1, name: en.nav.messages })).toBeInTheDocument()
  })

  it('is offline with Pit and Retry, and reads again on Retry', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    setWidth(390)
    open()
    await list()
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
    expect(document.querySelector('svg[data-expression="offline"]')).not.toBeNull()
    expect(screen.queryByRole('list', { name: en.messages.list })).toBeNull()
    expect(screen.getByRole('button', { name: en.states.retry })).toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    expect(await rowOf('Omar Haddad')).toBeInTheDocument()
  })

  it('shows the error Pit and Retry when the list cannot be read', async () => {
    let fail = true
    server.use(http.get(`*${CHAT_ROUTES.conversations()}`, () => (fail ? failure(500, 'server') : data({ items: [direct('c1', OMAR)] } as never))))
    setWidth(390)
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent(en.states.loadError)
    expect(document.querySelector('svg[data-expression="error"]')).not.toBeNull()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: en.states.retry }))
    expect(await rowOf('Omar Haddad')).toBeInTheDocument()
  })
})

describe('two panes from 1120 px (RC-spec §1)', () => {
  it('shows the list beside "Pick a conversation" at 1280 px, with one h1', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    setWidth(1280)
    open()
    const panes = await screen.findByRole('list', { name: en.messages.list })
    expect(within(panes).getByRole('link', { name: 'Omar Haddad' })).toBeInTheDocument()
    expect(screen.getByText(en.messages.pick)).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(document.querySelector('[data-slot="messages-panes"]')).not.toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: en.messages.list })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot="messages-list-pane"]')).toHaveLength(1)
  })

  it('keeps the list beside an open conversation, with its row current', async () => {
    pages[''] = { items: [direct('c1', OMAR), direct('c2', PRIYA)] }
    setWidth(1280)
    open('/messages/c2')
    const row = await rowOf('Priya Natarajan')
    expect(within(row).getByRole('link', { name: 'Priya Natarajan' })).toHaveAttribute('aria-current', 'page')
    expect(within(await rowOf('Omar Haddad')).getByRole('link', { name: 'Omar Haddad' })).not.toHaveAttribute('aria-current')
    expect(screen.queryByText(en.messages.pick)).toBeNull()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('shows only the list on the index below 1120 px, and only the thread on a conversation', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    setWidth(1000)
    open()
    await list()
    expect(screen.queryByText(en.messages.pick)).toBeNull()
    expect(document.querySelector('[data-slot="messages-panes"]')).toBeNull()
  })

  it('shows no list on a conversation below 1120 px', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    setWidth(1000)
    open('/messages/c1')
    await screen.findByRole('heading', { level: 1, name: en.nav.messages })
    expect(screen.queryByRole('list', { name: en.messages.list })).toBeNull()
  })

  it('opens a conversation from the list and keeps the list', async () => {
    pages[''] = { items: [direct('c1', OMAR)] }
    setWidth(1280)
    const { router } = open()
    await userEvent.click(within(await list()).getByRole('link', { name: 'Omar Haddad' }))
    expect(router.state.location.pathname).toBe('/messages/c1')
    expect(await list()).toBeInTheDocument()
  })
})

describe('Hebrew', () => {
  it('has the Hebrew copy: empty state, mute menu, system line and the plural for two', async () => {
    await initI18n('he')
    try {
      pages[''] = {
        items: [
          group('c1', 'פרויקט', { unread: 2, preview: { key: 'chat.preview.system', system: { kind: 'left', actorId: 'u4' }, users: [PRIYA] } }),
          direct('c2', YAEL, { muted: true, unread: 1 }),
        ],
      }
      setWidth(390)
      open()
      const items = within(await screen.findByRole('list', { name: he.messages.list })).getAllByRole('listitem')
      expect(items[0]).toHaveTextContent(he.chat.system.left.replace('{{actor}}', isolate('Priya Natarajan')))
      expect(items[0]).toHaveTextContent(he.messages.unread_two)
      expect(within(items[1]!).getByRole('img', { name: he.messages.muted })).toBeInTheDocument()
      await userEvent.click(within(items[1]!).getByRole('button', { name: he.messages.options.replace('{{name}}', 'יעל כהן') }))
      expect(await screen.findByRole('menuitem', { name: he.messages.unmute })).toBeInTheDocument()
    } finally {
      await initI18n('en')
    }
  })

  it('sets a system line to the direction of the UI language, even with a Latin name in it', async () => {
    await initI18n('he')
    try {
      pages[''] = { items: [group('c1', 'Project X', { preview: { key: 'chat.preview.system', system: { kind: 'left', actorId: 'u4' }, users: [PRIYA] } })] }
      setWidth(390)
      open()
      const row = (await within(await screen.findByRole('list', { name: he.messages.list })).findByRole('link', { name: 'Project X' })).closest('li')!
      expect(row.querySelector('p')).toHaveAttribute('dir', 'rtl')
    } finally {
      await initI18n('en')
    }
  })

  it('shows the Hebrew empty state', async () => {
    await initI18n('he')
    try {
      setWidth(390)
      open()
      expect(await screen.findByText(he.messages.empty)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: he.messages.findFriends })).toHaveAttribute('href', '/people')
    } finally {
      await initI18n('en')
    }
  })
})

describe('the way to a new group (RC-spec §5)', () => {
  it('links to /messages/new from the list page and from the left pane', async () => {
    setWidth(390)
    const first = open()
    expect(await screen.findByRole('link', { name: en.messages.newGroup })).toHaveAttribute('href', '/messages/new')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    first.router.dispose()
  })

  it('has the link in the left pane at 1280 px too', async () => {
    setWidth(1280)
    open()
    expect(await screen.findByRole('link', { name: en.messages.newGroup })).toHaveAttribute('href', '/messages/new')
  })
})
