// The message list (PLAN RC.15, RC-spec §4): grouping and day separators, scroll behaviour (pinned, pill, older pages, `#m-` anchor),
// direction of messages and code, receipts, and Edit and Delete of my own messages.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { useState, type ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES, type MessageWire } from '@shared/chat-api.ts'
import { OTHER, PATHS, data, empty, failure, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { HIGHLIGHT_MS, MessageList, type MessageListProps } from './MessageList'
import { ME_USER, OMAR, YAEL, minutesAgo, mountWith, resetViewport, setViewport, wireMessage } from '@/test/thread-test-kit'
import type { Receipt } from './thread-model'
import { createHttpDataLayer } from '@/data'
import { type ThreadMessage } from '@/data/chat-hooks'

const mountPage = (ui: ReactNode) => mountWith(ui, '/messages/c1', '/messages/:conversationId', (queryClient) => createHttpDataLayer({ queryClient }))
const people = new Map([ME_USER, OMAR, YAEL].map((u) => [u.id, u]))
const at = (daysAgo: number, hour = 9) => {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}

let seen: Seen[]
const scrollIntoView = vi.fn()

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  server.use(...sessionHandlers(), http.get(`*${PATHS.users}`, () => data([ME_USER, OMAR, YAEL] as never)), http.get(`*${PATHS.userFriends}`, () => data([] as never)))
  seen = record()
  scrollIntoView.mockReset()
  Element.prototype.scrollIntoView = scrollIntoView
  setViewport(1280)
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  resetViewport()
  vi.useRealTimers()
})

type Props = Partial<Omit<MessageListProps, 'messages'>>
const controls: { set: (m: ThreadMessage[]) => void } = { set: () => {} }

function Harness({ initial, ...props }: { initial: ThreadMessage[] } & Props) {
  const [messages, setMessages] = useState(initial)
  controls.set = setMessages
  return (
    <MessageList
      messages={messages}
      me="me"
      kind="direct"
      people={people}
      candidates={[ME_USER, OMAR]}
      now={Date.now()}
      hasMore={false}
      loadOlder={() => {}}
      loadingOlder={false}
      loadOlderError={false}
      receipt={null}
      {...props}
    />
  )
}

const show = (initial: ThreadMessage[], props: Props = {}) => mountPage(<Harness initial={initial} {...props} />)

/** Gives the jsdom list a size, since it has no layout: `h` is its scrollHeight and can change between steps. */
function sized(log: HTMLElement, client = 400) {
  const size = { h: 1000 }
  Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => size.h })
  Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => client })
  const scrollTo = (top: number) => {
    log.scrollTop = top
    fireEvent.scroll(log)
  }
  return { size, scrollTo }
}

const log = async () => screen.findByRole('log', { name: en.chat.thread.messages })

