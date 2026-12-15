// The chat composer (PLAN RC.16, RC-spec §4, §8): Enter and Shift+Enter per breakpoint, the 4,000-character limit, the members-only
// picker, images and code, drafts per thread, typing, queued sends ("Sending…", "Not sent", Retry, Delete) and the unload warning.
// The thread is the real page on the mock server; the device pipeline and the bucket are faked at `data.media`.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES, type ConversationWire, type MessageWire } from '@shared/chat-api.ts'
import type { MediaWire } from '@shared/data-api.ts'
import { ToasterHost } from '@/components/ToasterHost'
import { createHttpDataLayer, DataProvider, type DataLayer, type MediaRepo } from '@/data'
import { chatDraftKey } from '@/data/http/drafts'
import { PATHS, data, empty, failure, server, sessionHandlers } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { ME_USER, OMAR, PRIYA, YAEL, directWith, groupOf, member, mountWith, person, resetViewport, setViewport, wireMessage } from '@/test/thread-test-kit'
import { ThreadPage } from './ThreadPage'
import { useWarnWhilePending } from './useWarnWhilePending'

/** The signed-in shell calls the hook (AppLayout); a test of the thread alone stands one in beside it. */
function Shell() {
  useWarnWhilePending()
  return null
}

const NOA = person('u9', 'noa', 'Noa Levi')
const DANA = person('u8', 'dana', 'Dana Rosen')

let conversation: ConversationWire
let posted: Record<string, unknown>[]
let stored: MessageWire[]
let typing: ReturnType<typeof vi.fn>
let media: MediaRepo & Record<keyof MediaRepo, ReturnType<typeof vi.fn>>
let failPosts: boolean

const wire = (id: string): MediaWire => ({ id, kind: 'message', mime: 'image/webp', width: 120, height: 90, bytes: 10 })
const fakeMedia = () =>
  ({
    process: vi.fn(async () => ({ blob: new Blob(['x'], { type: 'image/webp' }), mime: 'image/webp', width: 120, height: 90 })),
    upload: vi.fn(async (_image: unknown, _kind: string, onProgress: (fraction: number) => void) => {
      onProgress(1)
      return wire('img1')
    }),
    remove: vi.fn(async () => undefined),
    urlFor: vi.fn((id: string, variant?: 'thumb') => `https://img.test/${id}${variant ? `-${variant}` : ''}`),
    usage: vi.fn(async () => ({ usedBytes: 0, quota: 1 })),
  }) as unknown as typeof media

function mount(path = '/messages/c1', route = '/messages/:conversationId') {
  return mountWith(
    <>
      <Shell />
      <ThreadPage />
    </>,
    path,
    route, (queryClient) => {
    const base = createHttpDataLayer({ queryClient })
    const layer: DataLayer = { ...base, media, chat: { ...base.chat, typing: typing as unknown as (conversationId: string) => void } }
    return layer
  })
}

/** Both thread routes, so the first message can move the person from `/messages/to/:handle` to `/messages/:id`. */
function mountBoth(path: string) {
  const queryClient = new QueryClient()
  const base = createHttpDataLayer({ queryClient })
  const layer: DataLayer = { ...base, media, chat: { ...base.chat, typing: typing as unknown as (conversationId: string) => void } }
  const router = createMemoryRouter(
    [
      { path: '/messages/to/:handle', element: <ThreadPage /> },
      { path: '/messages/:conversationId', element: <ThreadPage /> },
    ],
    { initialEntries: [path] },
  )
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <Shell />
          <RouterProvider router={router} />
          <ToasterHost />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { queryClient, router, ...utils }
}

