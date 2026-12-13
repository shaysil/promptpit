// The images of the composer (PLAN IM.17, IM-spec §1): each state of a picked image, ordering, the limit, drafts, switching
// between Text and Image, paste and drop, and what is sent. The device pipeline and the bucket are faked at `data.media`; the
// session, the draft storage and the post route are the real data layer on the mock server.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { createHttpDataLayer, DataError, DataProvider, type DataLayer } from '@/data'
import { draftKey } from '@/data/http/drafts'
import { INFO, PATHS, data, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { Draft, MediaRepo } from '@/data'
import type { MediaWire } from '@shared/data-api.ts'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { handlers as proxyMocks } from '@/mocks/handlers'
import { ImageError } from '@/lib/image/types'
import { Composer } from './Composer'
import { DRAFT_SAVE_MS } from './useComposer'

let seen: Seen[]
let media: FakeMedia
let nextId: number
const onDone = vi.fn()

type FakeMedia = { [K in keyof MediaRepo]: MediaRepo[K] & ReturnType<typeof vi.fn> }

const wire = (id: string): MediaWire => ({ id, kind: 'post', mime: 'image/webp', width: 100, height: 80, bytes: 10 })
const processed = (mime: 'image/webp' | 'image/gif' = 'image/webp') => ({ blob: new Blob(['x'], { type: mime }), mime, width: 100, height: 80 })
const fakeMedia = (): FakeMedia => ({
  process: vi.fn(async () => processed()),
  upload: vi.fn(async (_image, _kind, onProgress: (fraction: number) => void) => {
    onProgress(0.5)
    onProgress(1)
    return wire(`m${++nextId}`)
  }),
  remove: vi.fn(async () => undefined),
  urlFor: vi.fn((id: string, variant?: 'thumb') => `https://img.test/${id}${variant ? `-${variant}` : ''}`),
  usage: vi.fn(async () => ({ usedBytes: 0, quota: 1 })),
}) as FakeMedia

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)))
  return { promise, resolve, reject }
}

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
  onDone.mockClear()
  nextId = 0
  media = fakeMedia()
  seen = record()
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
  server.use(
    ...sessionHandlers(),
    ...proxyMocks,
    http.get(`*${PATHS.models}`, () => data([])),
    http.post(`*${PATHS.posts}`, async ({ request }) => {
      // The server answers each image with what the grid needs (IM.8).
      const body = (await request.json()) as { images?: { mediaId: string }[] }
      const images = body.images?.map((image) => ({ ...image, width: 100, height: 80, mime: 'image/webp', thumbReady: false }))
      return data(post('new', { ...body, ...(images ? { images } : {}) } as never), 201)
    }),
  )
})
afterEach(() => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

function mount(type?: 'text' | 'image' | 'video' | 'link' | 'prompt', drafts?: Partial<DataLayer['drafts']>) {
  const queryClient = new QueryClient()
  const base = createHttpDataLayer({ queryClient })
  const layer: DataLayer = { ...base, media, drafts: { ...base.drafts, ...drafts } }
  return render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <Composer initialType={type} onDone={onDone} />
          <Toaster />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
}

const postButton = () => screen.getByRole('button', { name: en.composer.post })
const creates = () => seen.filter((r) => r.method === 'POST' && r.path === PATHS.posts).map((r) => r.body)
const input = () => document.querySelector<HTMLInputElement>('input[type="file"]')!
const file = (name = 'a.jpg', type = 'image/jpeg') => new File(['x'], name, { type })
/** A pick as the person makes it (the `accept` list is the browser's job: HEIC and others still reach the code when dropped). */
const pickFiles = (...files: File[]) => userEvent.setup({ applyAccept: false }).upload(input(), files)
const images = () => within(screen.getByRole('group', { name: /^(Images|Screenshots)/ })).queryAllByRole('listitem')
const named = (name: string | RegExp) => screen.getByRole('button', { name })
async function ready() {
  await screen.findByRole('group', { name: en.composer.type.label })
}
const pill = (name: string) => userEvent.click(screen.getByRole('button', { name }))
/** Waits for every picked image to be uploaded. */
const uploaded = (count: number) => waitFor(() => expect(media.upload).toHaveBeenCalledTimes(count))
const settledReady = () => waitFor(() => expect(postButton()).toBeEnabled())

describe('picking images', () => {
  it('offers the picker with the four formats, several files, and no camera-only input', async () => {
    mount('image')
    await ready()
    expect(input()).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp,image/gif')
    expect(input()).toHaveAttribute('multiple')
    expect(input()).not.toHaveAttribute('capture')
    expect(named(en.composer.images.add)).toBeInTheDocument()
    expect(screen.getByText('Add 1 to 4 images. JPEG, PNG, WebP or GIF.')).toBeInTheDocument()
  })

  it('shows an image being prepared, with Post disabled', async () => {
    const gate = deferred<ReturnType<typeof processed>>()
    media.process.mockReturnValueOnce(gate.promise)
    mount('image')
    await ready()
    await pickFiles(file())
    const bar = await screen.findByRole('progressbar', { name: en.composer.images.processing })
    expect(bar).not.toHaveAttribute('aria-valuenow')
    expect(screen.getByText(en.composer.images.waiting)).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
    expect(media.upload).not.toHaveBeenCalled()
    await act(async () => gate.resolve(processed()))
    await settledReady()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('shows the share of the bytes sent (40%) and enables Post only when it is ready', async () => {
    const gate = deferred<MediaWire>()
    let report: (fraction: number) => void = () => {}
    media.upload.mockImplementationOnce((_image: unknown, _kind: unknown, onProgress: (fraction: number) => void) => {
      report = onProgress
      return gate.promise
    })
    mount('image')
    await ready()
    await pickFiles(file())
    await uploaded(1)
    act(() => report(0.4))
    const bar = screen.getByRole('progressbar', { name: en.composer.images.uploadProgress })
    expect(bar).toHaveAttribute('aria-valuenow', '40')
    expect(screen.getByText('Uploading 40%')).toBeInTheDocument()
    expect(postButton()).toBeDisabled()
    await act(async () => gate.resolve(wire('m9')))
    await settledReady()
  })

  it('shows a failed upload with Retry, and Retry sends the same prepared image again', async () => {
    media.upload.mockRejectedValueOnce(new DataError('server', 'Bucket words', 'upload_failed'))
    mount('image')
    await ready()
    await pickFiles(file())
    expect(await screen.findByText(en.composer.images.fail.uploadFailed)).toBeInTheDocument()
    expect(screen.queryByText('Bucket words')).toBeNull()
    expect(postButton()).toBeDisabled()
    await userEvent.click(named(en.composer.images.retry))
    await settledReady()
    expect(media.process).toHaveBeenCalledTimes(1)
    expect(media.upload).toHaveBeenCalledTimes(2)
    expect(media.upload.mock.calls[1]![0]).toBe(media.upload.mock.calls[0]![0])
    expect(screen.queryByText(en.composer.images.fail.uploadFailed)).toBeNull()
  })

  it('refuses a HEIC file with the format message, offering Remove and no Retry', async () => {
    media.process.mockRejectedValueOnce(new ImageError('unsupported'))
    mount('image')
    await ready()
    await pickFiles(file('a.heic', 'image/heic'))
    expect(await screen.findByText(en.composer.images.fail.unsupported)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.composer.images.retry })).toBeNull()
    expect(postButton()).toBeDisabled()
    await userEvent.click(named('Remove image 1'))
    expect(images()).toHaveLength(0)
    expect(media.remove).not.toHaveBeenCalled()
  })

  it.each([
    ['gif_too_large', en.composer.images.fail.gifTooLarge],
    ['gif_too_wide', en.composer.images.fail.gifTooWide],
    ['too_large_input', en.composer.images.fail.tooLarge],
    ['too_large_output', en.composer.images.fail.tooLargeOutput],
  ] as const)('says why an image with %s is refused', async (code, message) => {
    media.process.mockRejectedValueOnce(new ImageError(code))
    mount('image')
    await ready()
    await pickFiles(file('a.gif', 'image/gif'))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.composer.images.retry })).toBeNull()
  })

  it('says the 40 MB is used up, without Retry', async () => {
    media.upload.mockRejectedValueOnce(new DataError('quota', 'Server words', 'quota_exceeded'))
    mount('image')
    await ready()
    await pickFiles(file())
    expect(await screen.findByText(en.composer.images.fail.quota)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.composer.images.retry })).toBeNull()
  })

  it('says uploads are paused, and Retry works once they are back', async () => {
    media.upload.mockRejectedValueOnce(new DataError('server', 'x', 'uploads_paused'))
    mount('image')
    await ready()
    await pickFiles(file())
    expect(await screen.findByText(en.composer.images.fail.paused)).toBeInTheDocument()
    await userEvent.click(named(en.composer.images.retry))
    await settledReady()
  })

  it('says it is offline, and keeps the image for Retry', async () => {
    media.upload.mockRejectedValueOnce(new DataError('offline'))
    mount('image')
    await ready()
    await pickFiles(file())
    expect(await screen.findByText(en.composer.images.fail.offline)).toBeInTheDocument()
    expect(named(en.composer.images.retry)).toBeInTheDocument()
  })
})

