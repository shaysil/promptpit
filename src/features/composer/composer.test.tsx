import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpDataLayer, DataProvider, type DataLayer } from '@/data'
import { PATHS, data, failure, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { Composer } from './Composer'
import { DRAFT_SAVE_MS } from './useComposer'

let seen: Seen[]
let layer: DataLayer
let queryClient: QueryClient
const onDone = vi.fn()

const YOUTUBE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
  onDone.mockClear()
  seen = record()
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.models}`, () => data([])),
    http.post(`*${PATHS.posts}`, async ({ request }) => data(post('new', (await request.json()) as never), 201)),
  )
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

function mount(type?: 'text' | 'video' | 'link' | 'prompt') {
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient })
  return render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <Composer initialType={type} onDone={onDone} />
      </DataProvider>
    </QueryClientProvider>,
  )
}

const postButton = () => screen.getByRole('button', { name: en.composer.post })
const caption = () => screen.getByRole('textbox', { name: /your post|caption/i })
const creates = () => seen.filter((r) => r.method === 'POST' && r.path === PATHS.posts)
const pick = (name: string) => userEvent.click(screen.getByRole('button', { name }))
async function ready() {
  // The person is known once the session answers; Post can only be enabled after that.
  await screen.findByRole('group', { name: en.composer.type.label })
}

describe('the type switcher', () => {
  it('offers the types and keeps the caption when switching', async () => {
    mount()
    await ready()
    await userEvent.type(caption(), 'My words')
    await pick(en.composer.type.video)
    expect(screen.getByRole('button', { name: en.composer.type.video })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('textbox', { name: en.composer.caption.optional })).toHaveValue('My words')
    await pick(en.composer.type.link)
    expect(screen.getByRole('textbox', { name: en.composer.caption.optional })).toHaveValue('My words')
  })

  it('preselects the type it is given', async () => {
    mount('link')
    await ready()
    expect(screen.getByRole('textbox', { name: en.composer.link.label })).toBeInTheDocument()
  })
})

describe('validation', () => {
  it('keeps Post disabled until a text post has words', async () => {
    mount()
    await ready()
    expect(postButton()).toBeDisabled()
    await userEvent.type(caption(), '   ')
    expect(postButton()).toBeDisabled()
    await userEvent.type(caption(), 'Hi')
    await waitFor(() => expect(postButton()).toBeEnabled())
  })

  it('accepts a Vimeo URL with a hash and refuses a plain video file', async () => {
    mount('video')
    await ready()
    const field = screen.getByRole('textbox', { name: en.composer.video.label })
    await userEvent.type(field, 'https://example.com/v.mp4')
    expect(await screen.findByText(en.composer.error.video)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
    await userEvent.clear(field)
    await userEvent.type(field, 'https://vimeo.com/76979871/abc123')
    expect(screen.queryByText(en.composer.error.video)).toBeNull()
    await waitFor(() => expect(postButton()).toBeEnabled())
    // The player it will become, with nothing loaded from the provider yet.
    expect(document.querySelector('iframe')).toBeNull()
    expect(screen.getByRole('button', { name: /play/i })).toBeInTheDocument()
  })

  it('needs an http or https address for a link', async () => {
    mount('link')
    await ready()
    const field = screen.getByRole('textbox', { name: en.composer.link.label })
    await userEvent.type(field, 'ftp://a.example')
    expect(await screen.findByText(en.composer.error.url)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
  })

  it('counts the caption in code points and refuses one past the limit', async () => {
    mount()
    await ready()
    fireEvent.change(caption(), { target: { value: '😀'.repeat(4001) } })
    expect(screen.getByText('4001 / 5000')).toBeInTheDocument()
    expect(postButton()).toBeEnabled()
    fireEvent.change(caption(), { target: { value: '😀'.repeat(5001) } })
    expect(screen.getByText('5001 / 5000')).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
  })
})

describe('sending', () => {
  it('posts a text post once, toasts, clears the draft and closes', async () => {
    mount()
    await ready()
    await userEvent.type(caption(), 'Hello cohort')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()).toHaveLength(1)
    expect(creates()[0]!.body).toEqual({ type: 'text', caption: 'Hello cohort' })
    expect(await layer.drafts.get('me')).toBeUndefined()
  })

  it('sends a video post with the provider, id and the typed link', async () => {
    mount('video')
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.video.label }), YOUTUBE)
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]!.body).toEqual({ type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: YOUTUBE } })
  })

  it('sends one request for a double click', async () => {
    server.use(http.post(`*${PATHS.posts}`, async () => (await delay(60), data(post('new'), 201))))
    mount()
    await ready()
    await userEvent.type(caption(), 'Once')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.dblClick(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()).toHaveLength(1)
  })

  it('sends one request for clicks that arrive before React re-renders, and for Enter twice', async () => {
    server.use(http.post(`*${PATHS.posts}`, async () => (await delay(60), data(post('new'), 201))))
    mount('link')
    await ready()
    const field = screen.getByRole('textbox', { name: en.composer.link.label })
    await userEvent.type(field, 'https://a.example/x')
    await waitFor(() => expect(postButton()).toBeEnabled())
    // Two events in the same task: the button is not yet disabled for the second.
    const button = postButton()
    act(() => {
      fireEvent.click(button)
      fireEvent.click(button)
    })
    await userEvent.type(field, '{Enter}{Enter}')
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()).toHaveLength(1)
  })

  it('does not post again after the post succeeded', async () => {
    mount()
    await ready()
    await userEvent.type(caption(), 'Once')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    fireEvent.submit(postButton().closest('form')!)
    await delay(20)
    expect(creates()).toHaveLength(1)
  })

  it('keeps the typed caption as the draft when the session has ended (nothing is posted)', async () => {
    server.use(http.post(`*${PATHS.posts}`, () => failure(401, 'unauthenticated')))
    mount()
    await ready()
    await userEvent.type(caption(), 'Do not lose me')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    expect(await screen.findByText(en.composer.error.signedOut)).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
    // The same person comes back (the guard sent them to sign in and returned them here).
    const saved = await layer.drafts.get('me')
    expect(saved?.caption).toBe('Do not lose me')
    mountAgain()
    expect(await screen.findByDisplayValue('Do not lose me')).toBeInTheDocument()
  })

  it('says the person is offline and keeps the composer open', async () => {
    server.use(http.post(`*${PATHS.posts}`, () => HttpResponse.error()))
    mount()
    await ready()
    await userEvent.type(caption(), 'Later')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(en.composer.error.offline)
    expect(onDone).not.toHaveBeenCalled()
    expect(caption()).toHaveValue('Later')
    expect((await layer.drafts.get('me'))?.caption).toBe('Later')
  })

  it('says to wait when posting too fast, and allows another try', async () => {
    server.use(http.post(`*${PATHS.posts}`, () => failure(429, 'rate_limited')))
    mount()
    await ready()
    await userEvent.type(caption(), 'Fast')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(en.composer.error.rateLimited)
    expect(onDone).not.toHaveBeenCalled()
    await waitFor(() => expect(postButton()).toBeEnabled())
  })
})

describe('the draft', () => {
  it('is saved 500 ms after the last change', async () => {
    mount()
    await ready()
    await userEvent.type(caption(), 'Draft me')
    expect(await layer.drafts.get('me')).toBeUndefined()
    await waitFor(async () => expect((await layer.drafts.get('me'))?.caption).toBe('Draft me'), { timeout: DRAFT_SAVE_MS + 1500 })
    expect(await screen.findByText(en.composer.draft.saved)).toBeInTheDocument()
  })
})

describe('prompt posts', () => {
  const promptBox = () => screen.getByRole('textbox', { name: en.composer.prompt.label })

  it('require the prompt text', async () => {
    mount('prompt')
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.caption.optional }), 'Only a caption')
    expect(postButton()).toBeDisabled()
    await userEvent.type(promptBox(), 'Explain this')
    await waitFor(() => expect(postButton()).toBeEnabled())
  })

  it('sends the prompt, model, output and repo, and then suggests the model it used', async () => {
    let used: string[] = []
    server.use(
      http.get(`*${PATHS.models}`, () => data(used)),
      http.post(`*${PATHS.posts}`, async ({ request }) => {
        used = ['Custom X']
        return data(post('new', (await request.json()) as never), 201)
      }),
    )
    mount('prompt')
    await ready()
    await userEvent.type(promptBox(), 'Explain this')
    const model = screen.getByRole('combobox', { name: en.composer.prompt.model })
    await userEvent.type(model, 'Custom X')
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.prompt.output }), '# Done')
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/a/b/tree/main')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()[0]!.body).toEqual({
      type: 'prompt',
      prompt: 'Explain this',
      model: 'Custom X',
      output: '# Done',
      repo: { owner: 'a', name: 'b', url: 'https://github.com/a/b' },
    })
    await userEvent.clear(model)
    expect(await screen.findByRole('option', { name: 'Custom X' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Claude Sonnet 5.5' })).toBeInTheDocument()
  })

  it('picks a suggestion with the keyboard and keeps free text', async () => {
    mount('prompt')
    await ready()
    const model = screen.getByRole('combobox', { name: en.composer.prompt.model })
    await userEvent.click(model)
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(model).toHaveValue('Claude Sonnet 5.5')
    expect(creates()).toHaveLength(0)
    await userEvent.clear(model)
    await userEvent.type(model, 'My own model')
    expect(model).toHaveValue('My own model')
  })

  it('shows the repository tile after the pause, with the optional live site field', async () => {
    mount('prompt')
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/a/b')
    expect(screen.queryByText(en.composer.repo.noLive)).toBeNull()
    expect(await screen.findByText(en.composer.repo.noLive, {}, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.getByText('a/b')).toHaveAttribute('dir', 'ltr')
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.repo.noLive }), 'nope')
    expect(await screen.findByText(en.composer.error.liveUrl)).toBeInTheDocument()
  })

  it('refuses a repository address that names no repository', async () => {
    mount('prompt')
    await ready()
    await userEvent.type(promptBox(), 'p')
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/maya')
    expect(await screen.findByText(en.composer.error.repo)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
  })
})

describe('draft handling', () => {
  it('is restored after the composer unmounts and mounts again', async () => {
    const view = mount('prompt')
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.prompt.label }), 'Keep this prompt')
    // Leaving at once still writes what is waiting.
    view.unmount()
    await waitFor(async () => expect((await layer.drafts.get('me'))?.fields.prompt).toBe('Keep this prompt'))
    mountAgain()
    expect(await screen.findByDisplayValue('Keep this prompt')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.composer.type.prompt })).toHaveAttribute('aria-pressed', 'true')
  })

  it('is removed by Discard, after the dialog asks', async () => {
    mount()
    await ready()
    await userEvent.type(caption(), 'Throw away')
    await waitFor(async () => expect(await layer.drafts.get('me')).toBeDefined(), { timeout: 2500 })
    await userEvent.click(screen.getByRole('button', { name: en.composer.draft.discard }))
    const dialog = await screen.findByRole('dialog')
    expect(await layer.drafts.get('me')).toBeDefined()
    await userEvent.click(within(dialog).getByRole('button', { name: en.composer.draft.discardConfirm }))
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(await layer.drafts.get('me')).toBeUndefined()
    expect(creates()).toHaveLength(0)
  })

  it('says the device storage is full, and Post still creates the post', async () => {
    const quota = new DOMException('full', 'QuotaExceededError')
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw quota
    })
    try {
      mount()
      await ready()
      await userEvent.type(caption(), 'Too big for storage')
      expect(await screen.findByText(en.composer.draft.quota, {}, { timeout: 2500 })).toBeInTheDocument()
      await userEvent.click(postButton())
      await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
      expect(creates()).toHaveLength(1)
    } finally {
      setItem.mockRestore()
    }
  })
})

function mountAgain() {
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <Composer onDone={onDone} />
      </DataProvider>
    </QueryClientProvider>,
  )
}