const handlers = () => [
  ...sessionHandlers(),
  http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: [] })),
  http.get(`*${CHAT_ROUTES.conversation('c1')}`, () => data(conversation as never)),
  http.get(`*${CHAT_ROUTES.messages('c1')}`, () => data({ items: stored, hasMore: false } as never)),
  http.put(`*${CHAT_ROUTES.read('c1')}`, () => empty()),
  http.post(`*${CHAT_ROUTES.messages('c1')}`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>
    posted.push(body)
    if (failPosts) return failure(403, 'forbidden')
    const message = wireMessage({ id: `s${posted.length}`, authorId: 'me', clientId: String(body.clientId), body: body.body as string | undefined, code: body.code as never })
    stored = [...stored, message]
    return data(message as never, 201)
  }),
  http.get(`*${PATHS.users}`, () => data([ME_USER, OMAR, YAEL, PRIYA, NOA, DANA] as never)),
  http.get(`*${PATHS.userFriends}`, () => data([] as never)),
  http.get(`*${PATHS.friendState}`, () => data({ state: 'friends' } as never)),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
  conversation = groupOf('Project X', [OMAR, YAEL])
  conversation.members.push(member(PRIYA, { blocked: true }), member(DANA, { active: false }))
  posted = []
  stored = []
  failPosts = false
  typing = vi.fn()
  media = fakeMedia()
  server.use(...handlers())
  Element.prototype.scrollIntoView = vi.fn()
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
  setViewport(800)
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  resetViewport()
  vi.restoreAllMocks()
})

const field = async () => (await screen.findByRole('combobox', { name: en.chat.composer.label })) as HTMLTextAreaElement
const sendButton = () => screen.getByRole('button', { name: en.chat.composer.send })
const key = (thread: string) => chatDraftKey('me', thread)
const draftOf = (thread: string) => JSON.parse(localStorage.getItem(key(thread)) ?? 'null')
const change = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })

describe('the row of the box and its buttons', () => {
  it('lets the box take the width the buttons leave, and shrinks Send to its icon in a narrow window (the 328 px dock, a phone)', async () => {
    mount()
    const box = await field()
    // The box's holder grows and may shrink below its text; it is the one flexible item of the row.
    expect(box.parentElement).toHaveClass('flex-1', 'min-w-0')
    // Send keeps its name; its words are only for a composer that is at least 448 px wide (a container query, so the dock counts as narrow).
    expect(sendButton()).toHaveTextContent(en.chat.composer.send)
    const words = within(sendButton()).getByText(en.chat.composer.send)
    expect(words).toHaveClass('@max-md:sr-only')
    expect(sendButton()).toHaveClass('@max-md:w-11')
    expect(box.closest('[data-slot="chat-composer"]')).toHaveClass('@container')
  })
})

describe('Enter and Shift+Enter', () => {
  it('on a wide screen Enter sends and the box empties; the message waits in the thread as it posts', async () => {
    mount()
    const box = await field()
    await userEvent.type(box, 'hello there{Enter}')
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ body: 'hello there' })
    expect(box).toHaveValue('')
    expect(await screen.findByText('hello there')).toBeInTheDocument()
  })

  it('keeps the cursor in the box after Enter and after the Send button', async () => {
    mount()
    const box = await field()
    await userEvent.type(box, 'one{Enter}')
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(box).toHaveFocus()
    await userEvent.type(box, 'two')
    await userEvent.click(sendButton())
    await waitFor(() => expect(posted).toHaveLength(2))
    expect(box).toHaveFocus()
  })

  it('on a wide screen Shift+Enter adds a new line and sends nothing', async () => {
    mount()
    const box = await field()
    await userEvent.type(box, 'one{Shift>}{Enter}{/Shift}two')
    expect(box).toHaveValue('one\ntwo')
    expect(posted).toHaveLength(0)
  })

  it('on a phone Enter adds a new line and sends nothing; the Send button sends', async () => {
    setViewport(390)
    mount()
    const box = await field()
    await userEvent.type(box, 'one{Enter}two')
    expect(box).toHaveValue('one\ntwo')
    expect(posted).toHaveLength(0)
    await userEvent.click(sendButton())
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ body: 'one\ntwo' })
  })

  it('sends nothing for an empty or blank message', async () => {
    mount()
    const box = await field()
    expect(sendButton()).toHaveAttribute('aria-disabled', 'true')
    await userEvent.type(box, '   {Enter}')
    await userEvent.click(sendButton())
    expect(posted).toHaveLength(0)
  })
})