describe('the limit of four', () => {
  it('takes four of five files and says so', async () => {
    mount('image')
    await ready()
    await pickFiles(...[1, 2, 3, 4, 5].map((n) => file(`${n}.jpg`)))
    await settledReady()
    expect(images()).toHaveLength(4)
    expect(media.process).toHaveBeenCalledTimes(4)
    expect(screen.getByText('A post can have up to 4 images.')).toBeInTheDocument()
  })

  it('refuses a 5th pick when four are there, without opening the picker', async () => {
    mount('image')
    await ready()
    await pickFiles(...[1, 2, 3, 4].map((n) => file(`${n}.jpg`)))
    await settledReady()
    expect(screen.queryByText('A post can have up to 4 images.')).toBeNull()
    const click = vi.spyOn(input(), 'click')
    await userEvent.click(named(en.composer.images.add))
    expect(click).not.toHaveBeenCalled()
    expect(screen.getByText('A post can have up to 4 images.')).toBeInTheDocument()
    await pickFiles(file('5.jpg'))
    expect(images()).toHaveLength(4)
    expect(media.process).toHaveBeenCalledTimes(4)
  })

  it('has room again after one is removed', async () => {
    mount('image')
    await ready()
    await pickFiles(...[1, 2, 3, 4].map((n) => file(`${n}.jpg`)))
    await settledReady()
    await userEvent.click(named('Remove image 4'))
    expect(screen.queryByText('A post can have up to 4 images.')).toBeNull()
    await pickFiles(file('5.jpg'))
    await waitFor(() => expect(images()).toHaveLength(4))
    expect(media.process).toHaveBeenCalledTimes(5)
  })
})

