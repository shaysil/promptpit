// Editing and deleting a post from its card (SPEC §6.4.4): the feed with the overlay host and the toasts around it.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { OverlayHost } from '@/app/OverlayHost'
import { Toaster } from '@/components/ui/sonner'
import { createHttpDataLayer, DataProvider } from '@/data'
import { CHAT_ROUTES } from '@shared/chat-api.ts'
import { INFO, ME, OTHER, PATHS, data, empty, failure, page, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { Post } from '@/data/types'
import { ThemeProvider } from '@/design/theme'
import { PostFeed } from '@/features/feed/PostFeed'
import { initI18n } from '@/i18n'
import { ensureMarketStrings } from '@/i18n/market'
import en from '@/i18n/en.json'
import mk from '@/i18n/market.en.json'

let posts: Post[]
let seen: Seen[]

const sent = (method: string) => seen.filter((r) => r.method === method)
const mine = (extra: Record<string, unknown> = {}) => post('p1', { caption: 'First words', ...extra } as Partial<Post>)
const asAdmin = () => http.get(`*${PATHS.me}`, () => data({ ...INFO, user: { ...ME, role: 'admin' as const } } as never))

/** The server's PATCH: applies the body to the post and marks it edited. */
const patching = () =>
  http.patch(`*${PATHS.post}`, async ({ request, params }) => {
    const patch = (await request.json()) as Record<string, string>
    const next = { ...posts.find((p) => p.id === params.id)!, ...patch, editedAt: '2026-01-05T00:00:00.000Z' } as Post
    posts = posts.map((p) => (p.id === next.id ? next : p))
    return data(next as never)
  })

const handlers = () => [
  ...sessionHandlers(),
  http.get(`*${PATHS.feed}`, () => data(page(posts, { authors: { me: ME, u2: OTHER } }) as never)),
  http.get(`*${PATHS.post}`, ({ params }) => {
    const found = posts.find((p) => p.id === params.id)
    return found ? data({ ...found, latestLiker: {} } as never) : failure(404, 'not_found')
  }),
  http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
  http.get(`*${PATHS.user}`, ({ params }) => data((params.id === 'me' ? ME : OTHER) as never)),
  http.get(`*${PATHS.models}`, () => data([])),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await ensureMarketStrings()
  // The dialog, the more menu, the Delete confirmation and the markdown output are lazy chunks (react-markdown and Base UI
  // menu load from disk in 2 to 4 s cold): warm them once, so no test pays the cold load. Without this, the first test to
  // open a menu or show an output took 6 to 11 s (measured), and went past its 15 s limit under load.
  await Promise.all([
    import('./EditPostDialog'),
    import('./PostMenuPopup'),
    import('@/components/ConfirmDialog'),
    import('./OutputMarkdown'),
  ])
})
afterAll(() => server.close())
beforeEach(() => {
  posts = [mine(), post('p2', { authorId: 'u2', caption: 'Not mine' })]
  server.use(...handlers())
  seen = record()
})
afterEach(() => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

function open(entry = '/?tab=everyone') {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <Outlet />
            <OverlayHost />
          </>
        ),
        children: [{ path: '/', element: <PostFeed tab="everyone" filter="all" /> }],
      },
    ],
    { initialEntries: [entry] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <Toaster />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return router
}

const card = async (text: string) => (await screen.findByText(text)).closest('article')!
async function choose(item: string, text = 'First words') {
  await userEvent.click(within(await card(text)).getByRole('button', { name: en.post.more }))
  await userEvent.click(await screen.findByRole('menuitem', { name: item }))
}
const editDialog = () => screen.findByRole('dialog', { name: en.post.edit })
// The caption is a mention input, so its role is combobox.
const CAPTIONS = [en.composer.caption.text, en.composer.caption.optional]
const box = (dialog: HTMLElement, name: string) => within(dialog).getByRole(CAPTIONS.includes(name) ? 'combobox' : 'textbox', { name })
const save = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: en.common.save })
async function retype(element: HTMLElement, value: string) {
  await userEvent.clear(element)
  if (value) await userEvent.type(element, value)
}