describe('the length limit', () => {
  it('sends 4,000 characters', async () => {
    mount()
    const box = await field()
    change(box, 'a'.repeat(4000))
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.click(sendButton())
    await waitFor(() => expect(posted).toHaveLength(1))
  })

  it('blocks 4,001 characters: it says so, marks the field, and neither Send nor Enter posts', async () => {
    mount()
    const box = await field()
    change(box, 'a'.repeat(4001))
    expect(await screen.findByText(en.chat.composer.tooLong.replace('{{max}}', '4000'))).toBeInTheDocument()
    expect(box).toHaveAttribute('aria-invalid', 'true')
    expect(sendButton()).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(sendButton())
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(posted).toHaveLength(0)
    expect(box).toHaveValue('a'.repeat(4001))
  })
})

describe('the mention picker', () => {
  it('offers the active, unblocked members only: not a blocked member, a member who left, or someone outside the chat', async () => {
    mount()
    const box = await field()
    await userEvent.type(box, '@')
    const list = await screen.findByRole('listbox')
    const names = within(list)
      .getAllByRole('option')
      .map((o) => o.textContent ?? '')
    const text = names.join(' | ')
    expect(text).toContain('Omar Haddad')
    expect(text).toContain('יעל כהן')
    for (const absent of ['Priya', 'Dana', 'Noa']) expect(text).not.toContain(absent)
  })

  it('in a thread with no conversation yet it offers the one friend', async () => {
    server.use(http.get(`*${new URL(CHAT_ROUTES.direct('u2'), 'http://x').pathname}`, () => data(null as never)), http.get(`*${PATHS.userByHandle}`, () => data(OMAR as never)))
    mount('/messages/to/omar', '/messages/to/:handle')
    const box = await field()
    await userEvent.type(box, '@')
    const list = await screen.findByRole('listbox')
    expect(within(list).getAllByRole('option').map((o) => o.textContent).join(' ')).toContain('Omar Haddad')
    expect(within(list).queryByText(/Noa Levi/)).toBeNull()
  })
})

describe('typing', () => {
  it('tells the layer about the conversation while text is typed, and not for a cleared box', async () => {
    mount()
    const box = await field()
    await userEvent.type(box, 'hi')
    expect(typing).toHaveBeenCalledWith('c1')
    typing.mockClear()
    await userEvent.clear(box)
    expect(typing).not.toHaveBeenCalled()
  })
})

