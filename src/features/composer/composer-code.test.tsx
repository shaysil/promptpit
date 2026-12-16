// The Code type and the market listing of the composer (MK.11; MK-spec §1, §2).
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpDataLayer, DataProvider, type DataLayer } from '@/data'
import { DATA_ROUTES } from '@shared/data-api.ts'
import { PATHS, data, failure, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import { ensureMarketStrings } from '@/i18n/market'
import en from '@/i18n/en.json'
import mk from '@/i18n/market.en.json'
import { handlers as proxyMocks } from '@/mocks/handlers'
import { Composer } from './Composer'
import { ComposerDialog } from './ComposerDialog'
import { DRAFT_SAVE_MS } from './useComposer'

let seen: Seen[]
let layer: DataLayer
const onDone = vi.fn()

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await ensureMarketStrings()
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
  onDone.mockClear()
  seen = record()
  server.use(
    ...sessionHandlers(),
    ...proxyMocks,
    http.get(`*${PATHS.models}`, () => data([])),
    http.get(`*${PATHS.marketTags}`, ({ request }) =>
      data(new URL(request.url).searchParams.get('prefix') === 're' ? [{ tag: 'react', count: 3 }, { tag: 'redux', count: 1 }] : []),
    ),
    http.post(`*${PATHS.posts}`, async ({ request }) => data(post('new', (await request.json()) as never), 201)),
  )
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

function mount(type?: 'text' | 'link' | 'prompt' | 'code') {
  const queryClient = new QueryClient()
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
const creates = () => seen.filter((r) => r.method === 'POST' && r.path === PATHS.posts)
const codeBox = () => screen.getByRole('textbox', { name: mk.composer.code.label })
const market = () => screen.getByRole('switch', { name: mk.composer.listing.switch })
const ready = () => screen.findByRole('group', { name: en.composer.type.label })
const paste = async (field: HTMLElement, text: string) => {
  await userEvent.click(field)
  await userEvent.paste(text)
}

describe('the Code type', () => {
  it('is offered with the other types and shows the code form', async () => {
    mount()
    await ready()
    await userEvent.click(screen.getByRole('button', { name: mk.composer.type.code }))
    expect(screen.getByRole('button', { name: mk.composer.type.code })).toHaveAttribute('aria-pressed', 'true')
    expect(codeBox()).toHaveAttribute('dir', 'ltr')
    expect(codeBox()).toHaveAttribute('wrap', 'off')
    expect(screen.getByRole('combobox', { name: mk.composer.code.language })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: mk.composer.code.source })).toHaveAttribute('dir', 'ltr')
  })

  it('keeps Post disabled until there is code, and says why once the box was left', async () => {
    mount('code')
    await ready()
    expect(postButton()).toBeDisabled()
    await userEvent.type(codeBox(), '   ')
    await userEvent.tab()
    expect(await screen.findByText(mk.composer.error.codeRequired)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
  })

  it('puts two spaces at the caret for Tab and keeps the caret after them', async () => {
    mount('code')
    await ready()
    await userEvent.type(codeBox(), 'ab')
    const box = codeBox() as HTMLTextAreaElement
    box.setSelectionRange(1, 1)
    await userEvent.keyboard('{Tab}')
    expect(box).toHaveValue('a  b')
    expect(box.selectionStart).toBe(3)
    expect(box.selectionEnd).toBe(3)
    expect(box).toHaveFocus()
  })

  it('replaces a selection with the two spaces', async () => {
    mount('code')
    await ready()
    await paste(codeBox(), 'abcd')
    const box = codeBox() as HTMLTextAreaElement
    box.setSelectionRange(1, 3)
    await userEvent.keyboard('{Tab}')
    expect(box).toHaveValue('a  d')
    expect(box.selectionStart).toBe(3)
  })

  it('indents each line of a selection over several lines, and keeps them selected', async () => {
    mount('code')
    await ready()
    await paste(codeBox(), 'one\ntwo\nthree')
    const box = codeBox() as HTMLTextAreaElement
    box.setSelectionRange(5, 12) // from the middle of "two" to the middle of "three"
    await userEvent.keyboard('{Tab}')
    expect(box).toHaveValue('one\n  two\n  three')
    expect([box.selectionStart, box.selectionEnd]).toEqual([4, 16])
    await userEvent.keyboard('{Tab}')
    expect(box).toHaveValue('one\n    two\n    three')
  })

  it('uses the browser text insertion when it exists, so Undo keeps working', async () => {
    const insert = vi.fn(() => true)
    Object.defineProperty(document, 'execCommand', { value: insert, configurable: true })
    try {
      mount('code')
      await ready()
      await userEvent.click(codeBox())
      await userEvent.keyboard('{Tab}')
      expect(insert).toHaveBeenCalledWith('insertText', false, '  ')
    } finally {
      Reflect.deleteProperty(document, 'execCommand')
    }
  })

  it('lets Shift+Tab leave, and Escape then Tab leave', async () => {
    mount('code')
    await ready()
    await userEvent.type(codeBox(), 'x')
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    expect(codeBox()).toHaveValue('x')
    expect(codeBox()).not.toHaveFocus()
    await userEvent.click(codeBox())
    await userEvent.keyboard('{Escape}{Tab}')
    expect(codeBox()).toHaveValue('x')
    expect(codeBox()).not.toHaveFocus()
    // Typing again takes the Tab key back.
    await userEvent.click(codeBox())
    await userEvent.keyboard('{Escape}y{Tab}')
    expect(codeBox()).toHaveValue('xy  ')
  })

  it('counts code points: 20,000 emoji post, 20,001 are refused with the limit', async () => {
    mount('code')
    await ready()
    fireEvent.change(codeBox(), { target: { value: '😀'.repeat(20000) } })
    expect(screen.getByText('20000 / 20000')).toBeInTheDocument()
    expect(postButton()).toBeEnabled()
    fireEvent.change(codeBox(), { target: { value: '😀'.repeat(20001) } })
    fireEvent.blur(codeBox())
    expect(await screen.findByText(en.composer.error.tooLong.replace('{{max}}', '20000'))).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
  })

  it('suggests languages, accepts free text, and sends the code as typed', async () => {
    mount('code')
    await ready()
    const code = '\tif (a) {\n\t  go()  \n\t}\n'
    fireEvent.change(codeBox(), { target: { value: code } })
    const language = screen.getByRole('combobox', { name: mk.composer.code.language })
    await userEvent.type(language, 'type')
    await userEvent.click(await screen.findByRole('option', { name: 'TypeScript' }))
    expect(language).toHaveValue('TypeScript')
    await paste(screen.getByRole('textbox', { name: mk.composer.code.source }), 'https://gist.github.com/a/1')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]!.body).toEqual({ type: 'code', code, language: 'TypeScript', sourceUrl: 'https://gist.github.com/a/1' })
  })

  it('refuses a source that is not GitHub', async () => {
    mount('code')
    await ready()
    await userEvent.type(codeBox(), 'x')
    await paste(screen.getByRole('textbox', { name: mk.composer.code.source }), 'https://gitlab.com/a/b')
    await userEvent.tab()
    expect(await screen.findByText(mk.composer.error.sourceUrl)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
  })
})

