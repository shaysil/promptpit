// The avatar and the image usage in Settings (PLAN IM.18, IM-spec §2 and §3): Change photo and the crop overlay, Remove photo,
// "Images: 12.4 MB of 40 MB", and the admin's cohort lines. The device pipeline and the bucket are faked at `data.media`; the
// session, the profile patch and the usage reads are the real data layer on the mock server.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaWire } from '@shared/data-api.ts'
import { MB } from '@shared/rules/media.ts'
import { getPendingAvatar } from './avatar-pick'
import { routes } from '@/app/router'
import { Toaster } from '@/components/ui/sonner'
import { createHttpDataLayer, DataError, DataProvider, type DataLayer, type MediaRepo } from '@/data'
import { INFO, ME, PATHS, data, failure, fakeAuth, record, server, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { ImageError } from '@/lib/image/types'

type Faked = 'process' | 'upload' | 'remove'
type FakeMedia = { [K in Faked]: MediaRepo[K] & ReturnType<typeof vi.fn> }

let auth: ReturnType<typeof fakeAuth>
let seen: Seen[]
let media: FakeMedia
let used: number
let me: typeof ME

const wire = (id: string): MediaWire => ({ id, kind: 'avatar', mime: 'image/webp', width: 256, height: 256, bytes: 4000 })
const processed = () => ({ blob: new Blob(['x'], { type: 'image/webp' }), mime: 'image/webp' as const, width: 256, height: 256 })
const fakeMedia = (): FakeMedia => ({
  process: vi.fn(async () => processed()),
  upload: vi.fn(async (_image, _kind, onProgress: (fraction: number) => void) => {
    onProgress(1)
    return wire('new-avatar')
  }),
  remove: vi.fn(async () => undefined),
})

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await import('./SettingsPage')
})
afterAll(() => server.close())
beforeEach(async () => {
  await initI18n('en')
  auth = fakeAuth()
  media = fakeMedia()
  used = 12.4 * MB
  me = { ...ME }
  Element.prototype.scrollIntoView = vi.fn()
  URL.createObjectURL = vi.fn(() => 'blob:photo')
  URL.revokeObjectURL = vi.fn()
  server.use(
    // Before the auth handlers: the first handler that matches answers.
    http.get(`*${PATHS.me}`, () => data({ ...INFO, user: me } as never)),
    ...auth.handlers,
    http.get(`*${PATHS.connectedProviders}`, () => HttpResponse.json([{ providerId: 'credential' }])),
    http.get(`*${PATHS.unread}`, () => data({ count: 0 })),
    http.get(`*${PATHS.alertPrefs}`, () =>
      data({ userId: 'me', like: true, comment: true, friend_request: true, friend_accept: true, friend_post: true, mention: true, listing_saved: true, listing_reviewed: true }),
    ),
    http.get(`*${PATHS.mediaUsage}`, () => data({ usedBytes: used, quota: 40 * MB })),
    http.patch(`*${PATHS.user}`, async ({ request }) => {
      me = { ...me, ...((await request.json()) as object) }
      if ('avatarMediaId' in me && me.avatarMediaId === null) delete (me as { avatarMediaId?: unknown }).avatarMediaId
      return data(me as never)
    }),
  )
  seen = record()
})
afterEach(() => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  localStorage.clear()
})

function open(path = '/settings', wrap: (layer: DataLayer) => DataLayer = (layer) => layer) {
  const queryClient = new QueryClient()
  const base = createHttpDataLayer({ queryClient, demoEnabled: false })
  // The usage reads are the real ones (the mock server answers them); the pipeline and the bucket are the fakes.
  const layer = wrap({ ...base, media: { ...base.media, process: media.process, upload: media.upload, remove: media.remove } })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <Toaster />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { router }
}

const asked = (path: string, method = 'GET') => seen.filter((r) => r.path === path && r.method === method)
const ME_PATH = PATHS.user.replace(':id', 'me')
const noMarks = (text: string | null) => (text ?? '').replace(/[\u2066-\u2069]/g, '')
const input = () => document.querySelector<HTMLInputElement>('input[type="file"]')!
const photo = (name = 'me.jpg', type = 'image/jpeg') => new File(['x'], name, { type })
const pickPhoto = (file = photo()) => userEvent.setup({ applyAccept: false }).upload(input(), file)
const area = () => screen.findByRole('group', { name: 'Photo position' })