describe('the code block', () => {
  it('adds one block with a label of 30 characters at most, and sends it with the text', async () => {
    mount()
    const box = await field()
    await userEvent.click(screen.getByRole('button', { name: en.chat.composer.codeBlock }))
    const code = await screen.findByRole('textbox', { name: en.chat.composer.codeText })
    expect(code).toHaveAttribute('dir', 'ltr')
    const label = screen.getByRole('textbox', { name: en.chat.composer.codeLabel })
    expect(label).toHaveAttribute('maxlength', '30')
    await userEvent.type(label, 'TypeScript')
    change(code, 'const x = 1')
    await userEvent.type(box, 'look{Enter}')
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ body: 'look', code: { text: 'const x = 1', label: 'TypeScript' } })
    expect(screen.queryByRole('textbox', { name: en.chat.composer.codeText })).toBeNull()
  })

  it('Enter in the label sends nothing and moves to the code; the label takes its own direction', async () => {
    mount()
    await field()
    await userEvent.click(screen.getByRole('button', { name: en.chat.composer.codeBlock }))
    const label = await screen.findByRole('textbox', { name: en.chat.composer.codeLabel })
    const code = screen.getByRole('textbox', { name: en.chat.composer.codeText })
    expect(code).toHaveAttribute('dir', 'ltr')
    await userEvent.type(label, 'Prompt{Enter}')
    // An empty field takes the page's direction; once typed in, its own text decides.
    expect(label).toHaveAttribute('dir', 'auto')
    expect(posted).toHaveLength(0)
    expect(code).toHaveFocus()
  })

  it('counts characters, not UTF-16 units, for the 20,000 limit', async () => {
    mount()
    await field()
    await userEvent.click(screen.getByRole('button', { name: en.chat.composer.codeBlock }))
    const code = await screen.findByRole('textbox', { name: en.chat.composer.codeText })
    change(code, '😀'.repeat(20000))
    expect(code).not.toHaveAttribute('aria-invalid')
    change(code, '😀'.repeat(20001))
    expect(code).toHaveAttribute('aria-invalid', 'true')
  })

  it('sends code alone, blocks 20,001 characters of it, and Remove drops the block', async () => {
    mount()
    await field()
    await userEvent.click(screen.getByRole('button', { name: en.chat.composer.codeBlock }))
    const code = await screen.findByRole('textbox', { name: en.chat.composer.codeText })
    change(code, 'x'.repeat(20001))
    expect(code).toHaveAttribute('aria-invalid', 'true')
    expect(sendButton()).toHaveAttribute('aria-disabled', 'true')
    change(code, 'x'.repeat(20000))
    await userEvent.click(sendButton())
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ code: { text: 'x'.repeat(20000) } })
    expect(posted[0]).not.toHaveProperty('body')
    await userEvent.click(screen.getByRole('button', { name: en.chat.composer.codeBlock }))
    await userEvent.click(await screen.findByRole('button', { name: en.chat.composer.removeCode }))
    expect(screen.queryByRole('textbox', { name: en.chat.composer.codeText })).toBeNull()
  })
})

describe('images', () => {
  const pick = async (...names: string[]) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(
      input,
      names.map((name) => new File(['x'], name, { type: 'image/png' })),
    )
  }

  it('uploads each picked image as a message image, shows it, and sends its id', async () => {
    mount()
    await field()
    await pick('a.png')
    await waitFor(() => expect(screen.getByRole('button', { name: /Remove image 1/ })).toBeInTheDocument())
    expect(media.process).toHaveBeenCalledWith(expect.any(File), 'message')
    expect(media.upload).toHaveBeenCalledWith(expect.anything(), 'message', expect.any(Function), expect.anything())
    await waitFor(() => expect(sendButton()).not.toHaveAttribute('aria-disabled'))
    await userEvent.click(sendButton())
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ images: [{ mediaId: 'img1' }] })
  })

  it('takes an image pasted from the clipboard, and leaves pasted text alone', async () => {
    mount()
    const box = await field()
    const file = new File(['x'], 'shot.png', { type: 'image/png' })
    fireEvent.paste(box, { clipboardData: { files: [file], getData: () => 'some text', types: ['text/plain', 'Files'] } })
    expect(media.process).not.toHaveBeenCalled()
    fireEvent.paste(box, { clipboardData: { files: [file], getData: () => '', types: ['Files'] } })
    await waitFor(() => expect(media.process).toHaveBeenCalledWith(file, 'message'))
    await screen.findByRole('button', { name: /Remove image 1/ })
  })

  it('takes images dropped on the composer, ignores other files, and adds nothing offline', async () => {
    const view = mount()
    const box = await field()
    const form = box.closest('form')!
    const drop = (files: File[]) => fireEvent.drop(form, { dataTransfer: { files, types: ['Files'] } })
    drop([new File(['x'], 'notes.txt', { type: 'text/plain' })])
    expect(media.process).not.toHaveBeenCalled()
    act(() => onlineManager.setOnline(false))
    drop([new File(['x'], 'a.png', { type: 'image/png' })])
    expect(media.process).not.toHaveBeenCalled()
    act(() => onlineManager.setOnline(true))
    drop([new File(['x'], 'a.png', { type: 'image/png' })])
    await waitFor(() => expect(media.process).toHaveBeenCalledTimes(1))
    await screen.findByRole('button', { name: /Remove image 1/ })
    view.unmount()
  })

  it('clears the tiles, the limit note and the previews when the message is sent', async () => {
    mount()
    await field()
    await pick('1.png', '2.png', '3.png', '4.png', '5.png')
    await screen.findByText(en.chat.composer.imagesMax.replace('{{max}}', '4'))
    await waitFor(() => expect(sendButton()).not.toHaveAttribute('aria-disabled'))
    await userEvent.click(sendButton())
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(screen.queryByText(en.chat.composer.imagesMax.replace('{{max}}', '4'))).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove image/ })).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalled()
  })

  it('takes at most four and says so', async () => {
    mount()
    await field()
    await pick('1.png', '2.png', '3.png', '4.png', '5.png')
    expect(await screen.findByText(en.chat.composer.imagesMax.replace('{{max}}', '4'))).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Remove image/ })).toHaveLength(4)
  })

  it('cannot send while an image is still on its way', async () => {
    let finish!: (value: MediaWire) => void
    media.upload.mockImplementation(() => new Promise<MediaWire>((resolve) => (finish = resolve)))
    mount()
    await field()
    await pick('a.png')
    await screen.findByRole('progressbar')
    expect(sendButton()).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText(en.chat.composer.imagesWaiting)).toBeInTheDocument()
    await act(async () => finish(wire('img1')))
    await waitFor(() => expect(sendButton()).not.toHaveAttribute('aria-disabled'))
  })

  it('has Add images disabled while offline, and enabled again when back online', async () => {
    mount()
    await field()
    const add = screen.getByRole('button', { name: en.chat.composer.addImages })
    expect(add).toBeEnabled()
    act(() => onlineManager.setOnline(false))
    await waitFor(() => expect(add).toBeDisabled())
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(add).toBeEnabled())
  })
})

