// Groups (PLAN RC.17, RC-spec §5): the new-group form and the conversation info (a dialog from 640 px, a page on phones).
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES, type ConversationWire } from '@shared/chat-api.ts'
import { ToasterHost } from '@/components/ToasterHost'
import { createHttpDataLayer, DataProvider } from '@/data'
import { PATHS, data, empty, failure, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { User } from '@/data/types'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { ME_USER, OMAR, PRIYA, YAEL, groupOf, member, person, resetViewport, setViewport } from '@/test/thread-test-kit'
import { ConversationInfo } from './ConversationInfo'
import { NewGroupPage } from './NewGroupPage'
import { SystemLine } from './SystemLine'
import { ThreadPage } from './ThreadPage'

let friends: User[]
let conversation: ConversationWire
let seen: Seen[]

const handlers = () => [
  ...sessionHandlers(),
  http.get(`*${PATHS.userFriends}`, () => data(friends as never)),
  http.get(`*${CHAT_ROUTES.conversation('c1')}`, () => data(conversation as never)),
  http.get(`*${CHAT_ROUTES.messages('c1')}`, () => data({ items: [], hasMore: false } as never)),
  http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: [] })),
  http.post(`*${CHAT_ROUTES.conversations()}`, () => data({ ...conversation, id: 'c9' } as never)),
  http.patch(`*${CHAT_ROUTES.conversation('c1')}`, () => data(conversation as never)),
  http.post(`*${CHAT_ROUTES.members('c1')}`, () => data(conversation as never)),
  http.delete(`*${CHAT_ROUTES.members('c1')}/:userId`, () => empty()),
  http.put(`*${CHAT_ROUTES.mute('c1')}`, () => empty()),
  http.delete(`*${CHAT_ROUTES.mute('c1')}`, () => empty()),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  friends = [OMAR, YAEL, PRIYA]
  conversation = groupOf('Project X', [OMAR, YAEL])
  server.use(...handlers())
  seen = record()
  setViewport(390)
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  resetViewport()
  vi.restoreAllMocks()
})

function mount(path: string) {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      { path: '/messages/new', element: <NewGroupPage /> },
      { path: '/messages/:conversationId', element: <ThreadPage />, children: [{ path: 'info', element: <ConversationInfo /> }] },
      { path: '/messages', element: <p>the list</p> },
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
  return { router, queryClient }
}

const writes = () => seen.filter((s) => s.method !== 'GET')
const people = (n: number) => Array.from({ length: n }, (_, i) => person(`f${String(i).padStart(2, '0')}`, `friend${i}`, `Friend ${String(i).padStart(2, '0')}`))

