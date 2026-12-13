import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PostImageView } from '@shared/domain/types.ts'
import { DataProvider } from '@/data'
import { initI18n } from '@/i18n'
import { ImageGrid } from './ImageGrid'

beforeAll(async () => {
  await initI18n('en')
})
afterEach(async () => {
  window.matchMedia = originalMatchMedia
  await initI18n('en')
})

const originalMatchMedia = window.matchMedia
const AUTHOR = { displayName: 'Omar Haddad' }
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <DataProvider>{children}</DataProvider>
  </QueryClientProvider>
)

const img = (n: number, extra: Partial<PostImageView> = {}): PostImageView => ({
  mediaId: `m${n}`,
  width: 800,
  height: 600,
  mime: 'image/webp',
  thumbReady: true,
  ...extra,
})
const many = (n: number) => Array.from({ length: n }, (_, i) => img(i + 1))
const grid = () => document.querySelector<HTMLElement>('[data-slot="image-grid"]')!
// jsdom writes the ratio as "0.8 / 1".
const ratio = () => Number(grid().style.aspectRatio.split('/')[0])
const reduceMotion = (reduce: boolean) => {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
}

describe('ImageGrid layouts', () => {
  it.each([
    [1, 'single', 'grid-cols-1'],
    [2, 'pair', 'grid-cols-2'],
    [3, 'one-two', 'grid-rows-2'],
    [4, 'quad', 'aspect-square'],
  ])('lays out %i image(s) as %s', (n, layout, cls) => {
    render(<ImageGrid images={many(n)} author={AUTHOR} />, { wrapper })
    expect(grid()).toHaveAttribute('data-layout', layout)
    expect(grid().className).toContain(cls)
    expect(screen.getAllByRole('img')).toHaveLength(n)
    // 12 px radius and 2 px gaps.
    expect(grid().className).toContain('rounded-panel')
    expect(grid().className).toContain('gap-0.5')
  })

  it('makes the first of three images the large one, spanning both rows', () => {
    render(<ImageGrid images={many(3)} author={AUTHOR} />, { wrapper })
    const cells = grid().querySelectorAll('[data-slot="image-cell"]')
    expect(cells[0]).toHaveClass('row-span-2')
    expect(cells[1]).not.toHaveClass('row-span-2')
  })

  it('shows two images as squares side by side', () => {
    render(<ImageGrid images={many(2)} author={AUTHOR} />, { wrapper })
    for (const cell of grid().querySelectorAll('[data-slot="image-cell"]')) expect(cell).toHaveClass('aspect-square')
  })

  it('keeps the ratio of a single image, clamped between 4:5 and 16:9', () => {
    const { rerender } = render(<ImageGrid images={[img(1, { width: 400, height: 1000 })]} author={AUTHOR} />, { wrapper })
    expect(ratio()).toBeCloseTo(0.8)
    rerender(<ImageGrid images={[img(1, { width: 1600, height: 400 })]} author={AUTHOR} />)
    expect(ratio()).toBeCloseTo(16 / 9)
    rerender(<ImageGrid images={[img(1, { width: 800, height: 600 })]} author={AUTHOR} />)
    expect(ratio()).toBeCloseTo(4 / 3)
  })

  it('shows at most four images', () => {
    render(<ImageGrid images={many(6)} author={AUTHOR} />, { wrapper })
    expect(screen.getAllByRole('img')).toHaveLength(4)
  })
})

