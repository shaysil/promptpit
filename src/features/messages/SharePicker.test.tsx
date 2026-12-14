// "Send in a message" (PLAN RC.18, RC-spec §4): the picker lists the person's conversations and the friends they have none
// with; choosing one sends the post as a shared-post message and closes the picker.
import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { CHAT_ROUTES, type ConversationRowWire } from '@shared/chat-api.ts'
import { createHttpDataLayer, useData } from '@/data'
import { PATHS, data, failure, server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { OMAR, PRIYA, YAEL, mountWith, person, resetViewport, setViewport, wireMessage } from '@/test/thread-test-kit'
import { SharePicker } from './SharePicker'

const NOA = person('u9', 'noa', 'Noa Levi')
const row = (id: string, other: typeof OMAR): ConversationRowWire => ({
  id,
  kind: 'direct',
  other,
  avatars: [other],
  preview: { key: 'chat.preview.text', text: 'hi' },
  unread: 0,
  muted: false,
})
const groupRow = (id: string, name: string): ConversationRowWire => ({
  id,
  kind: 'group',
  name,
  avatars: [OMAR, YAEL],
  preview: { key: 'chat.preview.text', text: 'hi' },
  unread: 0,
  muted: false,
})

let conversations: ConversationRowWire[]
let friends: (typeof OMAR)[]
let posted: { path: string; body: Record<string, unknown> }[]
let closed: Mock<() => void>

const post = (path: string, conversationId: string) =>
  http.post(path, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>
    posted.push({ path, body })
    const message = wireMessage({ id: 'm9', conversationId, authorId: 'me', clientId: String(body.clientId) })
    // A conversation answers with the message, the first message of a direct chat with the conversation too.
    return data((path.includes('/direct/') ? { conversationId, message } : message) as never, 201)
  })

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  conversations = [row('c1', OMAR), groupRow('c2', 'Project X'), { ...row('c3', PRIYA), readOnly: 'not_friends' }, { ...groupRow('c4', 'Old group'), readOnly: 'left' }, { ...row('c5', NOA), readOnly: 'blocked' }]
  friends = [OMAR, NOA, YAEL]
  posted = []
  closed = vi.fn<() => void>()
  server.use(
    ...sessionHandlers(),
    http.get(`*${CHAT_ROUTES.conversations()}`, () => data({ items: conversations } as never)),
    http.get(`*${PATHS.userFriends}`, () => data(friends as never)),
    http.get(`*${new URL(CHAT_ROUTES.direct('u9'), 'http://x').pathname}`, () => data(null)),
    post(`*${CHAT_ROUTES.messages('c1')}`, 'c1'),
    post(`*${CHAT_ROUTES.messages('c2')}`, 'c2'),
    post(`*${CHAT_ROUTES.directMessages()}`, 'c9'),
  )
  setViewport(390)
})
afterEach(async () => {
  server.resetHandlers()
  onlineManager.setOnline(true)
  resetViewport()
  await initI18n('en')
})

const mount = (postId: string | null = 'p1') =>
  mountWith(<SharePicker overlay={postId ? { view: 'share', postId } : { view: 'share' }} onClose={closed} />, '/start', '/start', (queryClient) => createHttpDataLayer({ queryClient }))
const dialog = () => screen.findByRole('dialog', { name: en.chat.share.title })
const target = (name: string) => `Send to ${isolate(name)}`