describe('the more menu', () => {
  it('offers the author Edit, Send in a message and Delete, and another person’s post only Send in a message', async () => {
    open()
    await userEvent.click(within(await card('Not mine')).getByRole('button', { name: en.post.more }))
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([en.post.share])
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await userEvent.click(within(await card('First words')).getByRole('button', { name: en.post.more }))
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([en.post.edit, en.post.share, en.post.delete])
  })

  it('offers an admin Send in a message and Delete, but no Edit, on another person’s post', async () => {
    server.use(asAdmin())
    open()
    await userEvent.click(within(await card('Not mine')).getByRole('button', { name: en.post.more }))
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([en.post.share, en.post.delete])
  })

  it('Send in a message opens the share picker: ?view=share&post=<id> (RC.18)', async () => {
    server.use(
      http.get(`*${CHAT_ROUTES.conversations()}`, () => data({ items: [] } as never)),
      http.get(`*${PATHS.userFriends}`, () => data([] as never)),
    )
    const router = open()
    await choose(en.post.share, 'Not mine')
    expect(await screen.findByRole('dialog', { name: en.chat.share.title })).toBeInTheDocument()
    expect(router.state.location.search).toBe('?tab=everyone&view=share&post=p2')
  })
})

describe('the share picker and focus (RC.18)', () => {
  it('Escape closes the picker, and the focus returns to the card\'s More button', async () => {
    server.use(
      http.get(`*${CHAT_ROUTES.conversations()}`, () => data({ items: [] } as never)),
      http.get(`*${PATHS.userFriends}`, () => data([] as never)),
    )
    const router = open()
    await choose(en.post.share, 'Not mine')
    await screen.findByRole('dialog', { name: en.chat.share.title })
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.search).toBe('?tab=everyone')
    const more = within(await card('Not mine')).getByRole('button', { name: en.post.more })
    await waitFor(() => expect(more).toHaveFocus())
  })
})