describe('ordering, descriptions and removing', () => {
  async function twoImages() {
    mount('image')
    await ready()
    await pickFiles(file('1.jpg'), file('2.jpg'))
    await settledReady()
  }

  it('moves an image later with the keyboard, announces it and keeps the focus on its control', async () => {
    await twoImages()
    named('Move image 1 later').focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByText('Image moved to place 2 of 2')).toBeInTheDocument()
    // The image that moved is now last: its Later control cannot act, so its Earlier control takes the focus.
    await waitFor(() => expect(named('Move image 2 earlier')).toHaveFocus())
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]).toEqual({ type: 'image', images: [{ mediaId: 'm2' }, { mediaId: 'm1' }] })
  })

  it('does not move the first image earlier or the last later', async () => {
    await twoImages()
    expect(named('Move image 1 earlier')).toHaveAttribute('aria-disabled', 'true')
    expect(named('Move image 2 later')).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(named('Move image 1 earlier'))
    expect(screen.queryByText(/Image moved to place/)).toBeNull()
  })

  it('adds a description of up to 500 characters, and sends it', async () => {
    await twoImages()
    await userEvent.click(screen.getAllByRole('button', { name: en.composer.images.addDescription })[0]!)
    const alt = screen.getByRole('textbox', { name: 'Description of image 1' })
    expect(alt).toHaveAttribute('maxlength', '500')
    await userEvent.type(alt, '  A cat on a desk  ')
    expect(alt).toHaveAttribute('dir', 'auto')
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]).toEqual({ type: 'image', images: [{ mediaId: 'm1', alt: 'A cat on a desk' }, { mediaId: 'm2' }] })
  })

  it('removing an uploaded image deletes it on the server at once, and stopping one on its way stops its upload', async () => {
    const gate = deferred<MediaWire>()
    let signal: AbortSignal | undefined
    media.upload.mockImplementationOnce((_image: unknown, _kind: unknown, _on: unknown, s?: AbortSignal) => {
      signal = s
      return gate.promise
    })
    mount('image')
    await ready()
    await pickFiles(file('1.jpg'), file('2.jpg'))
    await waitFor(() => expect(images()).toHaveLength(2))
    await waitFor(() => expect(media.upload).toHaveBeenCalledTimes(2))
    await userEvent.click(named('Remove image 1'))
    expect(signal?.aborted).toBe(true)
    await waitFor(() => expect(images()).toHaveLength(1))
    await settledReady()
    await userEvent.click(named('Remove image 1'))
    expect(media.remove).toHaveBeenCalledWith('m1')
  })
})

