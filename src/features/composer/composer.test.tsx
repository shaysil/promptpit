import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpDataLayer, DataProvider, type DataLayer } from '@/data'
import { INFO, OTHER, PATHS, data, failure, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { draftKey } from '@/data/http/drafts'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { handlers as proxyMocks } from '@/mocks/handlers'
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
    // The GitHub route answers from the browser mocks' fixtures; an unknown repo such as a/b is 404.
    ...proxyMocks,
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
/** Puts a whole address in a field at once, as a paste does: typing a long URL key by key is slow under jsdom. */
const pasteInto = async (field: HTMLElement, text: string) => {
  await userEvent.click(field)
  await userEvent.paste(text)
}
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

  it('shows a message, not a silently disabled Post, for an address the schema refuses', async () => {
    mount('link')
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.link.label }), 'https://github.com@evil.example/x')
    expect(await screen.findByText(en.composer.error.url)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
    await pick(en.composer.type.video)
    const field = screen.getByRole('textbox', { name: en.composer.video.label })
    await userEvent.type(field, 'https://m.vimeo.com/76979871')
    expect(await screen.findByText(en.composer.error.video)).toBeInTheDocument()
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

  it('sends a Link post to GitHub as a repo with the live site the author gave', async () => {
    mount('link')
    await ready()
    await pasteInto(screen.getByRole('textbox', { name: en.composer.link.label }), 'https://github.com/a/b/tree/main')
    await pasteInto(await screen.findByRole('textbox', { name: en.composer.repo.noLive }, { timeout: 2000 }), 'https://b.example')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()[0]!.body).toEqual({
      type: 'link',
      url: 'https://github.com/a/b/tree/main',
      repo: { owner: 'a', name: 'b', url: 'https://github.com/a/b', liveUrl: 'https://b.example', liveUrlSource: 'author' },
    })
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

  it('opened offline after an earlier visit, shows that member’s draft, keeps typing and refuses Post (§6.13)', async () => {
    // An earlier visit left the hint and a draft; now the session cannot be read.
    localStorage.setItem('pp.signedIn', INFO.user.id)
    localStorage.setItem(draftKey(INFO.user.id), JSON.stringify({ type: 'text', caption: 'From before', fields: {}, savedAt: '2026-01-01T00:00:00.000Z' }))
    act(() => onlineManager.setOnline(false))
    mount()
    expect(await screen.findByDisplayValue('From before')).toBeInTheDocument()
    await userEvent.type(caption(), ' and now')
    expect(postButton()).toBeEnabled()
    await userEvent.click(postButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(en.composer.error.offline)
    expect(creates()).toHaveLength(0)
    expect(caption()).toHaveValue('From before and now')
    expect((await layer.drafts.get(INFO.user.id))?.caption).toBe('From before and now')
  })

  it('opened offline with no earlier visit, has nobody to post as', async () => {
    act(() => onlineManager.setOnline(false))
    mount()
    await userEvent.type(caption(), 'Nobody')
    expect(postButton()).toBeDisabled()
  })

  it('does not claim the draft is saved when the device storage is full', async () => {
    server.use(http.post(`*${PATHS.posts}`, () => HttpResponse.error()))
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      mount()
      await ready()
      await userEvent.type(caption(), 'Later')
      await waitFor(() => expect(postButton()).toBeEnabled())
      await userEvent.click(postButton())
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(en.composer.error.offlineUnsaved)
      expect(alert).not.toHaveTextContent(en.composer.error.offline)
    } finally {
      setItem.mockRestore()
    }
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
    await pasteInto(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/a/b/tree/main')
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
    await pasteInto(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/a/b')
    expect(screen.queryByText(en.composer.repo.noLive)).toBeNull()
    expect(await screen.findByText(en.composer.repo.noLive, {}, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.getByText('a/b')).toHaveAttribute('dir', 'ltr')
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.repo.noLive }), 'nope')
    expect(await screen.findByText(en.composer.error.liveUrl)).toBeInTheDocument()
  })

  it('detects a repo with a Pages site: the live card shows it and the author live-site field stays hidden', async () => {
    mount('prompt')
    await ready()
    await pasteInto(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/mdn/dom-examples')
    const card = await screen.findByRole('group', { name: 'mdn/dom-examples' }, { timeout: 2000 })
    expect(await within(card).findByText(/Code examples that accompany/)).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: en.repo.openLive })).toBeInTheDocument()
    expect(screen.queryByText(en.composer.repo.noLive)).toBeNull()
  })

  it('drops an author live site typed for a repo without one once the address names a repo with a Pages site (I1)', async () => {
    mount('link')
    await ready()
    const url = screen.getByRole('textbox', { name: en.composer.link.label })
    await pasteInto(url, 'https://github.com/octocat/Hello-World')
    await pasteInto(await screen.findByRole('textbox', { name: en.composer.repo.noLive }, { timeout: 2000 }), 'https://mine.example')
    await userEvent.clear(url)
    await pasteInto(url, 'https://github.com/mdn/dom-examples')
    const card = await screen.findByRole('group', { name: 'mdn/dom-examples' }, { timeout: 2000 })
    await within(card).findByRole('button', { name: en.repo.openLive })
    await waitFor(() => expect(screen.queryByRole('textbox', { name: en.composer.repo.noLive })).toBeNull())
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()[0]!.body).toEqual({
      type: 'link',
      url: 'https://github.com/mdn/dom-examples',
      repo: { owner: 'mdn', name: 'dom-examples', url: 'https://github.com/mdn/dom-examples' },
    })
  })

  it('offline, detection cannot run: the card says so and the author live-site field is offered (I3)', async () => {
    mount('link')
    await ready()
    onlineManager.setOnline(false)
    await pasteInto(screen.getByRole('textbox', { name: en.composer.link.label }), 'https://github.com/mdn/dom-examples')
    expect(await screen.findByRole('textbox', { name: en.composer.repo.noLive }, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.getByText(en.states.offline)).toBeInTheDocument()
  })

  it('detects a repo with no live site: the card offers View code and the author live-site field appears', async () => {
    mount('link')
    await ready()
    await pasteInto(screen.getByRole('textbox', { name: en.composer.link.label }), 'https://github.com/octocat/Hello-World')
    const card = await screen.findByRole('group', { name: 'octocat/Hello-World' }, { timeout: 2000 })
    expect(await within(card).findByText('My first repository on GitHub!')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: en.repo.openLive })).toBeNull()
    expect(screen.getByRole('textbox', { name: en.composer.repo.noLive })).toBeInTheDocument()
  })

  it('shows a skeleton while GitHub is asked, and a rate-limited repo still offers the author field', async () => {
    mount('prompt')
    await ready()
    await pasteInto(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/fixture/rate-limited')
    expect(await screen.findByText(en.repo.loading, {}, { timeout: 2000 })).toBeInTheDocument()
    expect(await screen.findByText(en.repo.rateLimited)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.repo.openOnGitHub })).toHaveAttribute('href', 'https://github.com/fixture/rate-limited')
    expect(screen.getByRole('textbox', { name: en.composer.repo.noLive })).toBeInTheDocument()
  })

  // The compose dialog is `--surface` in the dark theme, the same as the box.
  it('gives the detected repository box an edge in the dark theme', async () => {
    mount('prompt')
    await ready()
    await pasteInto(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/a/b')
    const name = await screen.findByText('a/b', {}, { timeout: 2000 })
    expect(name.closest('[data-slot="repo-detected"]')).toHaveClass('bg-surface', 'dark:border', 'dark:border-line-strong')
  })

  it('keeps every text field at 16 px so iOS does not zoom in', async () => {
    mount('prompt')
    await ready()
    const fields = [...screen.getAllByRole('textbox'), screen.getByRole('combobox')]
    expect(fields.length).toBeGreaterThanOrEqual(5)
    for (const field of fields) {
      const sizes = field.className.split(/\s+/).filter((token) => /^text-(code|small|meta|label|sm|xs|base|body|name)$/.test(token))
      expect(sizes, field.id).toHaveLength(1)
      expect(['text-base', 'text-body']).toContain(sizes[0])
    }
    expect(screen.getByRole('textbox', { name: en.composer.prompt.label })).toHaveClass('font-mono', 'text-body')
  })

  it('sets the direction of a suggested model name from its letters, and leaves the field to the typist', async () => {
    server.use(http.get(`*${PATHS.models}`, () => data(['מודל פנימי'])))
    mount('prompt')
    await ready()
    const model = screen.getByRole('combobox', { name: en.composer.prompt.model })
    // Empty, the placeholder follows the page (SPEC §9).
    expect(model).not.toHaveAttribute('dir')
    await userEvent.type(model, 'x')
    expect(model).toHaveAttribute('dir', 'auto')
    await userEvent.clear(model)
    await userEvent.click(model)
    const option = await screen.findByRole('option', { name: 'מודל פנימי' })
    expect(option.querySelector('[dir]')).toHaveAttribute('dir', 'rtl')
    expect(screen.getByRole('option', { name: 'Claude Sonnet 5.5' }).querySelector('[dir]')).toHaveAttribute('dir', 'ltr')
  })

  it('refuses a repository address that names no repository', async () => {
    mount('prompt')
    await ready()
    await userEvent.type(promptBox(), 'p')
    await pasteInto(screen.getByRole('textbox', { name: en.composer.repo.label }), 'https://github.com/maya')
    expect(await screen.findByText(en.composer.error.repo)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
  })
})