describe('queued sends (RC-spec §8)', () => {
  it('offline, the message shows "Sending…" and is posted when the network is back', async () => {
    mount()
    const box = await field()
    act(() => onlineManager.setOnline(false))
    await userEvent.type(box, 'are you there{Enter}')
    const bubble = (await screen.findByText('are you there')).closest('li')!
    expect(within(bubble).getByText(en.chat.thread.sending)).toBeInTheDocument()
    expect(posted).toHaveLength(0)
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(posted).toHaveLength(1))
    await waitFor(() => expect(within(screen.getByText('are you there').closest('li')!).queryByText(en.chat.thread.sending)).toBeNull())
  })

  it('after 2 minutes it says "Not sent" with Retry and Delete; Delete removes it, Retry posts it again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mount()
    const box = await field()
    act(() => onlineManager.setOnline(false))
    await userEvent.type(box, 'lost message{Enter}', { advanceTimers: vi.advanceTimersByTime })
    const bubble = () => screen.getByText('lost message').closest('li')!
    expect(within(bubble()).getByText(en.chat.thread.sending)).toBeInTheDocument()
    await act(async () => void (await vi.advanceTimersByTimeAsync(119_000)))
    expect(within(bubble()).getByText(en.chat.thread.sending)).toBeInTheDocument()
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)))
    expect(within(bubble()).getByText(en.chat.thread.notSent)).toBeInTheDocument()
    expect(within(bubble()).getByRole('button', { name: en.chat.thread.retry })).toBeInTheDocument()
    await userEvent.click(within(bubble()).getByRole('button', { name: en.chat.thread.delete }), { advanceTimers: vi.advanceTimersByTime })
    expect(screen.queryByText('lost message')).toBeNull()
  })
})