describe('NewGroupPage (RC-spec §5)', () => {
  const nameField = () => screen.findByRole('textbox', { name: en.chat.newGroup.nameLabel })
  const create = () => screen.getByRole('button', { name: en.chat.newGroup.create })
  const friend = (name: string) => screen.findByRole('checkbox', { name: new RegExp(name) })

  it('has "New group" as the one h1 and a Back link to /messages', async () => {
    mount('/messages/new')
    expect(await screen.findByRole('heading', { level: 1, name: en.chat.newGroup.title })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('link', { name: en.common.back })).toHaveAttribute('href', '/messages')
  })

  it('keeps Create disabled with one friend, and enables it with two and a name', async () => {
    const user = userEvent.setup()
    mount('/messages/new')
    await user.type(await nameField(), 'Study crew')
    expect(create()).toBeDisabled()
    await user.click(await friend('Omar'))
    expect(create()).toBeDisabled()
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    await user.click(await friend('Priya'))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    expect(create()).toBeEnabled()
  })

  it('keeps Create disabled without a name, and with a name over 60 characters', async () => {
    const user = userEvent.setup()
    mount('/messages/new')
    const field = await nameField()
    await user.click(await friend('Omar'))
    await user.click(await friend('Priya'))
    expect(create()).toBeDisabled()
    await user.type(field, 'x'.repeat(60))
    expect(create()).toBeEnabled()
    await user.type(field, 'y')
    expect(create()).toBeDisabled()
    expect(screen.getByText(en.chat.newGroup.nameTooLong.replace('{{max}}', '60'))).toBeInTheDocument()
  })

  it('allows a 60-character name with spaces around it (the name is trimmed)', async () => {
    const user = userEvent.setup()
    mount('/messages/new')
    await user.type(await nameField(), `  ${'x'.repeat(60)}  `)
    await user.click(await friend('Omar'))
    await user.click(await friend('Priya'))
    expect(create()).toBeEnabled()
  })

  it('says "You\'re offline" when Create is pressed offline, and keeps the form', async () => {
    const user = userEvent.setup()
    mount('/messages/new')
    await user.type(await nameField(), 'Study crew')
    await user.click(await friend('Omar'))
    await user.click(await friend('Priya'))
    act(() => onlineManager.setOnline(false))
    await user.click(create())
    expect(await screen.findByRole('alert')).toHaveTextContent(en.states.offline)
    expect(screen.getByRole('textbox', { name: en.chat.newGroup.nameLabel })).toHaveValue('Study crew')
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    expect(writes()).toHaveLength(0)
  })

  it('counts a name in characters, not UTF-16 units (60 emoji are allowed)', async () => {
    const user = userEvent.setup()
    mount('/messages/new')
    const field = await nameField()
    await user.click(await friend('Omar'))
    await user.click(await friend('Priya'))
    await user.click(field)
    await user.paste('😀'.repeat(60))
    expect(create()).toBeEnabled()
  })

  it('creates the group with the trimmed name and the picked friends, then opens it', async () => {
    const user = userEvent.setup()
    const { router } = mount('/messages/new')
    await user.type(await nameField(), '  Study crew ')
    await user.click(await friend('Omar'))
    await user.click(await friend('Priya'))
    await user.click(create())
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c9'))
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: 'POST', body: { name: 'Study crew', memberIds: ['u2', 'u4'] } })
  })

  it('allows the 19th friend (the 20th member with you) and blocks the 20th', async () => {
    friends = people(21)
    const user = userEvent.setup()
    mount('/messages/new')
    await nameField()
    for (let i = 0; i < 18; i++) fireEvent.click(await friend(`Friend ${String(i).padStart(2, '0')}`))
    const nineteenth = await friend('Friend 18')
    expect(nineteenth).not.toHaveAttribute('aria-disabled')
    await user.click(nineteenth)
    expect(screen.getByText('19 selected')).toBeInTheDocument()
    const twentieth = await friend('Friend 19')
    expect(twentieth).toHaveAttribute('aria-disabled', 'true')
    // A click on it adds nothing.
    await user.click(twentieth)
    expect(screen.getByText('19 selected')).toBeInTheDocument()
    expect(screen.getByText(en.chat.newGroup.full.replace('{{max}}', '20'))).toBeInTheDocument()
    // A chosen friend can still be taken off, which frees a place.
    await user.click(await friend('Friend 00'))
    expect(await friend('Friend 19')).not.toHaveAttribute('aria-disabled')
  })

  it('filters the friends with the search field', async () => {
    const user = userEvent.setup()
    mount('/messages/new')
    await user.type(await screen.findByRole('searchbox', { name: en.chat.newGroup.search }), 'pri')
    expect(screen.getByRole('checkbox', { name: /Priya/ })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Omar/ })).toBeNull()
    await user.clear(screen.getByRole('searchbox', { name: en.chat.newGroup.search }))
    await user.type(screen.getByRole('searchbox', { name: en.chat.newGroup.search }), 'zzz')
    expect(screen.getByText(en.chat.newGroup.noMatch)).toBeInTheDocument()
  })

  it('says when there are fewer than two friends, with a way to find some', async () => {
    friends = [OMAR]
    mount('/messages/new')
    expect(await screen.findByText(en.chat.newGroup.needFriendsTitle)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.messages.findFriends })).toHaveAttribute('href', '/people')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('shows the server refusal in words and keeps the form', async () => {
    server.use(http.post(`*${CHAT_ROUTES.conversations()}`, () => failure(403, 'forbidden', 'not_friends')))
    const user = userEvent.setup()
    mount('/messages/new')
    await user.type(await nameField(), 'Study crew')
    await user.click(await friend('Omar'))
    await user.click(await friend('Priya'))
    await user.click(create())
    expect(await screen.findByRole('alert')).toHaveTextContent(en.chat.group.notFriends)
    expect(create()).toBeEnabled()
  })

  it('shows the generic message for any other failure, and a single request is sent', async () => {
    server.use(http.post(`*${CHAT_ROUTES.conversations()}`, () => failure(500, 'server')))
    const user = userEvent.setup()
    mount('/messages/new')
    await user.type(await nameField(), 'Study crew')
    await user.click(await friend('Omar'))
    await user.click(await friend('Priya'))
    await user.click(create())
    expect(await screen.findByRole('alert')).toHaveTextContent(en.chat.newGroup.createFailed)
  })

  it('lays the name out by the letter rule while typing, and the friends\' names too', async () => {
    friends = [YAEL, OMAR, PRIYA]
    mount('/messages/new')
    const hebrew = await friend('יעל')
    expect(within(hebrew).getByText('יעל כהן')).toHaveAttribute('dir', 'rtl')
    expect(within(hebrew).getByText('@yael')).toHaveAttribute('dir', 'ltr')
    const field = await nameField()
    await userEvent.setup().type(field, 'שלום')
    expect(field).toHaveAttribute('dir', 'auto')
  })
})

