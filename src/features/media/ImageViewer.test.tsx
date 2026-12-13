// The image viewer (PLAN IM.16, IM-spec §1): the images of a post, read through the post route, opened from the grid
// through the overlay URL so Back and Escape close it and focus returns to the tapped image.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, type JsonBodyType } from 'msw'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Post, PostImageView } from '@shared/domain/types.ts'
import { OverlayHost } from '@/app/OverlayHost'
import { useOverlay } from '@/app/overlay'
import { DataProvider } from '@/data'
import { data, OTHER, PATHS, post, server, sessionHandlers } from '@/data/http/test-server'
import { ImageGrid } from '@/features/post-card/ImageGrid'
import { initI18n } from '@/i18n'
import { ImageViewer } from './ImageViewer'

const img = (n: number, extra: Partial<PostImageView> = {}): PostImageView => ({ mediaId: `m${n}`, width: 800, height: 600, mime: 'image/webp', ...extra })
const imagePost = (images: PostImageView[]): Post => post('p1', { type: 'image', authorId: 'u2', images } as Partial<Post>)

let current: Post
beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  current = imagePost([img(1, { alt: 'The dashboard' }), img(2), img(3), img(4, { alt: 'צילום מסך' })])
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.post}`, ({ params }) =>
      params.id === 'p1'
        ? data({ ...current, latestLiker: {} } as unknown as JsonBodyType)
        : HttpResponse.json({ error: { code: 'not_found', message: 'x' } }, { status: 404 }),
    ),
    http.get(`*${PATHS.user}`, () => data({ ...OTHER, displayName: 'Omar Haddad' } as never)),
  )
})
afterEach(async () => {
  server.resetHandlers()
  server.events.removeAllListeners()
  await initI18n('en')
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <DataProvider>{children}</DataProvider>
  </QueryClientProvider>
)

async function open(index = 0) {
  const onClose = vi.fn()
  render(<ImageViewer overlay={{ view: 'image', postId: 'p1', index }} onClose={onClose} />, { wrapper })
  const dialog = screen.getByRole('dialog')
  await within(dialog).findByRole('img')
  return { onClose, dialog }
}
const shown = (dialog: HTMLElement) => within(dialog).getByRole('img')
const counter = (dialog: HTMLElement) => within(dialog).queryByText(/^\d+ \/ \d+$/)

describe('ImageViewer', () => {
  it('opens at the tapped image with the original, the counter and the description as a caption', async () => {
    const { dialog } = await open(0)
    expect(counter(dialog)).toHaveTextContent('1 / 4')
    expect(counter(dialog)).toHaveAttribute('dir', 'ltr')
    const pic = shown(dialog)
    expect(pic).toHaveAccessibleName('The dashboard')
    expect(pic.getAttribute('src')).toMatch(/\/api\/data\/media\/m1$/)
    expect(pic).toHaveAttribute('width', '800')
    expect(within(dialog).getAllByText('The dashboard').some((el) => el.tagName === 'P')).toBe(true)
    expect(within(dialog).getByRole('heading', { name: 'Image viewer' })).toBeInTheDocument()
  })

  it('starts at the index of the overlay and falls back to "Image n of N, by <name>"', async () => {
    const { dialog } = await open(1)
    expect(counter(dialog)).toHaveTextContent('2 / 4')
    expect(shown(dialog)).toHaveAccessibleName('Image 2 of 4, by Omar Haddad')
    // No description, no caption.
    expect(dialog.querySelectorAll('p')).toHaveLength(1)
  })

  it('moves with ArrowRight and ArrowLeft in English, and stops at the ends', async () => {
    const { dialog } = await open(1)
    await userEvent.keyboard('{ArrowRight}')
    expect(counter(dialog)).toHaveTextContent('3 / 4')
    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    expect(counter(dialog)).toHaveTextContent('4 / 4')
    expect(within(dialog).queryByRole('button', { name: 'Next image' })).toBeNull()
    await userEvent.keyboard('{ArrowLeft}')
    expect(counter(dialog)).toHaveTextContent('3 / 4')
  })

  it('reads ArrowRight as previous and ArrowLeft as next in Hebrew', async () => {
    await initI18n('he')
    const { dialog } = await open(1)
    expect(counter(dialog)).toHaveTextContent('2 / 4')
    await userEvent.keyboard('{ArrowRight}')
    expect(counter(dialog)).toHaveTextContent('1 / 4')
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(counter(dialog)).toHaveTextContent('3 / 4')
    // The picture is never mirrored; only the direction chevrons flip.
    expect(shown(dialog).className).not.toMatch(/scale-x|rtl:/)
    expect(within(dialog).getByRole('button', { name: 'התמונה הבאה' }).querySelector('svg')).toHaveClass('rtl:-scale-x-100')
  })

  it('has Previous and Next buttons, and shows the direction of a Hebrew description from its letters', async () => {
    const { dialog } = await open(2)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next image' }))
    expect(counter(dialog)).toHaveTextContent('4 / 4')
    expect(within(dialog).getByText('צילום מסך', { selector: 'p' })).toHaveAttribute('dir', 'rtl')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Previous image' }))
    expect(counter(dialog)).toHaveTextContent('3 / 4')
  })

  it('swipes: left to the next image in English, right to the previous', async () => {
    const { dialog } = await open(1)
    // Each image has its own stage: look it up again after a swipe.
    const swipe = (from: number, to: number) => {
      const stage = dialog.querySelector<HTMLElement>('[data-slot="image-stage"]')!
      fireEvent.pointerDown(stage, { pointerId: 1, clientX: from, clientY: 100 })
      fireEvent.pointerMove(stage, { pointerId: 1, clientX: (from + to) / 2, clientY: 102 })
      fireEvent.pointerUp(stage, { pointerId: 1, clientX: to, clientY: 104 })
    }
    swipe(300, 100)
    expect(counter(dialog)).toHaveTextContent('3 / 4')
    swipe(100, 300)
    expect(counter(dialog)).toHaveTextContent('2 / 4')
  })

  it('zooms with the zoom button and with a double tap, and resets on the next image', async () => {
    const { dialog } = await open(0)
    const pic = () => shown(dialog)
    expect(pic().style.transform).toContain('scale(1)')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zoom in' }))
    expect(pic().style.transform).toContain('scale(2.5)')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zoom out' }))
    expect(pic().style.transform).toContain('scale(1)')

    const stage = dialog.querySelector<HTMLElement>('[data-slot="image-stage"]')!
    const tap = () => {
      fireEvent.pointerDown(stage, { pointerId: 1, clientX: 50, clientY: 50 })
      fireEvent.pointerUp(stage, { pointerId: 1, clientX: 50, clientY: 50 })
    }
    tap()
    tap()
    expect(pic().style.transform).toContain('scale(2.5)')
    await userEvent.keyboard('{ArrowRight}')
    expect(pic().style.transform).toContain('scale(1)')
  })

  it('pinches to zoom', async () => {
    const { dialog } = await open(0)
    const stage = dialog.querySelector<HTMLElement>('[data-slot="image-stage"]')!
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerDown(stage, { pointerId: 2, clientX: 200, clientY: 100 })
    fireEvent.pointerMove(stage, { pointerId: 2, clientX: 300, clientY: 100 })
    expect(shown(dialog).style.transform).toMatch(/scale\(2(\.\d+)?\)/)
    fireEvent.pointerUp(stage, { pointerId: 2, clientX: 300, clientY: 100 })
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 100, clientY: 100 })
    // A pinch is not a tap or a swipe: still on the same image.
    expect(counter(dialog)).toHaveTextContent('1 / 4')
  })

  it('shows no counter or arrows for a single image', async () => {
    current = imagePost([img(1)])
    const { dialog } = await open(0)
    expect(counter(dialog)).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Next image' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Previous image' })).toBeNull()
  })

  it('closes with the Close button and with Escape', async () => {
    const { dialog, onClose } = await open(0)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('says so when the post is gone or has no images', async () => {
    render(<ImageViewer overlay={{ view: 'image', postId: 'gone', index: 0 }} onClose={vi.fn()} />, { wrapper })
    expect(await screen.findByText('This image is not available.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
  })
})

// The grid and the overlay together, in a router: opening pushes a history entry.
function Page() {
  const { open } = useOverlay()
  const navigate = useNavigate()
  return (
    <>
      <ImageGrid images={imagesOf(current)} author={{ displayName: 'Omar Haddad' }} onOpen={(index) => open({ view: 'image', postId: 'p1', index })} />
      <button type="button" onClick={() => void navigate(-1)}>
        history back
      </button>
      <OverlayHost />
    </>
  )
}
const imagesOf = (p: Post) => ('images' in p ? (p.images as PostImageView[]) : [])

function mountPage() {
  return render(
    <MemoryRouter initialEntries={['/p/p1']}>
      <Page />
    </MemoryRouter>,
    { wrapper },
  )
}

describe('ImageViewer from the grid', () => {
  it('opens at the tapped image, closes on Escape and gives the focus back to that image', async () => {
    mountPage()
    const tapped = screen.getByRole('button', { name: 'Image 3 of 4, by Omar Haddad' })
    await userEvent.click(tapped)
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).queryByText('3 / 4')).toBeInTheDocument())
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(tapped).toHaveFocus())
  })

  it('closes on Back (one history entry was pushed) and keeps the focus on the image', async () => {
    mountPage()
    const tapped = screen.getByRole('button', { name: 'The dashboard' })
    await userEvent.click(tapped)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'history back', hidden: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(tapped).toHaveFocus())
  })

  it('keeps the focus inside the viewer while it is open', async () => {
    mountPage()
    await userEvent.click(screen.getByRole('button', { name: 'The dashboard' }))
    const dialog = await screen.findByRole('dialog')
    for (let i = 0; i < 12; i++) await userEvent.tab()
    expect(dialog.contains(document.activeElement)).toBe(true)
  })
})