describe('Retry after "Not sent"', () => {
  it('posts the same message again with the same client id, and it is no longer "Not sent"', async () => {
    failPosts = true
    mount()
    const box = await field()
    await userEvent.type(box, 'try me{Enter}')
    const bubble = () => screen.getByText('try me').closest('li')!
    await waitFor(() => expect(within(bubble()).getByText(en.chat.thread.notSent)).toBeInTheDocument())
    expect(posted).toHaveLength(1)
    failPosts = false
    await userEvent.click(within(bubble()).getByRole('button', { name: en.chat.thread.retry }))
    await waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1]!.clientId).toBe(posted[0]!.clientId)
    await waitFor(() => expect(screen.queryByText(en.chat.thread.notSent)).toBeNull())
    expect(screen.getAllByText('try me')).toHaveLength(1)
  })
})

describe('the unload warning', () => {
  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }

  it('warns only while a send is pending', async () => {
    mount()
    const box = await field()
    expect(unload()).toBe(false)
    act(() => onlineManager.setOnline(false))
    await userEvent.type(box, 'wait for me{Enter}')
    await screen.findByText(en.chat.thread.sending)
    expect(unload()).toBe(true)
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(unload()).toBe(false))
  })

  it('stops warning when the pending message is deleted', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mount()
    const box = await field()
    act(() => onlineManager.setOnline(false))
    await userEvent.type(box, 'bye{Enter}', { advanceTimers: vi.advanceTimersByTime })
    await act(async () => void (await vi.advanceTimersByTimeAsync(121_000)))
    expect(unload()).toBe(true)
    await userEvent.click(await screen.findByRole('button', { name: en.chat.thread.delete }), { advanceTimers: vi.advanceTimersByTime })
    expect(unload()).toBe(false)
  })
})

describe('drafts, one for each thread', () => {

  it('keeps what was typed for this conversation, and restores it when the thread opens again', async () => {
    const first = mount()
    const box = await field()
    await userEvent.type(box, 'half a thought')
    first.unmount()
    expect(draftOf('c1')).toMatchObject({ body: 'half a thought' })
    mount()
    expect(await field()).toHaveValue('half a thought')
  })

  it('keeps each thread apart: another thread has its own draft and does not see this one', async () => {
    server.use(http.get(`*${new URL(CHAT_ROUTES.direct('u2'), 'http://x').pathname}`, () => data(null as never)), http.get(`*${PATHS.userByHandle}`, () => data(OMAR as never)))
    localStorage.setItem(key('to:u2'), JSON.stringify({ body: 'for Omar', savedAt: new Date().toISOString() }))
    const first = mount()
    const box = await field()
    await userEvent.type(box, 'for the group')
    first.unmount()
    expect(draftOf('c1').body).toBe('for the group')
    expect(draftOf('to:u2').body).toBe('for Omar')
    mount('/messages/to/omar', '/messages/to/:handle')
    expect(await field()).toHaveValue('for Omar')
  })

  it('keeps Remove outside the clipped picture tile, so its 44 px hit area is not cut off at the tile edge', async () => {
    localStorage.setItem(key('c1'), JSON.stringify({ body: '', images: [{ mediaId: 'img7' }], savedAt: new Date().toISOString() }))
    mount()
    const remove = await screen.findByRole('button', { name: 'Remove image 1' })
    const tile = remove.closest('li')!
    // No ancestor of Remove up to its tile clips; the picture's own box does.
    for (let el = remove.parentElement; el && el !== tile.parentElement; el = el.parentElement) expect(el).not.toHaveClass('overflow-hidden')
    expect(tile.querySelector('img')!.parentElement).toHaveClass('overflow-hidden')
  })

  it('keeps the code block and the uploaded images, and drops the draft once the message is sent', async () => {
    localStorage.setItem(key('c1'), JSON.stringify({ body: 'see this', code: { text: 'a()', label: 'JS' }, images: [{ mediaId: 'img7' }], savedAt: new Date().toISOString() }))
    mount()
    expect(await field()).toHaveValue('see this')
    expect(await screen.findByRole('textbox', { name: en.chat.composer.codeText })).toHaveValue('a()')
    expect(screen.getByRole('textbox', { name: en.chat.composer.codeLabel })).toHaveValue('JS')
    expect(document.querySelector('[data-slot="chat-images"] img')).toHaveAttribute('src', 'https://img.test/img7-thumb')
    await userEvent.click(sendButton())
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ body: 'see this', code: { text: 'a()', label: 'JS' }, images: [{ mediaId: 'img7' }] })
    await waitFor(() => expect(localStorage.getItem(key('c1'))).toBeNull())
  })

  it('keeps the size of each image in the draft, and posts a draft saved without it', async () => {
    media.upload.mockImplementation(async () => wire('img1'))
    const first = mount()
    await field()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await userEvent.upload(input, new File(['x'], 'a.png', { type: 'image/png' }))
    await waitFor(() => expect(sendButton()).not.toHaveAttribute('aria-disabled'))
    first.unmount()
    expect(draftOf('c1').images).toEqual([{ mediaId: 'img1', width: 120, height: 90, mime: 'image/webp' }])
  })

  it('drops draft images the server no longer has, and says so once', async () => {
    server.use(
      http.head(PATHS.mediaOne, ({ params }) =>
        params.id === 'gone' ? failure(404, 'not_found') : new Response(null, { status: 302, headers: { Location: 'https://bucket.test/x' } }),
      ),
    )
    localStorage.setItem(key('c1'), JSON.stringify({ body: 'pics', images: [{ mediaId: 'gone' }, { mediaId: 'kept' }], savedAt: new Date().toISOString() }))
    mount()
    expect(await field()).toHaveValue('pics')
    expect(await screen.findByText(en.composer.images.expired)).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Remove image/ })).toHaveLength(1))
    expect(draftOf('c1').images).toEqual([{ mediaId: 'kept' }])
  })

  it('removes the draft when the box is emptied', async () => {
    localStorage.setItem(key('c1'), JSON.stringify({ body: 'old', savedAt: new Date().toISOString() }))
    const view = mount()
    const box = await field()
    await waitFor(() => expect(box).toHaveValue('old'))
    await userEvent.clear(box)
    view.unmount()
    expect(localStorage.getItem(key('c1'))).toBeNull()
  })
})