describe('focus', () => {
  it('moves the focus into the description field when Add description is pressed', async () => {
    mount('image')
    await ready()
    await pickFiles(file())
    await settledReady()
    await userEvent.click(named(en.composer.images.addDescription))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Description of image 1' })).toHaveFocus())
  })

  it('keeps the focus in the list when an image is removed, and falls back to Add images after the last one', async () => {
    mount('image')
    await ready()
    await pickFiles(file('1.jpg'), file('2.jpg'))
    await settledReady()
    await userEvent.click(named('Remove image 1'))
    await waitFor(() => expect(named('Remove image 1')).toHaveFocus())
    await userEvent.click(named('Remove image 1'))
    await waitFor(() => expect(named(en.composer.images.add)).toHaveFocus())
  })
})

describe('Text and Image', () => {
  it('keeps the caption from Text to Image and back', async () => {
    mount()
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.caption.text }), 'My words')
    await pill(en.composer.type.image)
    expect(screen.getByRole('button', { name: en.composer.type.image })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('textbox', { name: en.composer.caption.optional })).toHaveValue('My words')
    await pill(en.composer.type.text)
    expect(screen.getByRole('textbox', { name: en.composer.caption.text })).toHaveValue('My words')
    expect(screen.getByRole('button', { name: en.composer.type.text })).toHaveAttribute('aria-pressed', 'true')
  })

  it('turns a Text post into an Image post when images are added, and back when the last one is removed', async () => {
    mount()
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.caption.text }), 'Look at this')
    await pickFiles(file())
    await settledReady()
    expect(screen.getByRole('button', { name: en.composer.type.image })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(named('Remove image 1'))
    expect(screen.getByRole('button', { name: en.composer.type.text })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('textbox', { name: en.composer.caption.text })).toHaveValue('Look at this')
  })

  it('stays an Image post when the person chose Image and removed the last image', async () => {
    mount('image')
    await ready()
    await pickFiles(file())
    await settledReady()
    await userEvent.click(named('Remove image 1'))
    expect(screen.getByRole('button', { name: en.composer.type.image })).toHaveAttribute('aria-pressed', 'true')
    expect(postButton()).toBeDisabled()
  })

  it('sends an Image post with its caption, and needs at least one image', async () => {
    mount('image')
    await ready()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.caption.optional }), 'Hello')
    expect(postButton()).toBeDisabled()
    await pickFiles(file())
    await settledReady()
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]).toEqual({ type: 'image', caption: 'Hello', images: [{ mediaId: 'm1' }] })
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(media.remove).not.toHaveBeenCalled()
  })

  it('has no image controls on a Video post', async () => {
    mount('video')
    await ready()
    expect(screen.queryByRole('button', { name: en.composer.images.add })).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
  })

  it('adds Screenshots to a Prompt post, sent with it', async () => {
    mount('prompt')
    await ready()
    expect(screen.getByRole('group', { name: en.composer.images.screenshots })).toBeInTheDocument()
    expect(screen.getByText('Up to 4 images. JPEG, PNG, WebP or GIF.')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.prompt.label }), 'Do it')
    await settledReady()
    await pickFiles(file())
    await waitFor(() => expect(images()).toHaveLength(1))
    await settledReady()
    // Still a Prompt post: adding an image does not change its type.
    expect(screen.getByRole('button', { name: en.composer.type.prompt })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]).toEqual({ type: 'prompt', prompt: 'Do it', images: [{ mediaId: 'm1' }] })
  })

  it('deletes uploaded images that the sent post did not use (a Video post keeps none)', async () => {
    mount('image')
    await ready()
    await pickFiles(file())
    await settledReady()
    await pill(en.composer.type.video)
    await userEvent.type(screen.getByRole('textbox', { name: en.composer.video.label }), 'https://youtu.be/dQw4w9WgXcQ')
    await settledReady()
    await userEvent.click(postButton())
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0]).toMatchObject({ type: 'video' })
    expect(creates()[0]).not.toHaveProperty('images')
    expect(media.remove).toHaveBeenCalledWith('m1')
  })
})