describe('link previews (SPEC §6.6)', () => {
  const SITE = 'https://articles.example.com/prompt-patterns'
  const previews = () => seen.filter((r) => r.path.startsWith(PATHS.linkPreview)).map((r) => r.path)
  const linkField = () => screen.getByRole('textbox', { name: en.composer.link.label })
  const CARD = { timeout: 3000 }

  it('shows the site card 400 ms after typing stops, and posting stores it with its fetch time', async () => {
    mount('link')
    await ready()
    await pasteInto(linkField(), SITE)
    // Nothing is asked while the address is still being typed.
    expect(previews()).toEqual([])
    const card = await screen.findByRole('link', { name: /Ten prompt patterns that work/ }, CARD)
    expect(card).toHaveAttribute('href', SITE)
    expect(within(card).getByText('Example Articles')).toBeInTheDocument()
    expect(previews()).toEqual([`${PATHS.linkPreview}?url=${encodeURIComponent(SITE)}`])
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()[0]!.body).toEqual({
      type: 'link',
      url: SITE,
      preview: expect.objectContaining({
        url: SITE,
        title: 'Ten prompt patterns that work',
        siteName: 'Example Articles',
        fetchedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      }),
    })
  })

  it('shows a skeleton while the page is read', async () => {
    server.use(http.get(`*${PATHS.linkPreview}`, async () => (await delay(300), HttpResponse.json({ data: { url: SITE, title: 'Slow page', fetchedAt: '2026-12-12T10:00:00.000Z' } }))))
    mount('link')
    await ready()
    await pasteInto(linkField(), SITE)
    expect(await screen.findByText(en.composer.link.loading, {}, CARD)).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /Slow page/ }, CARD)).toBeInTheDocument()
    expect(screen.queryByText(en.composer.link.loading)).toBeNull()
  })

  it('stores nothing for an address other than the one previewed', async () => {
    mount('link')
    await ready()
    await pasteInto(linkField(), SITE)
    await screen.findByRole('link', { name: /Ten prompt patterns that work/ }, CARD)
    await userEvent.type(linkField(), 'x')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()[0]!.body).toEqual({ type: 'link', url: `${SITE}x` })
  })

  it('falls back to a plain row with the domain when the page cannot be read, and still posts', async () => {
    server.use(http.get(`*${PATHS.linkPreview}`, () => failure(502, 'upstream_error')))
    mount('link')
    await ready()
    await pasteInto(linkField(), 'https://gone.example/page')
    const row = await screen.findByRole('link', { name: /gone\.example/ }, { timeout: 5000 })
    expect(row).toHaveAttribute('href', 'https://gone.example/page')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(creates()[0]!.body).toEqual({ type: 'link', url: 'https://gone.example/page' })
  })

  it('offline, shows the plain row and says there is no preview', async () => {
    mount('link')
    await ready()
    onlineManager.setOnline(false)
    await pasteInto(linkField(), SITE)
    expect(await screen.findByText(en.composer.link.offline, {}, CARD)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /articles\.example\.com/ })).toHaveAttribute('href', SITE)
    expect(previews()).toEqual([])
  })

  it('previews a YouTube link as a player and asks the server for nothing', async () => {
    mount('link')
    await ready()
    await pasteInto(linkField(), YOUTUBE)
    expect(await screen.findByRole('button', { name: /Play YouTube video/ }, CARD)).toBeInTheDocument()
    expect(previews()).toEqual([])
  })

  it('leaves a GitHub repository to the repository card', async () => {
    mount('link')
    await ready()
    await pasteInto(linkField(), 'https://github.com/mdn/dom-examples')
    await screen.findByRole('group', { name: 'mdn/dom-examples' }, { timeout: 2000 })
    expect(previews()).toEqual([])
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

  it('is the person\'s own: a draft for one user is not restored for another', async () => {
    const view = mount()
    await ready()
    await userEvent.type(caption(), 'Maya only')
    view.unmount()
    await waitFor(async () => expect((await layer.drafts.get('me'))?.caption).toBe('Maya only'))
    server.use(
      http.get(`*${PATHS.session}`, () => HttpResponse.json({ user: { id: OTHER.id }, session: { expiresAt: null } })),
      http.get(`*${PATHS.me}`, () => data({ ...INFO, user: OTHER } as never)),
    )
    mount() // another person's session: a new data layer, the same device
    await ready()
    await waitFor(() => expect(postButton()).toBeDisabled())
    expect(caption()).toHaveValue('')
    await userEvent.type(caption(), 'Omar words')
    await waitFor(async () => expect((await layer.drafts.get(OTHER.id))?.caption).toBe('Omar words'))
    expect((await layer.drafts.get('me'))?.caption).toBe('Maya only')
  })

  it('shows the message of a restored field that cannot be posted', async () => {
    await createLayerDraft({ type: 'link', caption: '', fields: { url: 'ftp://nope.example' } })
    mount()
    expect(await screen.findByText(en.composer.error.url)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
  })

  it('stays discarded when a write was already on its way', async () => {
    const view = mount()
    await ready()
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const save = layer.drafts.save.bind(layer.drafts)
    const spy = vi.spyOn(layer.drafts, 'save').mockImplementation(async (...args) => {
      await gate
      return save(...args)
    })
    await userEvent.type(caption(), 'Gone')
    await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: DRAFT_SAVE_MS + 1500 })
    await userEvent.click(screen.getByRole('button', { name: en.composer.draft.discard }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.composer.draft.discardConfirm }))
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    release()
    await delay(50)
    expect(await layer.drafts.get('me')).toBeUndefined()
    view.unmount()
    await delay(DRAFT_SAVE_MS + 100)
    expect(await layer.drafts.get('me')).toBeUndefined()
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

async function createLayerDraft(draft: { type: 'text' | 'video' | 'link' | 'prompt'; caption: string; fields: Record<string, string> }) {
  const client = new QueryClient()
  await createHttpDataLayer({ queryClient: client }).drafts.save('me', { ...draft, savedAt: '2026-01-01T00:00:00.000Z' })
}

function mountAgain() {
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <Composer onDone={onDone} />
      </DataProvider>
    </QueryClientProvider>,
  )
}