describe('the market switch', () => {
  it('shows for a prompt and a code post, and for a link only with a repository', async () => {
    mount('text')
    await ready()
    expect(screen.queryByRole('switch', { name: mk.composer.listing.switch })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: en.composer.type.prompt }))
    expect(market()).not.toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: mk.composer.type.code }))
    expect(market()).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: en.composer.type.link }))
    expect(screen.queryByRole('switch', { name: mk.composer.listing.switch })).toBeNull()
    await paste(screen.getByRole('textbox', { name: en.composer.link.label }), 'https://example.com/a')
    expect(screen.queryByRole('switch', { name: mk.composer.listing.switch })).toBeNull()
    await userEvent.clear(screen.getByRole('textbox', { name: en.composer.link.label }))
    await paste(screen.getByRole('textbox', { name: en.composer.link.label }), 'https://github.com/mdn/dom-examples')
    expect(market()).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: en.composer.type.video }))
    expect(screen.queryByRole('switch', { name: mk.composer.listing.switch })).toBeNull()
  })

  it('shows no listing fields while off, and disables Post while the title is empty once on', async () => {
    mount('code')
    await ready()
    await userEvent.type(codeBox(), 'x')
    await waitFor(() => expect(postButton()).toBeEnabled())
    expect(screen.queryByRole('textbox', { name: mk.composer.listing.title })).toBeNull()
    await userEvent.click(market())
    expect(market()).toBeChecked()
    expect(postButton()).toBeDisabled()
    await userEvent.type(screen.getByRole('textbox', { name: mk.composer.listing.title }), 'Debounce hook')
    // The category is still missing.
    expect(postButton()).toBeDisabled()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: mk.composer.listing.category }), 'code_snippets')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(market())
    expect(screen.queryByRole('textbox', { name: mk.composer.listing.title })).toBeNull()
    expect(postButton()).toBeEnabled()
  })

  it('names the missing title and category after the fields were left', async () => {
    mount('code')
    await ready()
    await userEvent.type(codeBox(), 'x')
    await userEvent.click(market())
    const title = screen.getByRole('textbox', { name: mk.composer.listing.title })
    await userEvent.click(title)
    await userEvent.tab()
    expect(await screen.findByText(mk.composer.error.listingTitle)).toBeInTheDocument()
    expect(title).toHaveAttribute('aria-invalid', 'true')
  })

  it('offers Templates only for a template repository, and every other category', async () => {
    mount('code')
    await ready()
    await userEvent.click(market())
    const options = screen.getAllByRole('option').map((option) => option.textContent)
    expect(options).toContain(mk.market.category.code_snippets)
    expect(options).toContain(mk.market.category.scripts_tools)
    expect(options).not.toContain(mk.market.category.templates)
  })

  it('sends the listing with the post in one request', async () => {
    mount('code')
    await ready()
    await userEvent.type(codeBox(), 'export const x = 1')
    await userEvent.click(market())
    await userEvent.type(screen.getByRole('textbox', { name: mk.composer.listing.title }), '  Constant  ')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: mk.composer.listing.category }), 'code_snippets')
    const tags = screen.getByRole('combobox', { name: mk.composer.listing.tags })
    await userEvent.type(tags, 'React{Enter}שָׁלוֹם,')
    await userEvent.type(screen.getByRole('textbox', { name: mk.composer.listing.notes }), 'Use it first')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]!.body).toEqual({
      type: 'code',
      code: 'export const x = 1',
      listing: { title: 'Constant', category: 'code_snippets', tags: ['react', 'שלום'], notes: 'Use it first' },
    })
  })

  it('lists a prompt post too', async () => {
    mount('prompt')
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.prompt.label }), 'Be brief')
    await userEvent.click(market())
    await userEvent.type(screen.getByRole('textbox', { name: mk.composer.listing.title }), 'Brief')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: mk.composer.listing.category }), 'prompts')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]!.body).toMatchObject({ type: 'prompt', listing: { title: 'Brief', category: 'prompts', tags: [] } })
  })
})