describe('ImageGrid pictures', () => {
  it('gives each image its stored size, async decoding, lazy loading and the thumbnail address', () => {
    render(<ImageGrid images={[img(1, { width: 640, height: 480 })]} author={AUTHOR} />, { wrapper })
    const pic = screen.getByRole('img')
    expect(pic).toHaveAttribute('width', '640')
    expect(pic).toHaveAttribute('height', '480')
    expect(pic).toHaveAttribute('decoding', 'async')
    expect(pic).toHaveAttribute('loading', 'lazy')
    expect(pic.getAttribute('src')).toMatch(/\/media\/m1\?v=thumb$/)
  })

  it('loads at once on the first card', () => {
    render(<ImageGrid images={many(2)} author={AUTHOR} eager />, { wrapper })
    for (const pic of screen.getAllByRole('img')) expect(pic).toHaveAttribute('loading', 'eager')
  })

  it('describes an image with the author text, or "Image 2 of 3, by <name>"', () => {
    const images = [img(1, { alt: 'The dashboard' }), img(2), img(3)]
    render(<ImageGrid images={images} author={AUTHOR} />, { wrapper })
    expect(screen.getByRole('img', { name: 'The dashboard' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Image 2 of 3, by Omar Haddad' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Image 3 of 3, by Omar Haddad' })).toBeInTheDocument()
  })

  it('sets the direction of the description from its letters, not the page', () => {
    render(<ImageGrid images={[img(1, { alt: 'צילום מסך של הלוח' })]} author={AUTHOR} />, { wrapper })
    expect(screen.getByRole('img')).toHaveAttribute('dir', 'rtl')
  })

  it('labels the group "Screenshots" on a prompt or link post', () => {
    render(<ImageGrid images={many(2)} author={AUTHOR} label="screenshots" />, { wrapper })
    const group = screen.getByRole('group', { name: 'Screenshots' })
    expect(within(group).getAllByRole('img')).toHaveLength(2)
  })

  it('opens the viewer at the tapped image, and is plain pictures without a handler', async () => {
    const onOpen = vi.fn()
    const { rerender } = render(<ImageGrid images={many(3)} author={AUTHOR} onOpen={onOpen} />, { wrapper })
    await userEvent.click(screen.getByRole('button', { name: 'Image 2 of 3, by Omar Haddad' }))
    expect(onOpen).toHaveBeenCalledWith(1)
    rerender(<ImageGrid images={many(3)} author={AUTHOR} />)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})

describe('ImageGrid in Hebrew', () => {
  it('keeps the first image first in the document (the inline-start in a right-to-left grid) and never mirrors a picture', async () => {
    await initI18n('he')
    expect(document.documentElement.dir).toBe('rtl')
    render(<ImageGrid images={many(4)} author={{ displayName: 'עומר חדאד' }} />, { wrapper })
    const pics = screen.getAllByRole('img')
    expect(pics[0]!.getAttribute('src')).toContain('/m1?')
    expect(pics[3]!.getAttribute('src')).toContain('/m4?')
    // The grid takes its direction from the page, and nothing flips a picture.
    expect(grid()).not.toHaveAttribute('dir')
    expect(grid().className).not.toMatch(/scale-x|rtl:/)
    for (const pic of pics) expect(pic.className).not.toMatch(/scale-x|rtl:|-scale/)
    expect(pics[1]).toHaveAccessibleName('תמונה 2 מתוך 4, מאת עומר חדאד')
  })
})

describe('ImageGrid animated GIFs', () => {
  const gif = (n = 1, extra: Partial<PostImageView> = {}) => img(n, { mime: 'image/gif', ...extra })
  const originalOf = (id: string) => new RegExp(`/media/${id}$`)

  it('plays an animated GIF at once (the original) without the preference, and shows no play button', () => {
    reduceMotion(false)
    render(<ImageGrid images={[gif()]} author={AUTHOR} />, { wrapper })
    expect(screen.getByRole('img').getAttribute('src')).toMatch(originalOf('m1'))
    expect(screen.queryByRole('button', { name: /animation/ })).toBeNull()
  })

  it('under reduced motion shows the still thumbnail and a play button named by its place, and plays and pauses on press', async () => {
    reduceMotion(true)
    render(<ImageGrid images={[img(1), gif(2), img(3)]} author={AUTHOR} />, { wrapper })
    for (const pic of screen.getAllByRole('img')) expect(pic.getAttribute('src')).toMatch(/\?v=thumb$/)
    // One button: for the GIF only, named "2 of 3".
    expect(screen.getAllByRole('button', { name: /animation/ })).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Play animation 2 of 3' }))
    expect(screen.getAllByRole('img')[1]!.getAttribute('src')).toMatch(originalOf('m2'))
    await userEvent.click(screen.getByRole('button', { name: 'Pause animation 2 of 3' }))
    expect(screen.getAllByRole('img')[1]!.getAttribute('src')).toMatch(/\?v=thumb$/)
    expect(screen.getByRole('button', { name: 'Play animation 2 of 3' })).toBeInTheDocument()
  })

  it('names the play button without a position when the GIF is the only image', () => {
    reduceMotion(true)
    render(<ImageGrid images={[gif()]} author={AUTHOR} />, { wrapper })
    expect(screen.getByRole('button', { name: 'Play animation' })).toBeInTheDocument()
  })

  it('under reduced motion, a GIF without a ready thumbnail shows a placeholder with its description, and no <img> until pressed', async () => {
    reduceMotion(true)
    const { container } = render(<ImageGrid images={[gif(1, { thumbReady: false, alt: 'A demo' })]} author={AUTHOR} />, { wrapper })
    // The thumbnail address would redirect to the animated original: nothing is requested.
    expect(container.querySelector('img')).toBeNull()
    const placeholder = screen.getByRole('img', { name: 'A demo' })
    expect(placeholder).toHaveClass('bg-surface')
    expect(placeholder).toHaveTextContent('A demo')
    await userEvent.click(screen.getByRole('button', { name: 'Play animation' }))
    expect(container.querySelector('img')!.getAttribute('src')).toMatch(originalOf('m1'))
    await userEvent.click(screen.getByRole('button', { name: 'Pause animation' }))
    expect(container.querySelector('img')).toBeNull()
  })

  it('a placeholder without a description is named "Image n of N, by <name>" and shows no text', () => {
    reduceMotion(true)
    render(<ImageGrid images={[gif(1, { thumbReady: false }), img(2)]} author={AUTHOR} />, { wrapper })
    expect(screen.getByRole('img', { name: 'Image 1 of 2, by Omar Haddad' })).toHaveTextContent('')
  })

  it('a still image uses the thumbnail address whatever thumbReady says (the original is a picture too)', () => {
    reduceMotion(true)
    render(<ImageGrid images={[img(1, { thumbReady: false })]} author={AUTHOR} />, { wrapper })
    expect(screen.getByRole('img').getAttribute('src')).toMatch(/\?v=thumb$/)
  })
})