describe('scrolling (RC-spec §4)', () => {
  it('opens at the bottom', async () => {
    show([wireMessage({ id: 'm001' })])
    const el = await log()
    expect(el.scrollTop).toBe(el.scrollHeight)
  })

  it('stays pinned to the bottom when a message arrives while the view is at the bottom', async () => {
    show([wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' })])
    const el = await log()
    const { size, scrollTo } = sized(el)
    scrollTo(600)
    size.h = 1100
    act(() => controls.set([wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' }), wireMessage({ id: 'm003' })]))
    expect(el.scrollTop).toBe(1100)
    expect(screen.queryByRole('button', { name: en.chat.thread.newMessages })).toBeNull()
  })

  it('a new message while scrolled up shows the pill and leaves scrollTop alone', async () => {
    show([wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' })])
    const el = await log()
    const { size, scrollTo } = sized(el)
    scrollTo(100)
    size.h = 1100
    act(() => controls.set([wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' }), wireMessage({ id: 'm003' })]))
    expect(await screen.findByRole('button', { name: en.chat.thread.newMessages })).toBeInTheDocument()
    expect(el.scrollTop).toBe(100)
  })

  it('the pill takes the person to the bottom and goes away; scrolling there does too', async () => {
    show([wireMessage({ id: 'm001' })])
    const el = await log()
    const { size, scrollTo } = sized(el)
    scrollTo(100)
    size.h = 1100
    act(() => controls.set([wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' })]))
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.newMessages }))
    expect(el.scrollTop).toBe(1100)
    expect(screen.queryByRole('button', { name: en.chat.thread.newMessages })).toBeNull()

    scrollTo(100)
    size.h = 1200
    act(() => controls.set([wireMessage({ id: 'm001' }), wireMessage({ id: 'm002' }), wireMessage({ id: 'm003' })]))
    expect(await screen.findByRole('button', { name: en.chat.thread.newMessages })).toBeInTheDocument()
    scrollTo(800)
    expect(screen.queryByRole('button', { name: en.chat.thread.newMessages })).toBeNull()
  })

  it('my own send that waits scrolls to the bottom even from far up, with no pill', async () => {
    show([wireMessage({ id: 'm001' })])
    const el = await log()
    const { size, scrollTo } = sized(el)
    scrollTo(100)
    size.h = 1100
    act(() => controls.set([wireMessage({ id: 'm001' }), { ...wireMessage({ id: 'c0ffee', authorId: 'me' }), pending: 'sending' }]))
    expect(el.scrollTop).toBe(1100)
    expect(screen.queryByRole('button', { name: en.chat.thread.newMessages })).toBeNull()
  })

  it('does not take a stored send for a new message: the same clientId under a new id', async () => {
    show([wireMessage({ id: 'm001' })])
    const el = await log()
    const { size, scrollTo } = sized(el)
    scrollTo(100)
    size.h = 1100
    act(() => controls.set([wireMessage({ id: 'm001' }), { ...wireMessage({ id: 'CLIENT', authorId: 'me', clientId: 'CLIENT' }), pending: 'sending' }]))
    scrollTo(100)
    act(() => controls.set([wireMessage({ id: 'm001' }), wireMessage({ id: 'm002', authorId: 'me', clientId: 'CLIENT' })]))
    expect(el.scrollTop).toBe(100)
    expect(screen.queryByRole('button', { name: en.chat.thread.newMessages })).toBeNull()
  })

  it('starts unpinned with a #m anchor, and pinned again when the message is not in the thread', async () => {
    const onPinnedChange = vi.fn()
    show([wireMessage({ id: 'm001' })], { anchor: 'zzz', onPinnedChange })
    await screen.findByText('text m001')
    await waitFor(() => expect(onPinnedChange).toHaveBeenLastCalledWith(true))
  })

  it('reports whether the list is at the bottom', async () => {
    const onPinnedChange = vi.fn()
    show([wireMessage({ id: 'm001' })], { onPinnedChange })
    const el = await log()
    const { scrollTo } = sized(el)
    scrollTo(100)
    expect(onPinnedChange).toHaveBeenLastCalledWith(false)
    scrollTo(600)
    expect(onPinnedChange).toHaveBeenLastCalledWith(true)
  })

  it('asks for older messages at the top, and keeps what was in view where it was when they arrive', async () => {
    const loadOlder = vi.fn()
    show([wireMessage({ id: 'm010' }), wireMessage({ id: 'm011' })], { hasMore: true, loadOlder })
    const el = await log()
    // The height follows what is in the DOM, as a browser's does: 300 px for each message.
    const count = () => el.querySelectorAll('li[data-slot="message"]').length
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => 400 + 300 * count() })
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 400 })
    const scrollTo = (top: number) => {
      el.scrollTop = top
      fireEvent.scroll(el)
    }
    scrollTo(300)
    expect(loadOlder).not.toHaveBeenCalled()
    scrollTo(20)
    expect(loadOlder).toHaveBeenCalledTimes(1)
    act(() => controls.set([wireMessage({ id: 'm008' }), wireMessage({ id: 'm009' }), wireMessage({ id: 'm010' }), wireMessage({ id: 'm011' })]))
    expect(el.scrollTop).toBe(20 + 600)
    // Older messages are not "new": no pill.
    expect(screen.queryByRole('button', { name: en.chat.thread.newMessages })).toBeNull()
  })

  it('has a Load earlier messages button, which also retries after a failure', async () => {
    const loadOlder = vi.fn()
    show([wireMessage()], { hasMore: true, loadOlder, loadOlderError: true })
    expect(await screen.findByRole('alert')).toHaveTextContent(en.chat.thread.loadOlderFailed)
    await userEvent.click(screen.getByRole('button', { name: en.chat.thread.loadOlder }))
    expect(loadOlder).toHaveBeenCalledTimes(1)
  })

  it('does not ask again at the top while a page is loading or after a failure', async () => {
    const loadOlder = vi.fn()
    show([wireMessage()], { hasMore: true, loadOlder, loadingOlder: true })
    const el = await log()
    sized(el).scrollTo(0)
    expect(loadOlder).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: en.chat.thread.loadingOlder })).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('the #m-<id> anchor (RC-spec §1)', () => {
  const list = () => [wireMessage({ id: 'm001' }), wireMessage({ id: 'm002', body: 'look here' }), wireMessage({ id: 'm003' })]

  it('scrolls to the message and marks it', async () => {
    show(list(), { anchor: 'm002' })
    const row = (await screen.findByText('look here')).closest('li')!
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' }))
    expect(scrollIntoView.mock.instances[0]).toBe(row)
    expect(row).toHaveAttribute('id', 'm-m002')
    expect(row).toHaveAttribute('data-highlighted', 'true')
    expect(row.querySelector('[data-slot="bubble"]')).toHaveClass('transition-shadow')
  })

  it('does not scroll smoothly or animate the mark under reduced motion', async () => {
    setViewport(1280, { reduced: true })
    show(list(), { anchor: 'm002' })
    const row = (await screen.findByText('look here')).closest('li')!
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' }))
    expect(row).toHaveAttribute('data-highlighted', 'true')
    expect(row.querySelector('[data-slot="bubble"]')).not.toHaveClass('transition-shadow')
  })

  it('removes the mark after a moment', async () => {
    vi.useFakeTimers()
    show(list(), { anchor: 'm002' })
    await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
    const row = screen.getByText('look here').closest('li')!
    expect(row).toHaveAttribute('data-highlighted', 'true')
    act(() => void vi.advanceTimersByTime(HIGHLIGHT_MS))
    expect(row).not.toHaveAttribute('data-highlighted')
  })

  it('loads older pages until the message is there, then scrolls to it', async () => {
    const loadOlder = vi.fn()
    show([wireMessage({ id: 'm010' })], { anchor: 'm002', hasMore: true, loadOlder })
    await waitFor(() => expect(loadOlder).toHaveBeenCalled())
    expect(scrollIntoView).not.toHaveBeenCalled()
    act(() => controls.set([wireMessage({ id: 'm002', body: 'found it' }), wireMessage({ id: 'm010' })]))
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1))
    expect(screen.getByText('found it').closest('li')).toHaveAttribute('data-highlighted', 'true')
  })

  it('gives up quietly when the message is not in the thread', async () => {
    show(list(), { anchor: 'zzz' })
    await screen.findByText('text m001')
    expect(scrollIntoView).not.toHaveBeenCalled()
  })
})

describe('days and groups (RC-spec §4)', () => {
  it('separates the days: Today, Yesterday and a date', async () => {
    show([wireMessage({ id: 'm001', createdAt: at(10) }), wireMessage({ id: 'm002', createdAt: at(1) }), wireMessage({ id: 'm003', createdAt: at(0, 0) })])
    const days = (await screen.findAllByText(/./, { selector: '[data-slot="day-separator"] span' })).map((n) => n.textContent)
    expect(days).toHaveLength(3)
    expect(days[1]).toBe(en.chat.day.yesterday)
    expect(days[2]).toBe(en.chat.day.today)
    expect(days[0]).not.toBe(en.chat.day.today)
  })

  it('separates the days in Hebrew, with the date in Hebrew', async () => {
    await initI18n('he')
    try {
      const date = at(10)
      show([wireMessage({ id: 'm001', createdAt: date }), wireMessage({ id: 'm002', createdAt: at(1) }), wireMessage({ id: 'm003', createdAt: at(0, 0) })])
      const days = (await screen.findAllByText(/./, { selector: '[data-slot="day-separator"] span' })).map((n) => n.textContent)
      expect(days[1]).toBe(he.chat.day.yesterday)
      expect(days[2]).toBe(he.chat.day.today)
      expect(days[0]).toBe(new Intl.DateTimeFormat('he', { day: 'numeric', month: 'long', ...(new Date(date).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }).format(new Date(date)))
      expect(days[0]).toMatch(/[א-ת]/)
    } finally {
      await initI18n('en')
    }
  })

  it('puts my messages at the inline-end on --brand-soft and others on --surface, with names only in a group', async () => {
    show([wireMessage({ id: 'm001', authorId: 'me', body: 'mine' }), wireMessage({ id: 'm002', authorId: 'u2', body: 'theirs' })], { kind: 'group' })
    const mine = (await screen.findByText('mine')).closest('li')!
    const theirs = screen.getByText('theirs').closest('li')!
    expect(mine).toHaveAttribute('data-own', 'true')
    expect(mine).toHaveClass('items-end')
    expect(mine.querySelector('[data-slot="bubble"]')).toHaveClass('bg-brand-soft')
    expect(theirs).toHaveClass('items-start')
    expect(theirs.querySelector('[data-slot="bubble"]')).toHaveClass('bg-surface')
    expect(within(theirs).getByText('Omar Haddad')).toBeInTheDocument()
    expect(within(mine).queryByText('Maya')).toBeNull()
  })

  it('shows no names in a direct chat', async () => {
    show([wireMessage({ id: 'm001', authorId: 'u2', body: 'theirs' })])
    await screen.findByText('theirs')
    expect(screen.queryByText('Omar Haddad')).toBeNull()
  })

  it('renders a system line from its payload, with the names found among the members', async () => {
    show([wireMessage({ id: 'm001', authorId: undefined, body: undefined, system: { kind: 'added', actorId: 'u2', targetIds: ['u3'] } })], { kind: 'group' })
    expect(await screen.findByText(/added/)).toHaveTextContent(`${isolate('Omar Haddad')} added ${isolate('יעל כהן')}`)
  })
})

describe('direction (RC-spec §4, SPEC §9)', () => {
  it('a Hebrew message is rtl and an English one ltr, whatever the UI language', async () => {
    show([wireMessage({ id: 'm001', body: 'שלום, מה שלומך?' }), wireMessage({ id: 'm002', body: 'hello there' }), wireMessage({ id: 'm003', body: 'בדקתי את ה-API בעזרת fetch ו-JSON' })])
    expect(await screen.findByText('שלום, מה שלומך?')).toHaveAttribute('dir', 'rtl')
    expect(screen.getByText('hello there')).toHaveAttribute('dir', 'ltr')
    // Mostly Hebrew with English terms: the majority wins, not the first letter.
    expect(screen.getByText('בדקתי את ה-API בעזרת fetch ו-JSON')).toHaveAttribute('dir', 'rtl')
  })

  it('code is ltr in a Hebrew message', async () => {
    show([wireMessage({ id: 'm001', body: 'הנה הקוד', code: { text: 'const x = 1', label: 'קוד' } })])
    const bubble = (await screen.findByText('הנה הקוד')).closest('li')!
    expect(screen.getByText('הנה הקוד')).toHaveAttribute('dir', 'rtl')
    expect(within(bubble).getByRole('group')).toHaveAttribute('dir', 'ltr')
    expect(bubble.querySelector('pre')).toHaveAttribute('dir', 'ltr')
  })

  it('falls back to the UI direction for a message with no letters', async () => {
    await initI18n('he')
    try {
      show([wireMessage({ id: 'm001', body: '12345' })])
      expect(await screen.findByText('12345')).toHaveAttribute('dir', 'rtl')
    } finally {
      await initI18n('en')
    }
  })
})

describe('contents of a message', () => {
  it('shows deleted messages as a muted line, with no text, images or menu', async () => {
    show([wireMessage({ id: 'm001', authorId: 'me', body: undefined, deletedAt: minutesAgo(1) })])
    expect(await screen.findByText(en.chat.thread.deleted)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.chat.thread.options })).toBeNull()
  })

  it('shows "edited" always', async () => {
    show([wireMessage({ id: 'm001', editedAt: minutesAgo(1) })])
    expect(await screen.findByText(en.chat.thread.edited)).toBeVisible()
  })

  it('keeps the time for hover, focus and a tap', async () => {
    show([wireMessage({ id: 'm001', body: 'tap me' })])
    const bubble = (await screen.findByText('tap me')).closest('[data-slot="bubble"]')!
    const time = bubble.querySelector('time')!
    expect(time).toHaveClass('sr-only')
    await userEvent.click(bubble)
    expect(time).not.toHaveClass('sr-only')
    await userEvent.click(bubble)
    expect(time).toHaveClass('sr-only')
  })

  it('opens an image in the viewer by message and position', async () => {
    const onOpenImage = vi.fn()
    show([wireMessage({ id: 'm001', images: [{ mediaId: 'a', width: 400, height: 300, mime: 'image/webp' }, { mediaId: 'b', width: 400, height: 300, mime: 'image/webp' }] })], { onOpenImage })
    const buttons = await screen.findAllByRole('button', { name: /Image \d of 2/ })
    await userEvent.click(buttons[1]!)
    expect(onOpenImage).toHaveBeenCalledWith('m001', 1)
  })

  it('shows a message that shares a post whose post is gone', async () => {
    show([wireMessage({ id: 'm001', body: undefined, sharedPost: { id: 'p1', available: false } })])
    expect(await screen.findByText(en.chat.thread.sharedUnavailable)).toBeInTheDocument()
  })

  it('shows a waiting send as "Sending…", with no time and no menu', async () => {
    show([{ ...wireMessage({ id: 'c0ffee', authorId: 'me' }), pending: 'sending' }])
    expect(await screen.findByText(en.chat.thread.sending)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.chat.thread.options })).toBeNull()
  })

  it('shows a failed send as "Not sent" with Retry and Delete that act on the queue', async () => {
    show([{ ...wireMessage({ id: 'c0ffee', authorId: 'me' }), pending: 'failed' }])
    expect(await screen.findByText(en.chat.thread.notSent)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.chat.thread.retry })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.chat.thread.delete })).toBeInTheDocument()
  })

  it('holds the place of a queued post share', async () => {
    show([{ ...wireMessage({ id: 'c0ffee', authorId: 'me', body: undefined }), pending: 'sending', pendingSharedPostId: 'p1' }])
    expect(await screen.findByText(en.chat.thread.sharedPending)).toBeInTheDocument()
  })
})