describe('the Templates category', () => {
  const info = (isTemplate: boolean) =>
    http.get(`*${new URL(DATA_ROUTES.githubRepo('o', 'r'), 'http://localhost').pathname}`, ({ request }) => {
      const query = new URL(request.url).searchParams
      const [owner, name] = [query.get('owner')!, query.get('repo')!]
      return data({
        owner,
        name,
        fullName: `${owner}/${name}`,
        url: `https://github.com/${owner}/${name}`,
        description: null,
        language: null,
        stars: 0,
        pushedAt: '2026-01-01T00:00:00Z',
        defaultBranch: 'main',
        homepage: null,
        hasPages: false,
        live: null,
        ...(isTemplate ? { isTemplate: true } : {}),
      })
    })

  async function listLink(isTemplate: boolean) {
    server.use(info(isTemplate))
    mount('link')
    await ready()
    await paste(screen.getByRole('textbox', { name: en.composer.link.label }), 'https://github.com/acme/starter')
    await userEvent.click(await screen.findByRole('switch', { name: mk.composer.listing.switch }))
    return screen.getByRole('combobox', { name: mk.composer.listing.category })
  }

  it('is offered for a template repository, and a post can use it', async () => {
    const category = await listLink(true)
    await waitFor(() => expect(within(category).getByRole('option', { name: mk.market.category.templates })).toBeInTheDocument())
    await userEvent.selectOptions(category, 'templates')
    await userEvent.type(screen.getByRole('textbox', { name: mk.composer.listing.title }), 'Starter')
    await waitFor(() => expect(postButton()).toBeEnabled())
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]!.body).toMatchObject({ type: 'link', listing: { title: 'Starter', category: 'templates' } })
  })

  it('is not offered for another repository', async () => {
    const category = await listLink(false)
    await waitFor(() => expect(seen.some((r) => r.path.includes('/github/repo'))).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(within(category).queryByRole('option', { name: mk.market.category.templates })).toBeNull()
  })
})

describe('the Escape key in the code box', () => {
  it('frees Tab first and closes the dialog only on the second press', async () => {
    const onClose = vi.fn()
    const queryClient = new QueryClient()
    layer = createHttpDataLayer({ queryClient })
    render(
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={layer}>
          <ComposerDialog overlay={{ view: 'compose', type: 'code' }} onClose={onClose} />
        </DataProvider>
      </QueryClientProvider>,
    )
    const box = await screen.findByRole('textbox', { name: mk.composer.code.label })
    await userEvent.click(box)
    await userEvent.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })
})