/** Shows the picked photo in the crop as the browser would: a decoded image of `w` x `h`. */
async function loaded(w: number, h: number) {
  const crop = await area()
  const img = crop.querySelector('img')!
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: w })
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: h })
  fireEvent.load(img)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Use photo' })).not.toHaveAttribute('aria-disabled', 'true'))
  return { crop, img }
}
const shift = (img: HTMLElement) => img.style.transform
const useButton = () => screen.getByRole('button', { name: 'Use photo' })

describe('the photo row', () => {
  it('has Change photo and no Remove photo while there is no uploaded photo', async () => {
    open()
    expect(await screen.findByRole('button', { name: 'Change photo' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument()
    expect(input()).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp,image/gif')
  })

  it('shows the uploaded photo as the avatar, and Remove photo', async () => {
    me = { ...me, avatarMediaId: 'old-photo' } as typeof ME
    open()
    expect(await screen.findByRole('button', { name: 'Remove photo' })).toBeInTheDocument()
    const row = document.querySelector('[data-slot="avatar-field"]')!
    expect(row.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/\/media\/old-photo$/))
  })

  it('shows what the person has stored against the 40 MB quota', async () => {
    open()
    const line = await screen.findByText(/^Images:/)
    expect(noMarks(line.textContent)).toBe('Images: 12.4 MB of 40 MB')
  })

  it('shows the usage line in Hebrew', async () => {
    await initI18n('he')
    open()
    const line = await screen.findByText(/^תמונות:/)
    expect(noMarks(line.textContent)).toBe('תמונות: 12.4 MB מתוך 40 MB')
    expect(screen.getByRole('button', { name: 'החלפת תמונה' })).toBeInTheDocument()
  })

  it('shows no usage line when the usage cannot be read, and the rest still works', async () => {
    server.use(http.get(`*${PATHS.mediaUsage}`, () => failure(500, 'server')))
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.queryByText(/^Images:/)).not.toBeInTheDocument()
  })

  it('refuses a file over 15 MB at once, without opening the crop', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    const big = photo()
    Object.defineProperty(big, 'size', { value: 16 * MB })
    await pickPhoto(big)
    expect(await within(document.querySelector<HTMLElement>('[data-slot="avatar-field"]')!).findByRole('alert')).toHaveTextContent('This image is too large (max 15 MB).')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('the crop overlay', () => {
  it('opens after the pick on a circle preview, with Use photo held until the photo is shown', async () => {
    const { router } = open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const dialog = await screen.findByRole('dialog', { name: 'Crop your photo' })
    expect(router.state.location.search).toBe('?view=avatar')
    expect(within(dialog).getByRole('button', { name: 'Use photo' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(dialog).getByText('Loading the photo')).toBeInTheDocument()
    const { crop } = await loaded(960, 480)
    expect(crop).toHaveClass('rounded-pill', 'size-60')
    expect(crop).toHaveAttribute('dir', 'ltr')
    expect(within(dialog).queryByText('Loading the photo')).not.toBeInTheDocument()
  })

  it('moves the photo 8 px of the preview for each arrow key', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const { crop, img } = await loaded(960, 480) // the 480 px square shows in 240 px: the scale is 0.5
    expect(shift(img)).toBe('translate(-120px, 0px)')
    fireEvent.keyDown(crop, { key: 'ArrowRight' })
    expect(shift(img)).toBe('translate(-112px, 0px)') // the photo moved 8 px to the right
    fireEvent.keyDown(crop, { key: 'ArrowLeft' })
    fireEvent.keyDown(crop, { key: 'ArrowLeft' })
    expect(shift(img)).toBe('translate(-128px, 0px)')
    // At the first zoom the photo cannot move up or down: the crop already spans the height.
    fireEvent.keyDown(crop, { key: 'ArrowDown' })
    expect(shift(img)).toBe('translate(-128px, 0px)')
  })

  it('keeps the crop inside the photo', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const { crop, img } = await loaded(960, 480)
    for (let i = 0; i < 40; i++) fireEvent.keyDown(crop, { key: 'ArrowRight' })
    expect(shift(img)).toBe('translate(0px, 0px)') // the left edge of the photo
  })

  it('zooms 0.1 for each + and - key, between 1 and 4, and with the slider', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const { crop, img } = await loaded(960, 480)
    const slider = screen.getByRole('slider', { name: 'Zoom' })
    expect(slider).toHaveValue('1')
    fireEvent.keyDown(crop, { key: '+' })
    expect(slider).toHaveValue('1.1')
    fireEvent.keyDown(crop, { key: '=' })
    expect(slider).toHaveValue('1.2')
    fireEvent.keyDown(crop, { key: '-' })
    expect(slider).toHaveValue('1.1')
    fireEvent.keyDown(crop, { key: '-' })
    fireEvent.keyDown(crop, { key: '-' })
    expect(slider).toHaveValue('1')
    expect(slider).toHaveAttribute('aria-valuetext', '100%')
    // Zoom 2 shows half of the short side: 240 px of the preview are 240 photo px, so the scale is 1 and the photo is 960 wide.
    fireEvent.change(slider, { target: { value: '2' } })
    expect(img.style.width).toBe('960px')
    expect(slider).toHaveAttribute('aria-valuetext', '200%')
  })

  it('moves the photo with the pointer, and the crop the other way', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const { crop, img } = await loaded(960, 480)
    fireEvent.pointerDown(crop, { clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(crop, { clientX: 110, clientY: 100, pointerId: 1 })
    expect(shift(img)).toBe('translate(-110px, 0px)')
    fireEvent.pointerUp(crop, { pointerId: 1 })
    fireEvent.pointerMove(crop, { clientX: 150, clientY: 100, pointerId: 1 }) // no drag is on
    expect(shift(img)).toBe('translate(-110px, 0px)')
  })

  it('adds up many small drag moves exactly like one long move, even where one pixel is under a photo pixel', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const { crop, img } = await loaded(960, 480)
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '4' } }) // a 120 px square in 240: scale 2
    const start = shift(img)
    expect(start).toBe('translate(-840px, -360px)')
    fireEvent.pointerDown(crop, { clientX: 100, clientY: 100, pointerId: 1 })
    for (let i = 1; i <= 40; i++) fireEvent.pointerMove(crop, { clientX: 100 + i, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(crop, { pointerId: 1 })
    const small = shift(img)
    expect(small).toBe('translate(-800px, -360px)') // 40 preview px = 20 photo px
    // The same distance in one move, from the same start.
    for (let i = 0; i < 5; i++) fireEvent.keyDown(crop, { key: 'ArrowLeft' }) // back to the start (5 x 8 = 40 preview px)
    fireEvent.pointerDown(crop, { clientX: 100, clientY: 100, pointerId: 2 })
    fireEvent.pointerMove(crop, { clientX: 140, clientY: 100, pointerId: 2 })
    fireEvent.pointerUp(crop, { pointerId: 2 })
    expect(shift(img)).toBe(small)
  })

  it('focuses the crop area once the photo is shown', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const { crop } = await loaded(500, 500)
    await waitFor(() => expect(crop).toHaveFocus())
  })

  it('keeps the status line in the page while it is empty, so a later message is announced', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const dialog = await screen.findByRole('dialog', { name: 'Crop your photo' })
    await loaded(500, 500)
    const status = within(dialog).getByRole('status')
    expect(status).toBeEmptyDOMElement()
    expect(status.className).not.toMatch(/\bempty:hidden\b/)
  })

  it('under reduced motion shows an animated GIF as its first frame, drawn once', async () => {
    const reduced = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
    )
    let made = 0
    URL.createObjectURL = vi.fn(() => `blob:url-${++made}`)
    const draw = vi.fn()
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as never)
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['still'], { type: 'image/png' })))
    try {
      open()
      await screen.findByRole('button', { name: 'Change photo' })
      await pickPhoto(photo('me.gif', 'image/gif'))
      const { img } = await loaded(960, 480)
      await waitFor(() => expect(img.getAttribute('src')).not.toBe('blob:url-1'))
      expect(draw).toHaveBeenCalledTimes(1)
      // The still has loaded: it is not frozen again.
      fireEvent.load(img)
      expect(draw).toHaveBeenCalledTimes(1)
    } finally {
      reduced.mockRestore()
      getContext.mockRestore()
      toBlob.mockRestore()
    }
  })

  it('plays an animated GIF as it is when the person did not ask for less motion', async () => {
    const draw = vi.fn()
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as never)
    try {
      open()
      await screen.findByRole('button', { name: 'Change photo' })
      await pickPhoto(photo('me.gif', 'image/gif'))
      const { img } = await loaded(960, 480)
      expect(img).toHaveAttribute('src', 'blob:photo')
      expect(draw).not.toHaveBeenCalled()
    } finally {
      getContext.mockRestore()
    }
  })

  it('lets go of the picked file when the overlay is left', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    await loaded(500, 500)
    expect(getPendingAvatar()).not.toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(getPendingAvatar()).toBeNull()
  })

  it('cuts the 256 x 256 photo from the chosen crop, uploads it as an avatar, sets it and closes', async () => {
    const { router } = open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    const { crop } = await loaded(960, 480)
    fireEvent.keyDown(crop, { key: 'ArrowRight' }) // the crop moves 16 photo px to the left: 224
    await userEvent.click(useButton())
    await waitFor(() => expect(asked(ME_PATH, 'PATCH')).toHaveLength(1))
    expect(media.process).toHaveBeenCalledWith(expect.any(File), 'avatar', { x: 224, y: 0, size: 480 })
    const [image, kind] = media.upload.mock.calls[0]!
    expect(kind).toBe('avatar')
    expect(image).toMatchObject({ mime: 'image/webp', width: 256, height: 256 })
    expect(asked(ME_PATH, 'PATCH')[0]!.body).toEqual({ avatarMediaId: 'new-avatar' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(router.state.location.search).toBe('')
    expect(await screen.findByText('Photo updated.')).toBeInTheDocument()
    // The photo shows at once, and the usage is asked again (the old photo's bytes are freed).
    const row = document.querySelector('[data-slot="avatar-field"]')!
    await waitFor(() => expect(row.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/\/media\/new-avatar$/)))
    await waitFor(() => expect(asked(PATHS.mediaUsage).length).toBeGreaterThanOrEqual(2))
    expect(screen.getByRole('button', { name: 'Remove photo' })).toBeInTheDocument()
  })

  it('sends the whole photo when it is not moved or zoomed (the largest centred square)', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    await loaded(300, 600)
    await userEvent.click(useButton())
    await waitFor(() => expect(media.process).toHaveBeenCalled())
    expect(media.process.mock.calls[0]![2]).toEqual({ x: 0, y: 150, size: 300 })
  })

  it('Cancel closes the overlay and sends nothing', async () => {
    const { router } = open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    await loaded(500, 500)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(router.state.location.search).toBe('')
    expect(media.process).not.toHaveBeenCalled()
    expect(media.upload).not.toHaveBeenCalled()
  })

  it('closes at once when the page is loaded on the overlay with no photo picked', async () => {
    const { router } = open('/settings?view=avatar')
    await screen.findByRole('button', { name: 'Change photo' })
    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says so when the browser cannot show the photo (HEIC), and offers only Cancel', async () => {
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto(photo('me.heic', 'image/heic'))
    const crop = await area()
    fireEvent.error(crop.querySelector('img')!)
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent("This format isn't supported. Use JPEG, PNG, WebP or GIF.")
    expect(useButton()).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('when saving fails (IM-spec §3 copy, mapped by reason and code)', () => {
  async function toTheButton() {
    const { router } = open()
    await screen.findByRole('button', { name: 'Change photo' })
    await pickPhoto()
    await loaded(500, 500)
    return router
  }
  const alert = () => within(screen.getByRole('dialog')).findByRole('alert')

  it('shows a photo that cannot be prepared, and a second press tries again', async () => {
    media.process.mockRejectedValueOnce(new ImageError('encode_failed'))
    await toTheButton()
    await userEvent.click(useButton())
    expect(await alert()).toHaveTextContent("The image couldn't be prepared. Try again.")
    expect(screen.getByRole('dialog', { name: 'Crop your photo' })).toBeInTheDocument()
    await userEvent.click(useButton())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(asked(ME_PATH, 'PATCH')).toHaveLength(1)
  })

  it('shows the 40 MB message when the quota is used up', async () => {
    media.upload.mockRejectedValueOnce(new DataError('conflict', 'Server words never shown', 'quota_exceeded'))
    await toTheButton()
    await userEvent.click(useButton())
    expect(await alert()).toHaveTextContent("You've used your 40 MB of images. Delete some older image posts to add new ones.")
    expect(screen.queryByText(/never shown/)).not.toBeInTheDocument()
    expect(asked(ME_PATH, 'PATCH')).toHaveLength(0)
  })

  it('shows "uploads paused" when the shared storage is full, and when storage is not set up', async () => {
    media.upload.mockRejectedValueOnce(new DataError('conflict', 'x', 'uploads_paused'))
    await toTheButton()
    await userEvent.click(useButton())
    expect(await alert()).toHaveTextContent('Image uploads are paused: the shared storage is full. Tell the course admin.')
  })

  it('maps "uploads paused" from the profile patch too (attach with no storage)', async () => {
    server.use(http.patch(`*${PATHS.user}`, () => failure(409, 'conflict', 'uploads_paused')))
    await toTheButton()
    await userEvent.click(useButton())
    expect(await alert()).toHaveTextContent('Image uploads are paused: the shared storage is full. Tell the course admin.')
    // The photo that arrived is not on the profile: it is deleted.
    await waitFor(() => expect(media.remove).toHaveBeenCalledWith('new-avatar'))
  })

  it('shows offline copy, and the generic message for anything else', async () => {
    media.upload.mockRejectedValueOnce(new DataError('offline'))
    await toTheButton()
    await userEvent.click(useButton())
    expect(await alert()).toHaveTextContent("You're offline. Retry when the connection is back.")
    media.upload.mockRejectedValueOnce(new Error('boom'))
    await userEvent.click(useButton())
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent("The image couldn't be uploaded. Try again."))
  })

  /** An upload that waits, so a test can leave the overlay while it is on its way. */
  function slowUpload() {
    const run: { signal?: AbortSignal; finish(): void } = { finish: () => undefined }
    media.upload.mockImplementationOnce(
      (_image: unknown, _kind: unknown, _on: unknown, s?: AbortSignal) =>
        new Promise((resolve) => {
          run.signal = s
          run.finish = () => resolve(wire('new-avatar'))
        }),
    )
    return run
  }

  it('stops the upload when Cancel is pressed', async () => {
    const run = slowUpload()
    await toTheButton()
    await userEvent.click(useButton())
    await waitFor(() => expect(run.signal).toBeDefined())
    expect(useButton()).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(run.signal!.aborted).toBe(true))
  })

  it('stops the upload on Escape', async () => {
    const run = slowUpload()
    await toTheButton()
    await userEvent.click(useButton())
    await waitFor(() => expect(run.signal).toBeDefined())
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(run.signal!.aborted).toBe(true))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('takes back an upload that arrives after Cancel, and sets no photo', async () => {
    const run = slowUpload()
    await toTheButton()
    await userEvent.click(useButton())
    await waitFor(() => expect(run.signal).toBeDefined())
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await act(async () => run.finish()) // the upload was already complete on the server when it was stopped
    await waitFor(() => expect(media.remove).toHaveBeenCalledWith('new-avatar'))
    expect(asked(ME_PATH, 'PATCH')).toHaveLength(0)
    expect(screen.queryByText('Photo updated.')).not.toBeInTheDocument()
  })

  it('leaves the overlay with Back: the upload is stopped', async () => {
    const run = slowUpload()
    const router = await toTheButton()
    await userEvent.click(useButton())
    await waitFor(() => expect(run.signal).toBeDefined())
    await act(async () => {
      await router.navigate(-1)
    })
    await waitFor(() => expect(run.signal!.aborted).toBe(true))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('holds Cancel and Escape while the profile is being set, so "Photo updated" is never shown after a cancel', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.patch(`*${PATHS.user}`, async ({ request }) => {
        await gate
        me = { ...me, ...((await request.json()) as object) }
        return data(me as never)
      }),
    )
    await toTheButton()
    await userEvent.click(useButton())
    await waitFor(() => expect(asked(ME_PATH, 'PATCH')).toHaveLength(1))
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(cancel)
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Crop your photo' })).toBeInTheDocument()
    expect(media.remove).not.toHaveBeenCalled()
    await act(async () => release())
    expect(await screen.findByText('Photo updated.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('holds Use photo after a refusal that trying again cannot change, and not after one that it can', async () => {
    media.upload.mockRejectedValueOnce(new DataError('conflict', 'x', 'quota_exceeded'))
    await toTheButton()
    await userEvent.click(useButton())
    expect(await alert()).toHaveTextContent('40 MB')
    expect(useButton()).toHaveAttribute('aria-disabled', 'true')
    expect(media.upload).toHaveBeenCalledTimes(1)
    await userEvent.click(useButton())
    expect(media.upload).toHaveBeenCalledTimes(1)
  })

  it('keeps Use photo available after a failure that a retry can fix', async () => {
    media.upload.mockRejectedValueOnce(new DataError('offline'))
    await toTheButton()
    await userEvent.click(useButton())
    await alert()
    expect(useButton()).not.toHaveAttribute('aria-disabled', 'true')
  })
})

describe('Remove photo', () => {
  const confirmDialog = () => screen.findByRole('dialog', { name: 'Remove your photo?' })

  it('is a danger outline button that asks first, and does nothing until confirmed', async () => {
    me = { ...me, avatarMediaId: 'old-photo' } as typeof ME
    open()
    const remove = await screen.findByRole('button', { name: 'Remove photo' })
    expect(remove).toHaveClass('border-danger', 'text-danger')
    await userEvent.click(remove)
    const dialog = await confirmDialog()
    expect(dialog).toHaveTextContent('Your photo is deleted. Your GitHub avatar or your initials show instead.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(asked(ME_PATH, 'PATCH')).toHaveLength(0)
  })

  it('patches the avatar to null, falls back (no photo, so no Remove) and asks for the usage again', async () => {
    me = { ...me, avatarMediaId: 'old-photo', githubUsername: 'maya-r' } as typeof ME
    open()
    const before = asked(PATHS.mediaUsage).length
    await userEvent.click(await screen.findByRole('button', { name: 'Remove photo' }))
    await userEvent.click(within(await confirmDialog()).getByRole('button', { name: 'Remove photo' }))
    await waitFor(() => expect(asked(ME_PATH, 'PATCH')).toHaveLength(1))
    expect(asked(ME_PATH, 'PATCH')[0]!.body).toEqual({ avatarMediaId: null })
    expect(await screen.findByText('Photo removed.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument())
    // Remove falls back to the next photo: the GitHub avatar.
    const row = document.querySelector('[data-slot="avatar-field"]')!
    await waitFor(() => expect(row.querySelector('img')).toHaveAttribute('src', 'https://github.com/maya-r.png?size=192'))
    await waitFor(() => expect(asked(PATHS.mediaUsage).length).toBeGreaterThan(before))
  })

  it('says so when it fails, keeps the dialog open to retry, and keeps the photo', async () => {
    me = { ...me, avatarMediaId: 'old-photo' } as typeof ME
    server.use(http.patch(`*${PATHS.user}`, () => failure(500, 'server')))
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Remove photo' }))
    const dialog = await confirmDialog()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove photo' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Remove photo' })).toBeInTheDocument()
  })

  it('has Hebrew copy', async () => {
    await initI18n('he')
    me = { ...me, avatarMediaId: 'old-photo' } as typeof ME
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'הסרת התמונה' }))
    expect(await screen.findByRole('dialog', { name: 'להסיר את התמונה?' })).toBeInTheDocument()
  })
})