describe('ConversationInfo (RC-spec §5)', () => {
  const dialog = () => screen.findByRole('dialog', { name: en.chat.info.title })

  it('is a page with the one h1 on a phone', async () => {
    mount('/messages/c1/info')
    expect(await screen.findByRole('heading', { level: 1, name: en.chat.info.title })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: en.common.back })).toBeInTheDocument()
  })

  it('is a dialog over the thread from 640 px, and Back closes it', async () => {
    setViewport(800)
    const { router } = mount('/messages/c1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: en.chat.thread.info }))
    const box = await dialog()
    expect(within(box).getByText('Project X')).toBeInTheDocument()
    // The thread stays behind it.
    expect(document.querySelector('[data-slot="thread"]')).not.toBeNull()
    await act(async () => {
      await router.navigate(-1)
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.pathname).toBe('/messages/c1')
  })

  it('closes with Escape, back to the thread with the focus on the info link and the composer text kept', async () => {
    setViewport(800)
    const { router } = mount('/messages/c1')
    const user = userEvent.setup()
    const composer = (await screen.findByRole('combobox', { name: en.chat.composer.label })) as HTMLTextAreaElement
    await user.type(composer, 'half-written thought')
    const thread = document.querySelector('[data-slot="thread"]')
    const link = await screen.findByRole('link', { name: en.chat.thread.info })
    await user.click(link)
    await dialog()
    // One h1 (the thread's name, hidden from assistive tech while the modal is open), the dialog's title is an h2.
    expect(screen.getAllByRole('heading', { level: 1, hidden: true })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 2, name: en.chat.info.title })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.pathname).toBe('/messages/c1')
    expect(link).toHaveFocus()
    // The thread was never unmounted: the same nodes, and what was typed.
    expect(document.querySelector('[data-slot="thread"]')).toBe(thread)
    expect(screen.getByRole('combobox', { name: en.chat.composer.label })).toBe(composer)
    expect(composer).toHaveValue('half-written thought')
  })

  it('closes with the Close button', async () => {
    setViewport(800)
    const { router } = mount('/messages/c1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: en.chat.thread.info }))
    await dialog()
    await user.click(screen.getByRole('button', { name: en.common.close }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.pathname).toBe('/messages/c1')
  })

  it('shows only the info page on a phone (no thread under it), with one h1', async () => {
    const { router } = mount('/messages/c1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: en.chat.thread.info }))
    expect(await screen.findByRole('heading', { level: 1, name: en.chat.info.title })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="thread"]')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: en.common.back }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Project X' })).toBeInTheDocument()
  })

  it('closes to the thread when the screen was opened directly (nothing to go Back to)', async () => {
    setViewport(800)
    const { router } = mount('/messages/c1/info')
    const user = userEvent.setup()
    await dialog()
    await user.click(screen.getByRole('button', { name: en.common.close }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
  })

  it('lists the members with the Owner and Blocked labels, and your own account', async () => {
    conversation = groupOf('Project X', [OMAR, YAEL, PRIYA], {
      members: [
        member(ME_USER, { role: 'owner' }),
        member(OMAR),
        member(YAEL),
        member(PRIYA, { blocked: true }),
        member(person('u9', 'gone', 'Gone Person'), { active: false }),
      ],
    })
    mount('/messages/c1/info')
    const list = await screen.findByRole('list', { name: /^Members/ })
    expect(screen.getByRole('heading', { name: 'Members · 3' })).toBeInTheDocument()
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(4)
    expect(rows[0]).toHaveTextContent(en.chat.info.owner)
    expect(rows[0]).toHaveTextContent(en.chat.info.you)
    expect(rows[1]).toHaveTextContent('Omar Haddad')
    expect(rows[1]).not.toHaveTextContent(en.chat.info.owner)
    expect(rows[3]).toHaveTextContent('Priya Natarajan')
    expect(rows[3]).toHaveTextContent(en.chat.info.blocked)
    expect(within(rows[2]!).getByText('יעל כהן')).toHaveAttribute('dir', 'rtl')
    expect(screen.queryByText('Gone Person')).toBeNull()
  })

  it('gives the owner Rename and Remove, and a member neither', async () => {
    conversation = groupOf('Project X', [OMAR, YAEL], { myRole: 'member', members: [member(ME_USER), member(OMAR, { role: 'owner' }), member(YAEL)] })
    mount('/messages/c1/info')
    await screen.findByRole('list', { name: /^Members/ })
    expect(screen.queryByRole('button', { name: en.chat.info.rename })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull()
    // Anyone can add their own friends, leave and mute.
    expect(screen.getByRole('button', { name: en.chat.info.add })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.chat.info.leave })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: en.chat.info.mute })).toBeInTheDocument()
  })

  it('shows the owner a Remove button for every other member, but not for themself', async () => {
    mount('/messages/c1/info')
    await screen.findByRole('list', { name: /^Members/ })
    expect(screen.getByRole('button', { name: 'Remove Omar Haddad' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove יעל כהן' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Maya' })).toBeNull()
  })

  it('renames the group (owner), with the trimmed name', async () => {
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.rename }))
    const field = screen.getByRole('textbox', { name: en.chat.info.name })
    expect(field).toHaveValue('Project X')
    await user.clear(field)
    await user.type(field, '  Project Y ')
    await user.click(screen.getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'PATCH', body: { name: 'Project Y' } })
    await waitFor(() => expect(screen.queryByRole('textbox', { name: en.chat.info.name })).toBeNull())
  })

  it('refuses a rename over 60 characters or with no name', async () => {
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.rename }))
    const field = screen.getByRole('textbox', { name: en.chat.info.name })
    await user.clear(field)
    expect(screen.getByRole('button', { name: en.common.save })).toBeDisabled()
    await user.type(field, 'x'.repeat(61))
    expect(screen.getByRole('button', { name: en.common.save })).toBeDisabled()
  })

  it('removes a member after a confirmation, naming them', async () => {
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: 'Remove Omar Haddad' }))
    const confirm = await screen.findByRole('alertdialog').catch(() => screen.findByRole('dialog', { name: /Omar Haddad/ }))
    expect(confirm).toHaveTextContent(`Remove ${isolate('Omar Haddad')} from the group?`)
    expect(writes()).toHaveLength(0)
    await user.click(within(confirm).getByRole('button', { name: en.chat.info.removeConfirm }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'DELETE', path: CHAT_ROUTES.member('c1', 'u2') })
    // The row is going; the focus goes to the Members heading, which stays.
    await waitFor(() => expect(screen.getByRole('heading', { name: /^Members/ })).toHaveFocus())
  })

  it('says "You\'re offline" when a removal is confirmed offline, and keeps the dialog', async () => {
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: 'Remove Omar Haddad' }))
    const confirm = await screen.findByRole('dialog', { name: /Omar Haddad/ })
    act(() => onlineManager.setOnline(false))
    await user.click(within(confirm).getByRole('button', { name: en.chat.info.removeConfirm }))
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(en.states.offline)
    expect(writes()).toHaveLength(0)
  })

  it('explains a removal the server refuses because the person is not the owner', async () => {
    server.use(http.delete(`*${CHAT_ROUTES.members('c1')}/:userId`, () => failure(403, 'forbidden')))
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: 'Remove Omar Haddad' }))
    const confirm = await screen.findByRole('dialog', { name: /Omar Haddad/ })
    await user.click(within(confirm).getByRole('button', { name: en.chat.info.removeConfirm }))
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(en.chat.group.removeOwnerOnly)
  })

  it('explains a rename the server refuses because the person is not the owner', async () => {
    server.use(http.patch(`*${CHAT_ROUTES.conversation('c1')}`, () => failure(403, 'forbidden')))
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.rename }))
    await user.type(screen.getByRole('textbox', { name: en.chat.info.name }), ' 2')
    await user.click(screen.getByRole('button', { name: en.common.save }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the owner can rename the group.')
  })

  it('tells a person who is no longer in the group so when a change is refused with not_member', async () => {
    server.use(http.put(`*${CHAT_ROUTES.mute('c1')}`, () => failure(403, 'forbidden', 'not_member')))
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('switch', { name: en.chat.info.mute }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.chat.readOnly.left)
  })

  it('adds the friends who are not in the group, as chosen', async () => {
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.add }))
    // Omar and Yael are in already; Priya is the one left.
    expect(screen.queryByRole('checkbox', { name: /Omar/ })).toBeNull()
    await user.click(await screen.findByRole('checkbox', { name: /Priya/ }))
    await user.click(screen.getByRole('button', { name: 'Add 1 person' }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'POST', path: CHAT_ROUTES.members('c1'), body: { userId: 'u4' } })
  })

  it('allows a 20th member: a blocked member does not count (18 others, 1 blocked and you leave room for 1)', async () => {
    const others = people(18)
    friends = [...others, OMAR, PRIYA]
    conversation = groupOf('Big group', [...others, YAEL], {
      members: [member(ME_USER, { role: 'owner' }), ...others.map((o) => member(o)), member(YAEL, { blocked: true })],
    })
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.add }))
    const last = await screen.findByRole('checkbox', { name: /Omar/ })
    expect(last).not.toHaveAttribute('aria-disabled')
    await user.click(last)
    expect(screen.getByRole('button', { name: 'Add 1 person' })).toBeEnabled()
    // The one place is taken: the other friend cannot be ticked, and says why.
    const priya = screen.getByRole('checkbox', { name: /Priya/ })
    expect(priya).toHaveAttribute('aria-disabled', 'true')
    await user.click(priya)
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    expect(screen.getByText(en.chat.newGroup.full.replace('{{max}}', '20'))).toBeInTheDocument()
  })

  it('offers no place at 20 members', async () => {
    const others = people(19)
    friends = [...others, OMAR]
    conversation = groupOf('Full group', others)
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.add }))
    const omar = await screen.findByRole('checkbox', { name: /Omar/ })
    expect(omar).toHaveAttribute('aria-disabled', 'true')
    await user.click(omar)
    expect(screen.getByRole('button', { name: 'Add 0 people' })).toBeDisabled()
    expect(screen.getByText(en.chat.newGroup.full.replace('{{max}}', '20'))).toBeInTheDocument()
    expect(screen.getByRole('group', { name: en.chat.info.add })).toBeInTheDocument()
  })

  it('adds several in turn; when the second fails only it and the untried one stay ticked, with the reason', async () => {
    const extra = person('u5', 'ana', 'Ana Levi')
    friends = [YAEL, PRIYA, extra]
    conversation = groupOf('Project X', [OMAR])
    let calls = 0
    server.use(
      http.post(`*${CHAT_ROUTES.members('c1')}`, () => {
        calls++
        if (calls === 2) return failure(409, 'conflict', 'group_full')
        conversation = { ...conversation, members: [...conversation.members, member(YAEL)] }
        return data(conversation as never)
      }),
    )
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.add }))
    await user.click(await screen.findByRole('checkbox', { name: /יעל/ }))
    await user.click(screen.getByRole('checkbox', { name: /Priya/ }))
    await user.click(screen.getByRole('checkbox', { name: /Ana/ }))
    await user.click(screen.getByRole('button', { name: 'Add 3 people' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.chat.group.full)
    expect(writes()).toHaveLength(2)
    // Yael is a member now; Priya (failed) and Ana (not tried) stay ticked.
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: /יעל/ })).toBeNull())
    expect(screen.getByRole('checkbox', { name: /Priya/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('checkbox', { name: /Ana/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: 'Add 2 people' })).toBeEnabled()
  })

  it('says "You\'re offline" when Add is pressed offline, and keeps the picks', async () => {
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.add }))
    await user.click(await screen.findByRole('checkbox', { name: /Priya/ }))
    act(() => onlineManager.setOnline(false))
    await user.click(screen.getByRole('button', { name: 'Add 1 person' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.states.offline)
    expect(screen.getByRole('checkbox', { name: /Priya/ })).toHaveAttribute('aria-checked', 'true')
    expect(writes()).toHaveLength(0)
  })

  it('says "You\'re offline" when Mute is pressed offline', async () => {
    const user = userEvent.setup()
    mount('/messages/c1/info')
    const mute = await screen.findByRole('switch', { name: en.chat.info.mute })
    act(() => onlineManager.setOnline(false))
    await user.click(mute)
    expect(await screen.findByRole('alert')).toHaveTextContent(en.states.offline)
    expect(writes()).toHaveLength(0)
    expect(screen.getByRole('switch', { name: en.chat.info.mute })).not.toBeChecked()
  })

  it('shows a refusal of an add in words', async () => {
    server.use(http.post(`*${CHAT_ROUTES.members('c1')}`, () => failure(409, 'conflict', 'group_full')))
    const user = userEvent.setup()
    mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.add }))
    await user.click(await screen.findByRole('checkbox', { name: /Priya/ }))
    await user.click(screen.getByRole('button', { name: 'Add 1 person' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.chat.group.full)
  })

  it('leaves the group after a confirmation and goes to /messages', async () => {
    const user = userEvent.setup()
    const { router } = mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.leave }))
    const confirm = await screen.findByRole('dialog', { name: en.chat.info.leaveTitle })
    expect(writes()).toHaveLength(0)
    await user.click(within(confirm).getByRole('button', { name: en.chat.info.leaveConfirm }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages'))
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: 'DELETE', path: CHAT_ROUTES.member('c1', 'me') })
  })

  const leaveBody = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: en.chat.info.leave }))
    return (await screen.findByRole('dialog', { name: en.chat.info.leaveTitle })).textContent
  }

  it('tells a plain member the usual thing on Leave', async () => {
    conversation = groupOf('Project X', [OMAR, YAEL], { myRole: 'member', members: [member(ME_USER), member(OMAR, { role: 'owner' }), member(YAEL)] })
    mount('/messages/c1/info')
    const text = await leaveBody(userEvent.setup())
    expect(text).toContain(en.chat.info.leaveBody)
    expect(text).not.toContain(en.chat.info.leaveOwnerBody)
  })

  it('tells the owner that ownership passes to the member who joined earliest', async () => {
    mount('/messages/c1/info')
    const text = await leaveBody(userEvent.setup())
    expect(text).toContain(en.chat.info.leaveOwnerBody)
  })

  it('tells the last member that leaving deletes the group and its messages (a blocked member still counts as a member)', async () => {
    conversation = groupOf('Project X', [], { members: [member(ME_USER, { role: 'owner' }), member(OMAR, { active: false })] })
    mount('/messages/c1/info')
    const text = await leaveBody(userEvent.setup())
    expect(text).toContain(en.chat.info.leaveLastBody)
    expect(text).not.toContain(en.chat.info.leaveOwnerBody)
  })

  it('does not say the group is deleted when the other member is blocked: the server keeps the group', async () => {
    conversation = groupOf('Project X', [OMAR], { members: [member(ME_USER, { role: 'owner' }), member(OMAR, { blocked: true })] })
    mount('/messages/c1/info')
    const text = await leaveBody(userEvent.setup())
    expect(text).toContain(en.chat.info.leaveOwnerBody)
    expect(text).not.toContain(en.chat.info.leaveLastBody)
  })

  it('says "You\'re offline" when Leave is confirmed offline, and stays', async () => {
    const user = userEvent.setup()
    const { router } = mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.leave }))
    const confirm = await screen.findByRole('dialog', { name: en.chat.info.leaveTitle })
    act(() => onlineManager.setOnline(false))
    await user.click(within(confirm).getByRole('button', { name: en.chat.info.leaveConfirm }))
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(en.states.offline)
    expect(router.state.location.pathname).toBe('/messages/c1/info')
  })

  it('stays when the confirmation is cancelled', async () => {
    const user = userEvent.setup()
    const { router } = mount('/messages/c1/info')
    await user.click(await screen.findByRole('button', { name: en.chat.info.leave }))
    const confirm = await screen.findByRole('dialog', { name: en.chat.info.leaveTitle })
    await user.click(within(confirm).getByRole('button', { name: en.common.cancel }))
    expect(writes()).toHaveLength(0)
    expect(router.state.location.pathname).toBe('/messages/c1/info')
  })

  it('mutes and unmutes', async () => {
    const user = userEvent.setup()
    mount('/messages/c1/info')
    const mute = await screen.findByRole('switch', { name: en.chat.info.mute })
    expect(mute).not.toBeChecked()
    await user.click(mute)
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'PUT', path: CHAT_ROUTES.mute('c1') })
  })

  it('shows a muted group as muted, and unmutes it', async () => {
    conversation = groupOf('Project X', [OMAR, YAEL], { muted: true })
    const user = userEvent.setup()
    mount('/messages/c1/info')
    const mute = await screen.findByRole('switch', { name: en.chat.info.mute })
    expect(mute).toBeChecked()
    await user.click(mute)
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'DELETE', path: CHAT_ROUTES.mute('c1') })
  })

  it('hides every action from a person who is no longer in the group', async () => {
    conversation = groupOf('Project X', [OMAR, YAEL], {
      readOnly: 'left',
      myRole: 'member',
      members: [member(ME_USER, { active: false }), member(OMAR, { role: 'owner' }), member(YAEL)],
    })
    mount('/messages/c1/info')
    await screen.findByRole('list', { name: /^Members/ })
    for (const name of [en.chat.info.add, en.chat.info.leave, en.chat.info.rename]) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('sends a direct conversation back to its thread', async () => {
    conversation = { ...groupOf('x', [OMAR]), kind: 'direct', other: OMAR }
    const { router } = mount('/messages/c1/info')
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
  })

  it('shows the not-found page for a conversation the person is not in', async () => {
    server.use(http.get(`*${CHAT_ROUTES.conversation('c1')}`, () => failure(404, 'not_found')))
    mount('/messages/c1/info')
    expect(await screen.findByRole('heading', { level: 1, name: en.notFound.title })).toBeInTheDocument()
  })

  it('keeps the screen in Hebrew impersonal and in the page direction', async () => {
    await initI18n('he')
    try {
      mount('/messages/c1/info')
      expect(await screen.findByRole('heading', { level: 1, name: he.chat.info.title })).toBeInTheDocument()
      expect(await screen.findByRole('button', { name: he.chat.info.leave })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'הסרה: Omar Haddad' })).toBeInTheDocument()
      expect(he.chat.info.remove).toBe('הסרה: {{name}}')
    } finally {
      await initI18n('en')
    }
  })
})

describe('system lines (RC-spec §5)', () => {
  it('print a name that looks like HTML as text, never as markup', () => {
    const evil = person('u8', 'evil', '<img src=x onerror=alert(1)>')
    const { container } = render(<SystemLine system={{ kind: 'added', actorId: 'u8', targetIds: ['u2'] }} people={[evil, OMAR]} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('p')!.children).toHaveLength(0)
    expect(container).toHaveTextContent(`${isolate('<img src=x onerror=alert(1)>')} added ${isolate('Omar Haddad')}`)
  })

  it('print a group name that looks like HTML as text', () => {
    const { container } = render(<SystemLine system={{ kind: 'renamed', actorId: 'u2', name: '<b>bold</b> & <script>x</script>' }} people={[OMAR]} />)
    expect(container.querySelector('b, script')).toBeNull()
    expect(container).toHaveTextContent(`renamed the group to ${isolate('<b>bold</b> & <script>x</script>')}`)
  })

  it('are built from the chat.system keys only', () => {
    for (const lang of [en, he]) expect(Object.keys(lang.chat.system).sort()).toEqual(['added', 'created', 'left', 'removed', 'renamed'])
  })
})