describe('SharePicker (RC-spec §4)', () => {
  it('lists the conversations with a friend or a group, then the friends with no conversation yet, once each', async () => {
    mount()
    const box = await dialog()
    await within(box).findByRole('button', { name: target('Omar Haddad') })
    const names = within(box).getAllByRole('button', { name: /^Send to/ }).map((b) => b.getAttribute('aria-label'))
    // Read-only rows are not offered: Priya is not a friend any more, Old group was left, and Noa's account is blocked (her friend row stays).
    expect(names).toEqual([target('Omar Haddad'), target('Project X'), target('Noa Levi'), target('יעל כהן')])
  })

  it('sends the post to a conversation as sharedPostId, closes, and confirms', async () => {
    mount()
    await userEvent.click(await screen.findByRole('button', { name: target('Project X') }))
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1))
    expect(posted).toHaveLength(1)
    expect(posted[0]!.path).toContain('/conversations/c2/messages')
    expect(posted[0]!.body).toMatchObject({ sharedPostId: 'p1' })
    expect(posted[0]!.body).not.toHaveProperty('body')
    expect(await screen.findByText(en.chat.share.sent)).toBeInTheDocument()
  })

  it('sends to a friend with no conversation by creating it with the first message', async () => {
    mount()
    await userEvent.click(await screen.findByRole('button', { name: target('Noa Levi') }))
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1))
    expect(posted[0]!.path).toContain('/conversations/direct/messages')
    expect(posted[0]!.body).toMatchObject({ userId: 'u9', sharedPostId: 'p1' })
  })

  it('sends a friend whose conversation is on a later page into that conversation, not a second one', async () => {
    server.use(http.get(`*${new URL(CHAT_ROUTES.direct('u3'), 'http://x').pathname}`, () => data({ ...row('c7', YAEL), members: [], myRole: 'member' } as never)))
    server.use(post(`*${CHAT_ROUTES.messages('c7')}`, 'c7'))
    mount()
    await userEvent.click(await screen.findByRole('button', { name: target('יעל כהן') }))
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1))
    expect(posted[0]!.path).toContain('/conversations/c7/messages')
  })

  it('keeps the picker open and says so when the send fails', async () => {
    server.use(http.post(`*${CHAT_ROUTES.messages('c2')}`, () => failure(403, 'forbidden')))
    mount()
    await userEvent.click(await screen.findByRole('button', { name: target('Project X') }))
    expect(await screen.findByText(en.chat.share.failed)).toBeInTheDocument()
    expect(closed).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: target('Project X') })).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('sends once however fast the taps are', async () => {
    server.use(http.post(`*${CHAT_ROUTES.messages('c2')}`, async ({ request }) => {
      posted.push({ path: 'c2', body: (await request.json()) as Record<string, unknown> })
      await delay(100)
      return data(wireMessage({ conversationId: 'c2' }) as never, 201)
    }))
    mount()
    const button = await screen.findByRole('button', { name: target('Project X') })
    await userEvent.dblClick(button)
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1))
    expect(posted).toHaveLength(1)
  })

  it('leaves no "Not sent" entry in the thread after a refused share', async () => {
    server.use(http.post(`*${CHAT_ROUTES.messages('c2')}`, () => failure(403, 'forbidden')))
    let pending: () => number = () => -1
    function Probe() {
      const { chat } = useData()
      pending = () => chat.pendingSends().length
      return null
    }
    mountWith(
      <>
        <SharePicker overlay={{ view: 'share', postId: 'p1' }} onClose={closed} />
        <Probe />
      </>,
      '/start',
      '/start',
      (queryClient) => createHttpDataLayer({ queryClient }),
    )
    await userEvent.click(await screen.findByRole('button', { name: target('Project X') }))
    expect(await screen.findByText(en.chat.share.failed)).toBeInTheDocument()
    expect(pending()).toBe(0)
  })

  it('sends nothing while offline: the picker shows the offline state instead of its rows', async () => {
    mount()
    const box = await dialog()
    await within(box).findByRole('button', { name: target('Project X') })
    act(() => onlineManager.setOnline(false))
    await waitFor(() => expect(within(box).queryByRole('button', { name: /^Send to/ })).toBeNull())
    expect(within(box).getByText(en.states.offline)).toBeInTheDocument()
    expect(posted).toHaveLength(0)
  })

  it('names its list, and Retry reads both the conversations and the friends again', async () => {
    let failing = true
    const reads = { conversations: 0, friends: 0 }
    server.use(
      http.get(`*${CHAT_ROUTES.conversations()}`, () => {
        reads.conversations++
        return failing ? failure(500, 'server') : data({ items: conversations } as never)
      }),
      http.get(`*${PATHS.userFriends}`, () => {
        reads.friends++
        return failing ? failure(500, 'server') : data(friends as never)
      }),
    )
    mount()
    const box = await dialog()
    const retry = await within(box).findByRole('button', { name: en.states.retry }, { timeout: 8000 })
    const before = { ...reads }
    failing = false
    await userEvent.click(retry)
    expect(await within(box).findByRole('list', { name: en.chat.share.list })).toBeInTheDocument()
    expect(reads.conversations).toBeGreaterThan(before.conversations)
    expect(reads.friends).toBeGreaterThan(before.friends)
  }, 15_000)

  it('shows a placeholder while loading, a retry on a failed load, and an empty state with nobody to send to', async () => {
    server.use(http.get(`*${CHAT_ROUTES.conversations()}`, () => delay('infinite')))
    const first = mount()
    expect(await within(await dialog()).findByRole('status', { name: en.chat.share.loading })).toBeInTheDocument()
    first.unmount()

    server.use(http.get(`*${CHAT_ROUTES.conversations()}`, () => failure(500, 'server')))
    const second = mount()
    expect(await within(await dialog()).findByRole('button', { name: en.states.retry }, { timeout: 5000 })).toBeInTheDocument()
    second.unmount()

    conversations = []
    friends = []
    server.use(http.get(`*${CHAT_ROUTES.conversations()}`, () => data({ items: [] } as never)))
    mount()
    expect(await within(await dialog()).findByText(en.chat.share.empty)).toBeInTheDocument()
  })

  it('has no one to send to without a post', async () => {
    mount(null)
    expect(await within(await dialog()).findByText(en.chat.share.unavailable)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Send to/ })).toBeNull()
  })

  it('closes with the close button', async () => {
    mount()
    await userEvent.click(await within(await dialog()).findByRole('button', { name: /close/i }))
    expect(closed).toHaveBeenCalled()
  })

  it('speaks Hebrew', async () => {
    await initI18n('he')
    mount()
    expect(await screen.findByRole('dialog', { name: he.chat.share.title })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: he.chat.share.to.replace('{{name}}', isolate('Project X')) })).toBeInTheDocument()
  })
})

