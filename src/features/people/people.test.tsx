import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CHAT_ROUTES } from '@shared/chat-api.ts'
import { DATA_ROUTES } from '@shared/data-api.ts'
import { MAIN_ID } from '@/app/layouts/SkipLink'
import { createHttpDataLayer, DataProvider } from '@/data'
import { data, empty, failure, ME, OTHER, PATHS, presenceDefaults, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { FriendState, User } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { PeoplePage } from './PeoplePage'

const person = (id: string, handle: string, displayName: string, extra: Partial<User> = {}): User => ({
  ...OTHER,
  id,
  handle,
  displayName,
  ...extra,
})
const OMAR = person('u2', 'omar', 'Omar Haddad', { bio: 'Postgres first.', githubUsername: 'pg-wizard' })
const YAEL = person('u3', 'yael', 'יעל כהן', { bio: 'מפתחת בתהליך הכשרה.' })
const PRIYA = person('u4', 'priya', 'Priya Natarajan', { bio: 'Reviews every diff twice.' })
const CHEN = person('u5', 'chen', 'Chen Wei')

let people: User[]
let requests: Array<{ id: string; from: User }>
let friends: Set<string>
let seen: Seen[]

const stateOf = (id: string): FriendState => {
  const request = requests.find((r) => r.from.id === id)
  if (request) return { state: 'incoming', requestId: request.id }
  return { state: friends.has(id) ? 'friends' : 'none' }
}
const incomingWire = () =>
  requests.map((r) => ({
    request: { id: r.id, fromId: r.from.id, toId: ME.id, status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' },
    from: r.from,
  }))

const handlers = () => [
  ...sessionHandlers(),
  ...presenceDefaults(),
  http.get(`*${PATHS.users}`, () => data(people as never)),
  http.get(`*${PATHS.incoming}`, () => data(incomingWire() as never)),
  http.get(`*${PATHS.friendState}`, ({ params }) => data(stateOf(String(params.otherId)) as never)),
  http.post(`*${PATHS.friendAccept}`, ({ params }) => {
    const request = requests.find((r) => r.id === params.id)!
    friends.add(request.from.id)
    requests = requests.filter((r) => r !== request)
    return empty()
  }),
  http.post(`*${PATHS.friendDecline}`, ({ params }) => {
    requests = requests.filter((r) => r.id !== params.id)
    return empty()
  }),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  people = [CHEN, ME, OMAR, PRIYA, YAEL]
  requests = [{ id: 'r1', from: PRIYA }]
  friends = new Set([OMAR.id])
  server.use(...handlers())
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

function open() {
  const queryClient = new QueryClient()
  const router = createMemoryRouter([{ path: '/people', element: <PeoplePage /> }], { initialEntries: ['/people'] })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <main id={MAIN_ID} tabIndex={-1}>
          <RouterProvider router={router} />
        </main>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { queryClient }
}

/** The next poll of the requests. */
const poll = (queryClient: QueryClient) => act(() => queryClient.refetchQueries({ queryKey: ['incoming'] }))

const directory = () => screen.findByRole('list', { name: en.people.directory })
const requestsRegion = () => screen.queryByRole('region', { name: en.people.requests })
const rows = (list: HTMLElement) => within(list).queryAllByRole('listitem')
const names = (list: HTMLElement) => rows(list).map((li) => within(li).getAllByRole('link')[0]!.textContent)
const rowOf = (list: HTMLElement, name: string) => rows(list)[names(list).indexOf(name)]!
const search = () => screen.getByRole('searchbox', { name: en.people.search })
const writes = () => seen.filter((s) => s.method !== 'GET').map((s) => `${s.method} ${s.path}`)

describe('People states (SPEC §6.8)', () => {
  it('shows skeletons while loading, under the one h1', async () => {
    server.use(http.get(`*${PATHS.users}`, () => delay('infinite')))
    open()
    const loading = await screen.findByRole('status', { name: en.people.loading })
    expect(loading.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(1)
    expect(screen.getByRole('heading', { level: 1, name: en.people.title })).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).toBeNull()
  })

  it('offers Retry when the directory cannot be read', async () => {
    server.use(http.get(`*${PATHS.users}`, () => failure(500, 'server')))
    open()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    server.use(...handlers())
    await userEvent.click(retry)
    expect(await directory()).toBeInTheDocument()
  })

  it('keeps the directory when only the requests cannot be read, with Retry for them', async () => {
    server.use(http.get(`*${PATHS.incoming}`, () => failure(500, 'server')))
    open()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    expect(names(await directory())).toContain('Priya Natarajan')
    server.use(...handlers())
    await userEvent.click(retry)
    await waitFor(() => expect(requestsRegion()).toBeInTheDocument())
  })

  it('says it is offline instead of showing what it had', async () => {
    open()
    await directory()
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="offline"]')).not.toBeNull()
  })

  it('shows Pit only for a failed directory, not while loading or with people listed', async () => {
    server.use(http.get(`*${PATHS.users}`, () => delay('infinite')))
    open()
    await screen.findByRole('status', { name: en.people.loading })
    expect(document.querySelector('svg[data-expression]')).toBeNull()
  })

  it('shows the error Pit when the directory cannot be read', async () => {
    server.use(http.get(`*${PATHS.users}`, () => failure(500, 'server')))
    open()
    await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    expect(document.querySelectorAll('svg[data-expression="error"]')).toHaveLength(1)
  })

  it('keeps the directory and shows no Pit when only the requests fail', async () => {
    server.use(http.get(`*${PATHS.incoming}`, () => failure(500, 'server')))
    open()
    await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    await directory()
    expect(document.querySelector('svg[data-expression]')).toBeNull()
  })

  it('says so when nobody else is here', async () => {
    people = [ME]
    requests = []
    open()
    expect(await screen.findByText(en.people.empty)).toBeInTheDocument()
    expect(document.querySelectorAll('svg[data-expression="wave"]')).toHaveLength(1)
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(requestsRegion()).toBeNull()
  })
})

describe('the directory', () => {
  it('lists everyone else with avatar, name link, handle, one-line bio and the friend button', async () => {
    requests = []
    open()
    const list = await directory()
    expect(names(list)).toEqual(['Chen Wei', 'Omar Haddad', 'Priya Natarajan', 'יעל כהן'])
    const omar = rows(list)[1]!
    expect(omar.querySelector('[data-slot="avatar"]')).toHaveClass('size-11')
    expect(within(omar).getByRole('link', { name: 'Omar Haddad' })).toHaveAttribute('href', '/u/omar')
    expect(within(omar).getByText('@omar')).toHaveAttribute('dir', 'ltr')
    expect(within(omar).getByText('Postgres first.')).toHaveClass('truncate')
    expect(within(omar).getByText('Postgres first.')).toHaveAttribute('dir', 'ltr')
    expect(await within(omar).findByRole('button', { name: en.friend.friends })).toBeInTheDocument()
    expect(within(rows(list)[3]!).getByText(YAEL.bio!)).toHaveAttribute('dir', 'rtl')
    expect(screen.getByText('4 people')).toHaveAttribute('role', 'status')
  })

  it('leaves out an account an admin has blocked (SPEC §6.12), in the list and in the count', async () => {
    requests = []
    people = [CHEN, ME, OMAR, PRIYA, person('u6', 'blocked', 'Blocked Person', { blocked: true })]
    open()
    const list = await directory()
    expect(names(list)).toEqual(['Chen Wei', 'Omar Haddad', 'Priya Natarajan'])
    expect(screen.getByText('3 people')).toHaveAttribute('role', 'status')
  })

  it("keeps a row's Add friend neutral, like the cohort rows", async () => {
    requests = []
    open()
    const list = await directory()
    const add = await within(rows(list)[0]!).findByRole('button', { name: en.friend.add })
    expect(add).not.toHaveClass('bg-brand')
    expect(add).toHaveClass('border-line-strong')
  })

  it('has a Message button on a friend’s card only, beside the friend button', async () => {
    requests = []
    open()
    const list = await directory()
    const omar = rowOf(list, 'Omar Haddad')
    const message = await within(omar).findByRole('button', { name: `Message ${isolate('Omar Haddad')}` })
    expect(message).not.toHaveClass('bg-brand')
    expect(message.closest('[data-slot="person-action"]')).toBe(within(omar).getByRole('button', { name: en.friend.friends }).closest('[data-slot="person-action"]'))
    await within(rowOf(list, 'Chen Wei')).findByRole('button', { name: en.friend.add })
    expect(within(rowOf(list, 'Chen Wei')).queryByRole('button', { name: /^Message/ })).toBeNull()
    expect(screen.getAllByRole('button', { name: /^Message/ })).toHaveLength(1)
  })

  it('has its own heading, which names the list, after the requests', async () => {
    open()
    const list = await directory()
    const heading = screen.getByRole('heading', { level: 2, name: en.people.directory })
    expect(list).toHaveAttribute('aria-labelledby', heading.id)
    expect(requestsRegion()!.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(heading.compareDocumentPosition(search()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('says where everyone is, with nothing to search, when all of them are waiting above', async () => {
    people = [ME, PRIYA]
    open()
    expect(await screen.findByText(en.people.allWaiting)).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('list', { name: en.people.directory })).toBeNull()
    expect(requestsRegion()).toBeInTheDocument()
  })

  it('is one centred column of at most 760 px with full-bleed cards on phones', async () => {
    open()
    const list = await directory()
    expect(list.closest('[data-slot="people"]')).toHaveClass('mx-auto', 'max-w-[760px]')
    for (const card of document.querySelectorAll('[data-slot="card"]')) {
      expect(card).toHaveClass('max-sm:-mx-2.5', 'max-sm:rounded-none', 'max-sm:border-x-0')
    }
  })
})

describe('incoming requests', () => {
  it('are at the top, with Accept (primary) and Decline, and not repeated below', async () => {
    open()
    const list = await directory()
    const region = requestsRegion()!
    expect(region.compareDocumentPosition(search()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(region).getByRole('link', { name: 'Priya Natarajan' })).toHaveAttribute('href', '/u/priya')
    expect(await within(region).findByRole('button', { name: en.friend.accept })).toHaveClass('bg-brand')
    expect(within(region).getByRole('button', { name: en.friend.decline })).not.toHaveClass('bg-brand')
    expect(names(list)).not.toContain('Priya Natarajan')
  })

  it('are not there with none waiting', async () => {
    requests = []
    open()
    await directory()
    expect(requestsRegion()).toBeNull()
  })

  it('Accept makes that person a friend; the requests go and focus is not lost', async () => {
    open()
    await directory()
    await userEvent.click(await within(requestsRegion()!).findByRole('button', { name: en.friend.accept }))
    await waitFor(() => expect(requestsRegion()).toBeNull())
    expect(writes()).toEqual([`POST ${DATA_ROUTES.friendRequestAccept('r1')}`])
    const list = await directory()
    const priya = rows(list)[names(list).indexOf('Priya Natarajan')]!
    expect(await within(priya).findByRole('button', { name: en.friend.friends })).toBeInTheDocument()
    await waitFor(() => expect(document.getElementById(MAIN_ID)).toHaveFocus())
  })

  it('one that arrives with the poll has Accept at once, never Add friend', async () => {
    requests = []
    const { queryClient } = open()
    await within(rowOf(await directory(), 'Priya Natarajan')).findByRole('button', { name: en.friend.add })
    // From here the state cannot be read again: what the row shows came with the list.
    server.use(http.get(`*${PATHS.friendState}`, () => delay('infinite')))
    requests = [{ id: 'r1', from: PRIYA }]
    await poll(queryClient)
    const region = await screen.findByRole('region', { name: en.people.requests })
    expect(within(region).getByRole('button', { name: en.friend.accept })).toBeInTheDocument()
    expect(within(region).queryByRole('button', { name: en.friend.add })).toBeNull()
  })

  it('one that is withdrawn moves down with Add friend, never Accept or Decline', async () => {
    const { queryClient } = open()
    await directory()
    await within(requestsRegion()!).findByRole('button', { name: en.friend.accept })
    requests = []
    await poll(queryClient)
    await waitFor(() => expect(requestsRegion()).toBeNull())
    const priya = rowOf(await directory(), 'Priya Natarajan')
    expect(within(priya).getByRole('button', { name: en.friend.add })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.friend.accept })).toBeNull()
    expect(screen.queryByRole('button', { name: en.friend.decline })).toBeNull()
  })

  it('leaves the focus alone when it had already left the section', async () => {
    const { queryClient } = open()
    await directory()
    const accept = await within(requestsRegion()!).findByRole('button', { name: en.friend.accept })
    act(() => accept.focus())
    act(() => search().focus())
    act(() => search().blur())
    requests = []
    await poll(queryClient)
    await waitFor(() => expect(requestsRegion()).toBeNull())
    expect(document.activeElement).toBe(document.body)
  })

  it('with another one still waiting, focus goes to the heading of the requests', async () => {
    requests = [{ id: 'r1', from: PRIYA }, { id: 'r2', from: CHEN }]
    open()
    await directory()
    const priya = rows(within(requestsRegion()!).getByRole('list'))[0]!
    await userEvent.click(await within(priya).findByRole('button', { name: en.friend.decline }))
    await waitFor(() => expect(rows(within(requestsRegion()!).getByRole('list'))).toHaveLength(1))
    expect(writes()).toEqual([`POST ${DATA_ROUTES.friendRequestDecline('r1')}`])
    await waitFor(() => expect(within(requestsRegion()!).getByRole('heading', { level: 2 })).toHaveFocus())
  })
})

describe('search', () => {
  beforeEach(() => {
    requests = []
  })

  it('matches the name whatever the case, and says how many were found', async () => {
    open()
    const list = await directory()
    await userEvent.type(search(), '  hADD ')
    expect(names(list)).toEqual(['Omar Haddad'])
    expect(screen.getByText('1 person')).toHaveAttribute('role', 'status')
    expect(search()).toHaveAttribute('dir', 'auto')
  })

  it('matches a Hebrew name', async () => {
    open()
    const list = await directory()
    await userEvent.type(search(), 'כהן')
    expect(names(list)).toEqual(['יעל כהן'])
  })

  it('matches the GitHub username', async () => {
    open()
    const list = await directory()
    await userEvent.type(search(), 'PG-WIZ')
    expect(names(list)).toEqual(['Omar Haddad'])
    expect(seen.filter((s) => s.path.startsWith(DATA_ROUTES.users()) && s.path.includes('?'))).toEqual([])
  })

  it('says nobody matches, and clearing brings everyone back', async () => {
    open()
    await directory()
    await userEvent.type(search(), 'zzz')
    expect(screen.getByText(en.people.noMatch.replace('{{query}}', isolate('zzz')))).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: en.people.directory })).toBeNull()
    await userEvent.clear(search())
    expect(names(await directory())).toHaveLength(4)
  })

  it('also finds someone whose request is waiting above', async () => {
    requests = [{ id: 'r1', from: PRIYA }]
    open()
    const list = await directory()
    await userEvent.type(search(), 'priya')
    expect(names(list)).toEqual(['Priya Natarajan'])
  })
})

describe('Hebrew', () => {
  it('has the Hebrew labels and the plural for two, with handles left to right', async () => {
    people = [ME, OMAR, YAEL]
    requests = [{ id: 'r1', from: PRIYA }]
    await initI18n('he')
    try {
      open()
      const list = await screen.findByRole('list', { name: he.people.directory })
      expect(screen.getByRole('heading', { level: 1, name: he.people.title })).toBeInTheDocument()
      expect(screen.getByRole('region', { name: he.people.requests })).toBeInTheDocument()
      expect(screen.getByRole('searchbox', { name: he.people.search })).toBeInTheDocument()
      expect(screen.getByText(he.people.count_two)).toBeInTheDocument()
      expect(within(list).getByText('@omar')).toHaveAttribute('dir', 'ltr')
    } finally {
      await initI18n('en')
    }
  })
})

describe('presence dots (RC-spec §4)', () => {
  const dotsOf = (li: HTMLElement) => li.querySelectorAll('[data-slot="presence-dot"]').length

  it('shows the green dot on an online friend, never on a non-friend', async () => {
    // The server's list holds friends only. (You are not in the directory; your own profile is covered in profile.test.)
    server.use(http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: [OMAR.id, ME.id] })))
    open()
    const list = await directory()
    await waitFor(() => expect(dotsOf(rowOf(list, 'Omar Haddad'))).toBe(1))
    expect(within(rowOf(list, 'Omar Haddad')).getByRole('img', { name: en.messages.online })).toBeInTheDocument()
    for (const name of ['Chen Wei', 'יעל כהן']) expect(dotsOf(rowOf(list, name))).toBe(0)
  })

  it('shows no dot while the online list is loading or when it fails', async () => {
    server.use(http.get(`*${CHAT_ROUTES.presence()}`, () => failure(500, 'server')))
    open()
    const list = await directory()
    expect(list.querySelectorAll('[data-slot="presence-dot"]')).toHaveLength(0)
  })
})