describe('Discard and drafts', () => {
  it('Discard deletes every uploaded image on the server', async () => {
    mount('image')
    await ready()
    await pickFiles(file('1.jpg'), file('2.jpg'))
    await settledReady()
    await userEvent.click(named(en.composer.draft.discard))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.composer.draft.discardConfirm }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(media.remove.mock.calls.map((c) => c[0]).sort()).toEqual(['m1', 'm2'])
  })

  it('keeps the uploaded ids in the draft, not the bytes, and not an image still on its way', async () => {
    const gate = deferred<MediaWire>()
    media.upload.mockImplementationOnce(() => new Promise(() => {})) // never arrives
    media.upload.mockImplementationOnce(() => gate.promise)
    const view = mount('image')
    await ready()
    await pickFiles(file('1.jpg'), file('2.jpg'))
    await userEvent.click((await screen.findAllByRole('button', { name: en.composer.images.addDescription }))[1]!)
    await userEvent.type(screen.getByRole('textbox', { name: 'Description of image 2' }), 'Second')
    await act(async () => gate.resolve(wire('m7')))
    await waitFor(() => expect(localStorage.getItem(draftKey(INFO.user.id))).not.toBeNull(), { timeout: DRAFT_SAVE_MS * 6 })
    view.unmount()
    const saved = JSON.parse(localStorage.getItem(draftKey(INFO.user.id))!) as Draft
    expect(saved.type).toBe('image')
    expect(saved.images).toEqual([{ mediaId: 'm7', alt: 'Second' }])
    expect(JSON.stringify(saved)).not.toContain('blob:')
  })

  it('restores a draft with its images, and tells the person when some expired', async () => {
    const draft: Draft = {
      type: 'image',
      caption: 'From before',
      fields: {},
      images: [{ mediaId: 'm1', alt: 'Kept words' }],
      savedAt: '2026-01-01T00:00:00.000Z',
    }
    const restore = vi.fn(async () => ({ draft, expired: true }))
    const get = vi.fn()
    mount(undefined, { restore, get })
    expect(await screen.findByText(en.composer.images.expired)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: en.composer.caption.optional })).toHaveValue('From before')
    expect(restore).toHaveBeenCalledWith(INFO.user.id)
    expect(get).not.toHaveBeenCalled()
    expect(images()).toHaveLength(1)
    expect(screen.getByRole('textbox', { name: 'Description of image 1' })).toHaveValue('Kept words')
    expect(within(images()[0]!).getByRole('presentation')).toHaveAttribute('src', 'https://img.test/m1-thumb')
    await settledReady()
  })

  it('does not toast when nothing expired', async () => {
    const draft: Draft = { type: 'image', caption: 'x', fields: {}, images: [{ mediaId: 'm1' }], savedAt: '2026-01-01T00:00:00.000Z' }
    mount(undefined, { restore: async () => ({ draft, expired: false }) })
    await waitFor(() => expect(images()).toHaveLength(1))
    expect(screen.queryByText(en.composer.images.expired)).toBeNull()
  })
})

describe('paste and drop', () => {
  it('takes an image pasted into the caption, and leaves pasted text alone', async () => {
    mount('image')
    await ready()
    const caption = screen.getByRole('textbox', { name: en.composer.caption.optional })
    fireEvent.paste(caption, { clipboardData: { files: [], getData: () => 'plain' } })
    expect(media.process).not.toHaveBeenCalled()
    fireEvent.paste(caption, { clipboardData: { files: [file('shot.png', 'image/png')] } })
    await waitFor(() => expect(images()).toHaveLength(1))
    expect(media.process).toHaveBeenCalledTimes(1)
  })

  it('takes dropped image files only, and shows the drop target while dragging', async () => {
    mount('image')
    await ready()
    const form = document.querySelector('form')!
    const dataTransfer = { types: ['Files'], files: [file('a.png', 'image/png'), file('notes.txt', 'text/plain')] }
    fireEvent.dragOver(form, { dataTransfer })
    expect(form).toHaveAttribute('data-dragging')
    fireEvent.drop(form, { dataTransfer })
    expect(form).not.toHaveAttribute('data-dragging')
    await waitFor(() => expect(images()).toHaveLength(1))
    expect(media.process).toHaveBeenCalledTimes(1)
  })

  it('adds dropped images to a Text post and makes it an Image post', async () => {
    mount()
    await ready()
    fireEvent.drop(document.querySelector('form')!, { dataTransfer: { types: ['Files'], files: [file('a.png', 'image/png')] } })
    await waitFor(() => expect(screen.getByRole('button', { name: en.composer.type.image })).toHaveAttribute('aria-pressed', 'true'))
  })

  it('ignores a drop on a Video post', async () => {
    mount('video')
    await ready()
    fireEvent.drop(document.querySelector('form')!, { dataTransfer: { types: ['Files'], files: [file('a.png', 'image/png')] } })
    expect(media.process).not.toHaveBeenCalled()
  })
})

describe('leaving', () => {
  it('stops an upload still on its way when the form closes', async () => {
    let signal: AbortSignal | undefined
    media.upload.mockImplementationOnce((_i: unknown, _k: unknown, _o: unknown, s?: AbortSignal) => {
      signal = s
      return new Promise(() => {})
    })
    const view = mount('image')
    await ready()
    await pickFiles(file())
    await uploaded(1)
    view.unmount()
    expect(signal?.aborted).toBe(true)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })
})