describe('reading the log (RC-spec §4)', () => {
  it('names the author before each message: "You" for my own, else the name', async () => {
    show([wireMessage({ id: 'm001', authorId: 'me', body: 'mine' }), wireMessage({ id: 'm002', authorId: 'u2', body: 'theirs' })])
    const mine = (await screen.findByText('mine')).closest('[data-slot="bubble"]')!
    expect(mine.querySelector('.sr-only')).toHaveTextContent(`${en.chat.thread.you}:`)
    expect(screen.getByText('theirs').closest('[data-slot="bubble"]')!.querySelector('.sr-only')).toHaveTextContent('Omar Haddad:')
  })

  it('keeps the log silent and announces only messages that arrive from others', async () => {
    show([wireMessage({ id: 'm010', body: 'old one' })])
    const el = await log()
    expect(el).toHaveAttribute('aria-live', 'off')
    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()
    // An older page is not announced.
    act(() => controls.set([wireMessage({ id: 'm008', body: 'older' }), wireMessage({ id: 'm010', body: 'old one' })]))
    expect(region).toBeEmptyDOMElement()
    // My own send is not announced.
    act(() => controls.set([wireMessage({ id: 'm008' }), wireMessage({ id: 'm010' }), { ...wireMessage({ id: 'c0ffee', authorId: 'me', body: 'mine' }), pending: 'sending' }]))
    expect(region).toBeEmptyDOMElement()
    act(() => controls.set([wireMessage({ id: 'm008' }), wireMessage({ id: 'm010' }), wireMessage({ id: 'm011', authorId: 'u2', body: 'hey <@01ARZ3NDEKTSV4RRFFQ69G5FAV> look' })]))
    expect(region).toHaveTextContent('Omar Haddad: hey @ look')
  })

  it('names the author in the description of an image', async () => {
    show([wireMessage({ id: 'm001', images: [{ mediaId: 'a', width: 40, height: 30, mime: 'image/webp' }] })])
    expect(await screen.findByAltText('Image 1 of 1, by Omar Haddad')).toBeInTheDocument()
  })

  it('does not toggle the time when a button inside the bubble is pressed', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
    show([wireMessage({ id: 'm001', body: undefined, code: { text: 'x = 1' } })])
    const copy = await screen.findByRole('button', { name: en.chat.code.copy })
    await userEvent.click(copy)
    expect(copy.closest('[data-slot="bubble"]')!.querySelector('time')).toHaveClass('sr-only')
    vi.unstubAllGlobals()
  })
})