describe('the tags', () => {
  async function open() {
    mount('code')
    await ready()
    await userEvent.click(market())
    return screen.getByRole('combobox', { name: mk.composer.listing.tags })
  }

  it('become chips with Enter or a comma, in lower case, once each, and go with their button', async () => {
    const tags = await open()
    await userEvent.type(tags, 'React{Enter}react,Node-JS,')
    expect(screen.getByRole('button', { name: 'Remove tag react' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove tag node-js' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Remove tag/ })).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Remove tag react' }))
    expect(screen.queryByRole('button', { name: 'Remove tag react' })).toBeNull()
  })

  it('refuse a sixth tag and say the limit', async () => {
    const tags = await open()
    await userEvent.type(tags, 'a,b,c,d,e,')
    expect(screen.getAllByRole('button', { name: /^Remove tag/ })).toHaveLength(5)
    await userEvent.type(tags, 'f{Enter}')
    expect(screen.getAllByRole('button', { name: /^Remove tag/ })).toHaveLength(5)
    expect(tags).toHaveValue('f')
    expect(screen.getByText('Up to 5 tags.')).toHaveClass('text-danger')
  })

  it('refuse text that is not a tag and keep it to fix', async () => {
    const tags = await open()
    await userEvent.type(tags, 'C#{Enter}')
    expect(screen.queryAllByRole('button', { name: /^Remove tag/ })).toHaveLength(0)
    expect(tags).toHaveValue('C#')
    expect(screen.getByText(mk.composer.error.tagInvalid)).toBeInTheDocument()
  })

  it('suggest known tags as the person types, and add the chosen one', async () => {
    const tags = await open()
    await userEvent.type(tags, 're')
    const option = await screen.findByRole('option', { name: 'react' })
    expect(screen.getByRole('option', { name: 'redux' })).toBeInTheDocument()
    await userEvent.click(option)
    expect(screen.getByRole('button', { name: 'Remove tag react' })).toBeInTheDocument()
    expect(tags).toHaveValue('')
  })

  it('ask for nothing while the switch is off', async () => {
    mount('code')
    await ready()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(seen.filter((r) => r.path === PATHS.marketTags)).toHaveLength(0)
  })
})

describe('the draft', () => {
  it('keeps the listing fields and restores them', async () => {
    const view = mount('code')
    await ready()
    await userEvent.type(codeBox(), 'x')
    await userEvent.click(market())
    await userEvent.type(screen.getByRole('textbox', { name: mk.composer.listing.title }), 'Saved title')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: mk.composer.listing.category }), 'scripts_tools')
    await userEvent.type(screen.getByRole('combobox', { name: mk.composer.listing.tags }), 'cli{Enter}')
    await waitFor(async () => expect((await layer.drafts.get('me'))?.listing?.title).toBe('Saved title'), { timeout: DRAFT_SAVE_MS * 6 })
    expect((await layer.drafts.get('me'))?.listing).toEqual({ on: true, title: 'Saved title', category: 'scripts_tools', tags: ['cli'], notes: '' })
    view.unmount()
    mount()
    expect(await screen.findByDisplayValue('Saved title')).toBeInTheDocument()
    expect(market()).toBeChecked()
    expect(screen.getByRole('combobox', { name: mk.composer.listing.category })).toHaveValue('scripts_tools')
    expect(screen.getByRole('button', { name: 'Remove tag cli' })).toBeInTheDocument()
    expect(codeBox()).toHaveValue('x')
  })
})

describe('when the send fails', () => {
  async function fill() {
    mount('code')
    await ready()
    await userEvent.type(codeBox(), 'x')
    await waitFor(() => expect(postButton()).toBeEnabled())
  }

  it('says the listing limit apart from the post limit', async () => {
    server.use(http.post(`*${PATHS.posts}`, () => failure(429, 'rate_limited', 'listing_rate')))
    await fill()
    await userEvent.click(postButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(mk.composer.error.listingRate)
  })

  it('keeps the post limit message for a rate limit without the listing reason', async () => {
    server.use(http.post(`*${PATHS.posts}`, () => failure(429, 'rate_limited')))
    await fill()
    await userEvent.click(postButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(en.composer.error.rateLimited)
  })

  it('says a post that cannot be listed cannot be listed, not that an image expired', async () => {
    server.use(http.post(`*${PATHS.posts}`, () => failure(400, 'invalid_input', 'not_listable')))
    await fill()
    await userEvent.click(postButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(mk.composer.error.notListable)
  })
})