describe('the more button before its menu has loaded (SPEC §10.2)', () => {
  const more = async () => within(await card('First words')).getByRole('button', { name: en.post.more })

  it.each([
    ['ArrowDown', '{ArrowDown}', en.post.edit],
    ['Enter', '{Enter}', en.post.edit],
    ['Space', ' ', en.post.edit],
    ['ArrowUp', '{ArrowUp}', en.post.delete],
  ])('%s opens the menu with focus on the %s item', async (_key, keys, focused) => {
    open()
    ;(await more()).focus()
    await userEvent.keyboard(keys)
    await waitFor(() => expect(screen.getByRole('menuitem', { name: focused })).toHaveFocus())
  })

  it('moves focus into the menu only the first time: a later Enter does not jump to the item ArrowUp chose', async () => {
    open()
    ;(await more()).focus()
    await userEvent.keyboard('{ArrowUp}')
    await waitFor(() => expect(screen.getByRole('menuitem', { name: en.post.delete })).toHaveFocus())
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    const trigger = await more()
    await waitFor(() => expect(trigger).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    await screen.findByRole('menu')
    expect(screen.getByRole('menuitem', { name: en.post.delete })).not.toHaveFocus()
  })
})

describe('editing', () => {
  it('saves a new caption, and the card shows it with "edited"', async () => {
    server.use(patching())
    const router = open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    expect(router.state.location.search).toBe('?tab=everyone&view=edit&post=p1')
    const caption = await waitFor(() => box(dialog, en.composer.caption.text))
    await waitFor(() => expect(caption).toHaveFocus())
    expect(caption).toHaveValue('First words')
    expect(caption).toHaveAttribute('dir', 'auto')
    await retype(caption, 'Better words')
    await userEvent.click(save(dialog))
    const updated = await card('Better words')
    expect(within(updated).getByText(en.post.edited)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.search).toBe('?tab=everyone')
    expect(await screen.findByText(en.post.saved)).toBeInTheDocument()
    expect(sent('PATCH').map((r) => r.body)).toEqual([{ caption: 'Better words' }])
  })

  // `dir="auto"` of an empty field is left to right, which turns a Hebrew placeholder around.
  it('leaves an empty field to the page’s direction, and to the typist once something is in it', async () => {
    posts = [mine({ type: 'prompt', prompt: 'Do it' })]
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    const model = await within(dialog).findByRole('combobox', { name: en.composer.prompt.model })
    const output = box(dialog, en.composer.prompt.output)
    const caption = box(dialog, en.composer.caption.optional)
    expect(caption).toHaveAttribute('dir', 'auto')
    for (const field of [model, output]) expect(field).not.toHaveAttribute('dir')
    await retype(caption, '')
    expect(caption).not.toHaveAttribute('dir')
    for (const field of [model, output, caption]) {
      await userEvent.type(field, 'x')
      expect(field).toHaveAttribute('dir', 'auto')
      await userEvent.clear(field)
      expect(field).not.toHaveAttribute('dir')
    }
  })

  // The dialog's own background is `--surface` in the dark theme, the same as the output field's.
  it('gives the output field an edge in the dark theme', async () => {
    posts = [mine({ type: 'prompt', prompt: 'Do it' })]
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    const output = await within(dialog).findByRole('textbox', { name: en.composer.prompt.output })
    expect(output.parentElement).toHaveClass('bg-surface', 'dark:border', 'dark:border-line-strong')
  })

  it('edits the prompt, model and output of a prompt post; the type, and the repository, stay', async () => {
    posts = [mine({ type: 'prompt', prompt: 'Do it', model: 'Claude', output: 'Done' })]
    server.use(patching())
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    const prompt = await waitFor(() => box(dialog, en.composer.prompt.label))
    expect(prompt).toHaveValue('Do it')
    expect(prompt).toHaveAttribute('dir', 'ltr')
    expect(within(dialog).getByRole('combobox', { name: en.composer.prompt.model })).toHaveValue('Claude')
    expect(box(dialog, en.composer.prompt.output)).toHaveValue('Done')
    expect(within(dialog).queryByRole('textbox', { name: en.composer.repo.label })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: en.composer.type.text })).toBeNull()
    await retype(prompt, 'Do it well')
    await retype(box(dialog, en.composer.prompt.output), '')
    await userEvent.click(save(dialog))
    await waitFor(() => expect(sent('PATCH').map((r) => r.body)).toEqual([{ prompt: 'Do it well', output: '' }]))
  })

  it('edits the code, language and source of a code post, byte for byte; clearing the language removes it', async () => {
    posts = [mine({ type: 'code', code: 'a\tb  ', language: 'Python', sourceUrl: 'https://github.com/a/b' })]
    server.use(patching())
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    const code = await waitFor(() => box(dialog, mk.composer.code.label))
    expect(code).toHaveValue('a\tb  ')
    expect(code).toHaveAttribute('dir', 'ltr')
    const language = within(dialog).getByRole('combobox', { name: mk.composer.code.language })
    expect(language).toHaveValue('Python')
    await userEvent.click(code)
    await userEvent.keyboard('{Control>}{End}{/Control}{Tab}z')
    await userEvent.clear(language)
    await userEvent.click(save(dialog))
    await waitFor(() => expect(sent('PATCH').map((r) => r.body)).toEqual([{ code: 'a\tb    z', language: '' }]))
  })

  it('edits the address of a link post', async () => {
    posts = [mine({ type: 'link', url: 'https://example.com/a' })]
    server.use(patching())
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    const address = await waitFor(() => box(dialog, en.composer.link.label))
    expect(address).toHaveAttribute('dir', 'ltr')
    await retype(address, 'nope')
    expect(await within(dialog).findByText(en.composer.error.url)).toBeInTheDocument()
    expect(save(dialog)).toBeDisabled()
    await retype(address, 'https://example.com/b')
    await userEvent.click(save(dialog))
    await waitFor(() => expect(sent('PATCH').map((r) => r.body)).toEqual([{ url: 'https://example.com/b' }]))
  })

  it('shows no preview box while editing the address: the server reads the new address itself', async () => {
    posts = [mine({ type: 'link', url: 'https://example.com/a' })]
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await retype(await waitFor(() => box(dialog, en.composer.link.label)), 'https://articles.example.com/prompt-patterns')
    // Longer than the composer's 400 ms wait.
    await new Promise((resolve) => setTimeout(resolve, 700))
    expect(dialog.querySelector('[data-slot="link-card"], [data-slot="video"], [data-slot="link-preview-loading"]')).toBeNull()
    expect(seen.filter((r) => r.path.startsWith(PATHS.linkPreview))).toEqual([])
  })

  it('keeps Save disabled while a required field is empty, and says why', async () => {
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await retype(await waitFor(() => box(dialog, en.composer.caption.text)), '')
    expect(await within(dialog).findByText(en.composer.error.captionRequired)).toBeInTheDocument()
    expect(save(dialog)).toBeDisabled()
  })

  it('closes without a request when nothing changed, and Cancel drops what was typed', async () => {
    open()
    await choose(en.post.edit)
    let dialog = await editDialog()
    await waitFor(() => box(dialog, en.composer.caption.text))
    await userEvent.click(save(dialog))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await choose(en.post.edit)
    dialog = await editDialog()
    await retype(await waitFor(() => box(dialog, en.composer.caption.text)), 'Never mind')
    await userEvent.click(within(dialog).getByRole('button', { name: en.common.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByText('First words')).toBeInTheDocument()
    expect(sent('PATCH')).toHaveLength(0)
  })

  it('keeps the text and says why when the save fails, then saves on a retry', async () => {
    server.use(http.patch(`*${PATHS.post}`, () => failure(500, 'server')))
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    const caption = await waitFor(() => box(dialog, en.composer.caption.text))
    await retype(caption, 'Kept')
    await userEvent.click(save(dialog))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(en.common.actionFailed)
    expect(caption).toHaveValue('Kept')
    server.use(patching())
    await userEvent.click(save(dialog))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await card('Kept')).toBeInTheDocument()
  })

  it('keeps what was typed through a loss of connection', async () => {
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    const caption = await waitFor(() => box(dialog, en.composer.caption.text))
    await retype(caption, 'Half written')
    act(() => onlineManager.setOnline(false))
    expect(await screen.findAllByText(en.states.offline)).not.toHaveLength(0)
    expect(box(dialog, en.composer.caption.text)).toHaveValue('Half written')
    await userEvent.click(save(dialog))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(en.states.offline)
    expect(sent('PATCH')).toHaveLength(0)
  })

  it('sends once however often Save is pressed', async () => {
    server.use(
      http.patch(`*${PATHS.post}`, async () => {
        await delay(50)
        return data(mine({ caption: 'Once' }) as never)
      }),
    )
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await retype(await waitFor(() => box(dialog, en.composer.caption.text)), 'Once')
    await userEvent.dblClick(save(dialog))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('PATCH')).toHaveLength(1)
  })

  it('says "You can\'t change this post." when the server refuses, and shows the server’s version', async () => {
    server.use(
      http.patch(`*${PATHS.post}`, () => {
        posts = [mine({ authorId: 'u2', caption: 'Their words now' })]
        return failure(403, 'forbidden')
      }),
    )
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await retype(await waitFor(() => box(dialog, en.composer.caption.text)), 'Mine still')
    await userEvent.click(save(dialog))
    expect(await screen.findByText(en.post.cantChange)).toBeInTheDocument()
    expect(await card('Their words now')).toBeInTheDocument()
    // The dialog closes a moment after the card shows the server's version, and its field still holds the typed text until it is gone.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByText('Mine still')).toBeNull()
  })

  it('shows loading, then the form, when opened from its address', async () => {
    server.use(
      http.get(`*${PATHS.post}`, async () => {
        await delay(100)
        return data({ ...mine(), latestLiker: {} } as never)
      }),
    )
    open('/?view=edit&post=p1')
    const dialog = await editDialog()
    expect(within(dialog).getByRole('status', { name: en.post.loading })).toBeInTheDocument()
    expect(await within(dialog).findByRole('combobox', { name: en.composer.caption.text })).toHaveValue('First words')
  })

  it.each([
    ['another person’s post', 'p2', en.post.cantChange],
    ['a post that is gone', 'nope', en.post.notFound],
  ])('has no form for %s opened from its address', async (_what, id, message) => {
    open(`/?view=edit&post=${id}`)
    const dialog = await editDialog()
    expect(await within(dialog).findByText(message)).toBeInTheDocument()
    expect(within(dialog).queryByRole('textbox')).toBeNull()
    expect(within(dialog).queryByRole('combobox')).toBeNull()
    expect(within(dialog).queryByRole('button', { name: en.common.save })).toBeNull()
  })

  it('says the post was not found, and asks for none, when the address names no post', async () => {
    open('/?view=edit')
    const dialog = await editDialog()
    // The feed behind the dialog has loaded, so the session is known and a post read would have gone out.
    await screen.findByText('First words')
    expect(within(dialog).getByText(en.post.notFound)).toBeInTheDocument()
    expect(within(dialog).queryByRole('textbox')).toBeNull()
    expect(within(dialog).queryByRole('combobox')).toBeNull()
    expect(seen.filter((r) => /^\/api\/data\/posts\/?$/.test(r.path))).toEqual([])
  })

  it('refuses, rather than loading for ever, when nobody is signed in', async () => {
    server.use(http.get(`*${PATHS.session}`, () => HttpResponse.json(null)))
    open('/?view=edit&post=p1')
    const dialog = await editDialog()
    expect(await within(dialog).findByText(en.post.cantChange)).toBeInTheDocument()
    expect(within(dialog).queryByRole('status')).toBeNull()
    expect(within(dialog).queryByRole('textbox')).toBeNull()
    expect(within(dialog).queryByRole('combobox')).toBeNull()
  })
})