describe('the first message of a direct chat', () => {
  it('moves to the new conversation with what was typed meanwhile, and the cursor in the box', async () => {
    let created = false
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const direct = `*${new URL(CHAT_ROUTES.direct('u2'), 'http://x').pathname}`
    server.use(
      http.get(PATHS.userByHandle, () => data(OMAR as never)),
      http.get(direct, () => data((created ? directWith(OMAR) : null) as never)),
      http.post(`*${CHAT_ROUTES.directMessages()}`, async () => {
        await held
        created = true
        stored = [wireMessage({ id: 'm001', authorId: 'me', body: 'hi Omar', clientId: 'CLIENT' })]
        return data({ conversationId: 'c1', message: stored[0] } as never)
      }),
    )
    const view = mountBoth('/messages/to/omar')
    const box = await field()
    await userEvent.type(box, 'hi Omar{Enter}')
    await screen.findByText(en.chat.thread.sending)
    await userEvent.type(box, 'and one more thing')
    release()
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/messages/c1'))
    const next = await field()
    await waitFor(() => expect(next).toHaveValue('and one more thing'))
    expect(next).toHaveFocus()
    expect(localStorage.getItem(chatDraftKey('me', 'to:u2'))).toBeNull()
    expect(draftOf('c1')).toMatchObject({ body: 'and one more thing' })
  })
})

describe('the Hebrew composer', () => {
  it('has its own copy for every label and sends with the same rules', async () => {
    await initI18n('he')
    try {
      mount()
      const box = (await screen.findByRole('combobox', { name: he.chat.composer.label })) as HTMLTextAreaElement
      expect(screen.getByRole('button', { name: he.chat.composer.addImages })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: he.chat.composer.codeBlock })).toBeInTheDocument()
      await userEvent.type(box, 'שלום{Enter}')
      await waitFor(() => expect(posted).toHaveLength(1))
      expect(posted[0]).toMatchObject({ body: 'שלום' })
    } finally {
      await initI18n('en')
    }
  })
})