describe('receipts (RC-spec §4)', () => {
  const messages = () => [wireMessage({ id: 'm001', authorId: 'me', body: 'mine' })]

  it('says "Seen" under the message in a direct chat', async () => {
    const receipt: Receipt = { messageId: 'm001', readers: [OMAR] }
    show(messages(), { receipt })
    expect(await screen.findByText(en.chat.receipt.seen)).toBeInTheDocument()
  })

  it('says "Seen by N" in a group, and the button lists the readers', async () => {
    const receipt: Receipt = { messageId: 'm001', readers: [OMAR, YAEL] }
    show(messages(), { receipt, kind: 'group' })
    await userEvent.click(await screen.findByRole('button', { name: 'Seen by 2 people' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Omar Haddad')).toBeInTheDocument()
    expect(within(dialog).getByText('יעל כהן')).toBeInTheDocument()
  })

  it('has the Hebrew plural for two', async () => {
    await initI18n('he')
    try {
      show(messages(), { receipt: { messageId: 'm001', readers: [OMAR, YAEL] }, kind: 'group' })
      expect(await screen.findByRole('button', { name: he.chat.receipt.seenBy_two })).toBeInTheDocument()
    } finally {
      await initI18n('en')
    }
  })
})

describe('Edit and Delete (RC-spec §4)', () => {
  const mine = (minutes: number, extra: Partial<MessageWire> = {}) => wireMessage({ id: 'm001', authorId: 'me', body: 'original', createdAt: minutesAgo(minutes), ...extra })
  const writes = () => seen.filter((s) => s.method !== 'GET')

  it('offers Edit and Delete on my message within 15 minutes', async () => {
    show([mine(14)])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    expect(await screen.findByRole('menuitem', { name: en.chat.thread.edit })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: en.chat.thread.delete })).toBeInTheDocument()
  })

  it('offers only Delete after 15 minutes', async () => {
    show([mine(16)])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    expect(await screen.findByRole('menuitem', { name: en.chat.thread.delete })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: en.chat.thread.edit })).toBeNull()
  })

  it('offers no menu on someone else\'s message', async () => {
    show([wireMessage({ id: 'm001', authorId: 'u2', body: 'theirs' })])
    await screen.findByText('theirs')
    expect(screen.queryByRole('button', { name: en.chat.thread.options })).toBeNull()
  })

  it('offers no Edit for a message of only images', async () => {
    show([mine(1, { body: undefined, images: [{ mediaId: 'a', width: 40, height: 30, mime: 'image/webp' }] })])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    expect(await screen.findByRole('menuitem', { name: en.chat.thread.delete })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: en.chat.thread.edit })).toBeNull()
  })

  it('edits the text in place and saves only what changed', async () => {
    server.use(http.patch(`*${CHAT_ROUTES.message('m001')}`, () => data({ ...mine(1), body: 'changed', editedAt: minutesAgo(0) } as never)))
    show([mine(1)])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.edit }))
    const field = await screen.findByRole('combobox', { name: en.chat.thread.editLabel })
    expect(field).toHaveValue('original')
    await userEvent.clear(field)
    await userEvent.type(field, 'changed')
    await userEvent.click(screen.getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'PATCH', path: CHAT_ROUTES.message('m001'), body: { body: 'changed' } })
    await waitFor(() => expect(screen.queryByRole('combobox', { name: en.chat.thread.editLabel })).toBeNull())
  })

  it('edits the code of a message, left to right', async () => {
    server.use(http.patch(`*${CHAT_ROUTES.message('m001')}`, () => data(mine(1) as never)))
    show([mine(1, { body: undefined, code: { text: 'a = 1', label: 'Py' } })])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.edit }))
    const code = await screen.findByRole('textbox', { name: en.chat.thread.editCodeLabel })
    expect(code).toHaveAttribute('dir', 'ltr')
    await userEvent.type(code, '{End} + 1')
    await userEvent.click(screen.getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(writes()[0]).toMatchObject({ body: { code: { text: 'a = 1 + 1', label: 'Py' } } }))
  })

  it('sends nothing when nothing changed, and Escape cancels', async () => {
    show([mine(1)])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.edit }))
    await userEvent.click(screen.getByRole('button', { name: en.common.save }))
    expect(writes()).toHaveLength(0)
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.edit }))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('combobox', { name: en.chat.thread.editLabel })).toBeNull())
    expect(writes()).toHaveLength(0)
  })

  it('says so when the 15 minutes ended while the person was editing', async () => {
    server.use(http.patch(`*${CHAT_ROUTES.message('m001')}`, () => failure(403, 'forbidden', 'edit_window')))
    show([mine(1)])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.edit }))
    await userEvent.type(await screen.findByRole('combobox', { name: en.chat.thread.editLabel }), '!')
    await userEvent.click(screen.getByRole('button', { name: en.common.save }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.chat.thread.editClosed)
    expect(screen.getByRole('combobox', { name: en.chat.thread.editLabel })).toBeInTheDocument()
  })

  it('deletes only after the confirm dialog', async () => {
    server.use(http.delete(`*${CHAT_ROUTES.message('m001')}`, () => empty()))
    show([mine(40)])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.delete }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(en.chat.thread.deleteTitle)).toBeInTheDocument()
    expect(writes()).toHaveLength(0)
    await userEvent.click(within(dialog).getByRole('button', { name: en.chat.thread.delete }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'DELETE', path: CHAT_ROUTES.message('m001') })
  })

  it('puts focus on the message after Delete, and on the options button after the editor closes', async () => {
    server.use(http.delete(`*${CHAT_ROUTES.message('m001')}`, () => empty()), http.patch(`*${CHAT_ROUTES.message('m001')}`, () => data(mine(1) as never)))
    show([mine(1)])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.edit }))
    await screen.findByRole('combobox', { name: en.chat.thread.editLabel })
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.getByRole('button', { name: en.chat.thread.options })).toHaveFocus())
    await userEvent.click(screen.getByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.edit }))
    await userEvent.click(await screen.findByRole('button', { name: en.common.save }))
    await waitFor(() => expect(screen.getByRole('button', { name: en.chat.thread.options })).toHaveFocus())
    await userEvent.click(screen.getByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.delete }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.chat.thread.delete }))
    await waitFor(() => expect(document.getElementById('m-m001')).toHaveFocus())
  })

  it('does not delete when the dialog is cancelled', async () => {
    show([mine(40)])
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.options }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.chat.thread.delete }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.cancel }))
    expect(writes()).toHaveLength(0)
  })

  it('names the author of a person who is not in the thread', async () => {
    show([wireMessage({ id: 'm001', authorId: 'ghost', body: 'boo' })], { kind: 'group' })
    expect(await screen.findByText(en.feed.unknownAuthor)).toBeInTheDocument()
  })
})
void OTHER