describe('deleting from the feed', () => {
  const deleting = () =>
    http.delete(`*${PATHS.post}`, ({ params }) => {
      posts = posts.filter((p) => p.id !== params.id)
      return empty()
    })

  it('keeps the post on Cancel and removes it on Delete, staying on the same feed', async () => {
    server.use(deleting())
    const router = open()
    await choose(en.post.delete)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('First words')).toBeInTheDocument()
    expect(sent('DELETE')).toHaveLength(0)

    await choose(en.post.delete)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(screen.queryByText('First words')).toBeNull())
    expect(screen.getByText('Not mine')).toBeInTheDocument()
    expect(await screen.findByText(en.post.deleted)).toBeInTheDocument()
    expect(router.state.location.search).toBe('?tab=everyone')
    // The card with the menu is gone; focus goes to the list rather than nowhere.
    await waitFor(() => expect(screen.getByRole('list', { name: en.feed.postsLabel })).toHaveFocus())
  })

  it('removes the card even when the feed cannot be read again', async () => {
    open()
    await card('First words')
    server.use(
      http.delete(`*${PATHS.post}`, empty),
      http.get(`*${PATHS.feed}`, () => failure(500, 'server')),
    )
    await choose(en.post.delete)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(screen.queryByText('First words')).toBeNull())
    expect(screen.getByText('Not mine')).toBeInTheDocument()
    expect(await screen.findByText(en.post.deleted)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('list', { name: en.feed.postsLabel })).toHaveFocus())
  })

  it.each([
    [403, 'forbidden', en.post.cantChange],
    [404, 'not_found', en.post.notFound],
  ])('answered %i says why and reads the feed again', async (status, code, message) => {
    server.use(
      http.delete(`*${PATHS.post}`, () => {
        posts = status === 404 ? posts.slice(1) : [mine({ authorId: 'u2', caption: 'Their words now' })]
        return failure(status, code)
      }),
    )
    open()
    await choose(en.post.delete)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('First words')).toBeNull())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('stays in the dialog when the server fails', async () => {
    server.use(http.delete(`*${PATHS.post}`, () => failure(500, 'server')))
    open()
    await choose(en.post.delete)
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: en.common.delete }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(en.common.actionFailed)
    expect(screen.getByText('First words')).toBeInTheDocument()
  })
})