describe('the admin line (IM-spec §3)', () => {
  const cohort = { usedBytes: 1536 * MB, cap: 4096 * MB, uploadsThisMonth: 37, uploadsCap: 400 }

  it('shows the cohort total and this month\'s uploads to the admin', async () => {
    me = { ...me, role: 'admin' }
    server.use(
      http.get(`*${PATHS.adminAccounts}`, () => data([])),
      http.get(`*${PATHS.mediaCohort}`, () => data(cohort)),
    )
    open()
    const card = (await screen.findByRole('heading', { level: 2, name: 'Accounts' })).closest('[data-slot="card"]') as HTMLElement
    expect(noMarks((await within(card).findByText(/^All images:/)).textContent)).toBe('All images: 1.5 GB of 4 GB')
    expect(within(card).getByText('37 of 400 uploads this month')).toBeInTheDocument()
  })

  it('shows it in Hebrew', async () => {
    await initI18n('he')
    me = { ...me, role: 'admin' }
    server.use(
      http.get(`*${PATHS.adminAccounts}`, () => data([])),
      http.get(`*${PATHS.mediaCohort}`, () => data(cohort)),
    )
    open()
    expect(noMarks((await screen.findByText(/^כל התמונות:/)).textContent)).toBe('כל התמונות: 1.5 GB מתוך 4 GB')
    expect(screen.getByText('37 מתוך 400 העלאות החודש')).toBeInTheDocument()
  })

  it('is not asked for, and not shown, for a member', async () => {
    server.use(http.get(`*${PATHS.mediaCohort}`, () => data(cohort)))
    open()
    await screen.findByRole('button', { name: 'Change photo' })
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(asked(PATHS.mediaCohort)).toHaveLength(0)
    expect(screen.queryByText(/^All images:/)).not.toBeInTheDocument()
  })
})