describe('editing the images of a post (IM-spec §1 Editing)', () => {
  const view = (mediaId: string, alt?: string) => ({ mediaId, ...(alt ? { alt } : {}), width: 80, height: 60, mime: 'image/webp', thumbReady: true })
  const imagePost = (extra: Record<string, unknown> = {}) => mine({ type: 'image', images: [view('m1', 'A desk'), view('m2')], ...extra } as Partial<Post>)
  /** The server's PATCH for images: the stored views of the ids it was sent. */
  const patchingImages = () =>
    http.patch(`*${PATHS.post}`, async ({ request }) => {
      const patch = (await request.json()) as { images?: { mediaId: string; alt?: string }[] }
      const next = { ...posts[0]!, ...(patch.images ? { images: patch.images.map((i) => view(i.mediaId, i.alt)) } : {}), editedAt: '2026-01-05T00:00:00.000Z' } as Post
      posts = [next, ...posts.slice(1)]
      return data(next as never)
    })
  const thumbs = (dialog: HTMLElement) => within(dialog).getAllByRole('listitem')

  it('removes one of two images, sends the new list, and deletes nothing itself (the save does)', async () => {
    posts = [imagePost()]
    server.use(patchingImages())
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await waitFor(() => expect(thumbs(dialog)).toHaveLength(2))
    expect(within(dialog).getByRole('textbox', { name: 'Description of image 1' })).toHaveValue('A desk')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove image 1' }))
    expect(thumbs(dialog)).toHaveLength(1)
    await userEvent.click(save(dialog))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('PATCH').map((r) => r.body)).toEqual([{ images: [{ mediaId: 'm2' }] }])
    expect(sent('DELETE')).toEqual([])
  })

  it('keeps Save for a changed caption from sending the images', async () => {
    posts = [imagePost()]
    server.use(patchingImages())
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await retype(await waitFor(() => box(dialog, en.composer.caption.optional)), 'Better words')
    await userEvent.click(save(dialog))
    await waitFor(() => expect(sent('PATCH')).toHaveLength(1))
    expect(sent('PATCH')[0]!.body).toEqual({ caption: 'Better words' })
  })

  it('reorders with the keyboard-reachable buttons and sends the new order', async () => {
    posts = [imagePost()]
    server.use(patchingImages())
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await waitFor(() => expect(thumbs(dialog)).toHaveLength(2))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move image 2 earlier' }))
    await userEvent.click(save(dialog))
    await waitFor(() => expect(sent('PATCH')).toHaveLength(1))
    expect(sent('PATCH')[0]!.body).toEqual({ images: [{ mediaId: 'm2' }, { mediaId: 'm1', alt: 'A desk' }] })
  })

  it('does not let an Image post lose its last image', async () => {
    posts = [imagePost({ images: [view('m1')] })]
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await waitFor(() => expect(thumbs(dialog)).toHaveLength(1))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove image 1' }))
    expect(save(dialog)).toBeDisabled()
  })

  it('offers Screenshots on a Prompt post, and none on a Text post', async () => {
    posts = [mine({ type: 'prompt', prompt: 'Do it', images: [view('m1')] } as Partial<Post>)]
    open()
    await choose(en.post.edit)
    expect(await within(await editDialog()).findByRole('group', { name: en.composer.images.screenshots })).toBeInTheDocument()
  })

  it('shows no image controls for a Text post', async () => {
    open()
    await choose(en.post.edit)
    const dialog = await editDialog()
    await waitFor(() => box(dialog, en.composer.caption.text))
    expect(within(dialog).queryByRole('button', { name: en.composer.images.add })).toBeNull()
  })
})
