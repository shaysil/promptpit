import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Post } from '@shared/domain/types.ts'
import { initI18n } from '@/i18n'
import { LikersLine } from './LikersLine'
import { PostRow } from './PostRow'
import { PromptCard } from './PromptCard'

const NOW = new Date('2026-12-08T12:00:00Z')
const AUTHOR = { displayName: 'Maya Rosen', handle: 'maya-rosen' }
const BASE = { id: 'p1', authorId: 'u1', createdAt: '2026-12-08T10:00:00Z', likeCount: 0, commentCount: 0 }
const PROMPT: Extract<Post, { type: 'prompt' }> = {
  ...BASE,
  type: 'prompt',
  prompt: 'Build a tracker.\n\nUse   React.',
  model: 'Claude Opus 5.5',
  caption: '"No date" במקום לנחש, זה השינוי הכי חכם פה',
  likeCount: 24,
  commentCount: 1,
}
const REPO = { owner: 'maya-rosen', name: 'habit-heatmap', url: 'https://github.com/maya-rosen/habit-heatmap' }

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  await initI18n('en')
})

const inRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('PromptCard', () => {
  const card = (post = PROMPT, onToggleLike = () => {}, liked = false) =>
    inRouter(<PromptCard post={post} author={AUTHOR} href="/p/p1" liked={liked} onToggleLike={onToggleLike} now={NOW} />)

  it('has the clamped prompt, the caption in its own direction, and a footer with name, time and counts', () => {
    const { container } = card()
    expect(screen.getByRole('group', { name: 'Prompt' }).querySelector('p')).toHaveClass('line-clamp-5')
    const caption = screen.getByText(/No date/)
    expect(caption).toHaveAttribute('dir', 'rtl')
    expect(caption).toHaveClass('line-clamp-2')
    expect(screen.getByText('Maya Rosen')).toHaveClass('text-label', 'truncate')
    expect(screen.getByText('2 h')).toHaveAttribute('datetime', PROMPT.createdAt)
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-7')
    expect(screen.queryByRole('button', { name: 'Show full prompt' })).not.toBeInTheDocument()
  })

  it('opens the post page from a stretched link, with Copy, Like and Comment above it as 44 px targets', () => {
    const onToggleLike = vi.fn()
    card(PROMPT, onToggleLike)
    const open = screen.getByRole('link', { name: /Open the post by .*Maya Rosen/ })
    expect(open).toHaveAttribute('href', '/p/p1')
    expect(open).toHaveClass('absolute', 'inset-0')
    const like = screen.getByRole('button', { name: 'Like, 24 likes' })
    const comment = screen.getByRole('link', { name: 'Comment, 1 comment' })
    expect(comment).toHaveAttribute('href', '/p/p1')
    for (const control of [like, comment, screen.getByRole('button', { name: 'Copy prompt' })]) {
      expect(control).toHaveClass('relative', 'z-10', 'h-11', 'min-w-11')
      expect(open).not.toContainElement(control)
    }
    fireEvent.click(like)
    expect(onToggleLike).toHaveBeenCalledOnce()
  })

  it.each(
    (['en', 'he'] as const).flatMap((lang) => [1, 2, 24].map((count) => [lang, count] as const)),
  )('in %s with a count of %i, every named control contains its visible text (WCAG 2.5.3)', async (lang, count) => {
    await initI18n(lang)
    const { container } = card({ ...PROMPT, likeCount: count, commentCount: count })
    const named = [...container.querySelectorAll('button[aria-label], a[aria-label]')].filter((el) => el.textContent?.trim())
    // Copy, Like and Comment: the stretched link has no visible text.
    expect(named.map((el) => el.textContent)).toEqual([lang === 'he' ? 'העתקה' : 'Copy', String(count), String(count)])
    for (const el of named) expect(el.getAttribute('aria-label')).toContain(el.textContent!.trim())
  })

  it('insets the outline of the stretched link, so the card does not cut it', () => {
    card()
    expect(screen.getByRole('link', { name: /Open the post by/ })).toHaveClass('focus-visible:-outline-offset-2')
  })

  it('hides a count of 0 and marks a liked post with a filled violet heart', () => {
    card({ ...PROMPT, likeCount: 0, commentCount: 0 })
    expect(screen.getByRole('button', { name: 'Like' })).toHaveTextContent(/^$/)
    expect(screen.getByRole('button', { name: 'Like' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('link', { name: 'Comment' })).toHaveTextContent(/^$/)
  })

  it('fills the heart when liked', () => {
    card(PROMPT, () => {}, true)
    const like = screen.getByRole('button', { name: 'Like, 24 likes' })
    expect(like).toHaveAttribute('aria-pressed', 'true')
    expect(like.querySelector('svg')).toHaveClass('fill-current', 'text-like')
  })

  it('has no solid violet control', () => {
    const { container } = card()
    expect(container.querySelector('.bg-brand')).toBeNull()
  })
})

describe('PostRow', () => {
  const row = (post: Post, liked = false) => inRouter(<PostRow post={post} author={AUTHOR} href="/p/p1" liked={liked} now={NOW} />)

  it.each([
    ['Prompt', PROMPT, 'Build a tracker. Use React.'],
    ['Project', { ...BASE, type: 'link', url: REPO.url, repo: REPO }, 'maya-rosen/habit-heatmap'],
    ['Link', { ...BASE, type: 'link', url: 'https://www.example.com/a/b' }, 'example.com'],
    ['Video', { ...BASE, type: 'video', video: { source: 'youtube', id: 'x', url: 'https://youtu.be/x' } }, 'youtu.be'],
  ] as const)('a %s post has its type chip and one LTR mono line', (chip, post, line) => {
    const { container } = row(post as Post)
    expect(container.querySelector('[data-slot="type-chip"]')).toHaveTextContent(chip)
    const mono = container.querySelector('[data-slot="mono-line"]')!
    expect(mono.textContent).toBe(line)
    expect(mono).toHaveAttribute('dir', 'ltr')
    expect(mono).toHaveClass('font-mono', 'truncate')
  })

  it('a text post is a Note with no mono line; the Prompt chip alone is on brand-soft', () => {
    const { container } = row({ ...BASE, type: 'text', caption: 'Hello' })
    const chip = container.querySelector('[data-slot="type-chip"]')!
    expect(chip).toHaveTextContent('Note')
    expect(chip).toHaveClass('bg-surface')
    expect(container.querySelector('[data-slot="mono-line"]')).toBeNull()
  })

  it('shows avatar 36, name, short time, a one-line caption and small counts, and opens the post', () => {
    const { container } = row(PROMPT)
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-9')
    expect(screen.getByText('2 h')).toHaveClass('text-small')
    expect(screen.getByText(/No date/)).toHaveClass('truncate')
    expect(screen.getByText(/No date/)).toHaveAttribute('dir', 'rtl')
    expect(container.querySelector('[data-slot="type-chip"]')).toHaveClass('bg-brand-soft', 'text-brand-text')
    expect(screen.getByText('24 likes')).toHaveClass('sr-only')
    expect(screen.getByText('1 comment')).toHaveClass('sr-only')
    expect(screen.getByRole('link')).toHaveAttribute('href', '/p/p1')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('hides zero counts', () => {
    const { container } = row({ ...PROMPT, likeCount: 0, commentCount: 0 })
    expect(container.querySelector('[data-slot="row-counts"]')).toBeEmptyDOMElement()
  })
})

describe('LikersLine', () => {
  const text = () => screen.queryByRole('button')?.textContent?.replace(/[⁨⁩]/g, '')
  const name = () => screen.queryByRole('button')?.getAttribute('aria-label')?.replace(/[⁨⁩]/g, '')
  const line = (count: number) => render(<LikersLine name="Sofia Alvarez" count={count} onOpen={() => {}} />)

  it('is absent with no likes', () => {
    const { container } = line(0)
    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    [1, 'Sofia Alvarez', 'Sofia Alvarez likes this'],
    [2, 'Sofia Alvarez and 1 other', 'Sofia Alvarez and 1 other like this'],
    [3, 'Sofia Alvarez and 2 others', 'Sofia Alvarez and 2 others like this'],
  ])('%i likes in English', (count, visible, accessible) => {
    line(count)
    expect(text()).toBe(visible)
    expect(name()).toBe(accessible)
  })

  it.each([
    [1, 'Sofia Alvarez', 'לייק מאת Sofia Alvarez'],
    [2, 'Sofia Alvarez ועוד אחד', 'לייק מאת Sofia Alvarez ועוד אדם אחד'],
    [3, 'Sofia Alvarez ועוד שניים', 'לייק מאת Sofia Alvarez ועוד שני אנשים'],
    [23, 'Sofia Alvarez ועוד 22', 'לייק מאת Sofia Alvarez ועוד 22 אנשים'],
  ])('%i likes in Hebrew (impersonal)', async (count, visible, accessible) => {
    await initI18n('he')
    line(count)
    expect(text()).toBe(visible)
    expect(name()).toBe(accessible)
  })

  it('without a way to open the list, is plain text that still reads "like this" to a screen reader', () => {
    const { container } = render(<LikersLine name="Sofia Alvarez" count={2} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    const strip = (value: string | null) => value?.replace(/[⁨⁩]/g, '')
    expect(strip(container.querySelector('.sr-only')!.textContent)).toBe('Sofia Alvarez and 1 other like this')
    expect(strip(container.querySelector('p > span[aria-hidden]:last-of-type')!.textContent)).toBe('Sofia Alvarez and 1 other')
  })

  it('wraps instead of cutting a name, isolates it, is 44 px tall and opens the likers', () => {
    const onOpen = vi.fn()
    render(<LikersLine name="Sofia Alvarez" count={3} onOpen={onOpen} />)
    const button = screen.getByRole('button')
    expect(button.textContent).toContain('⁨Sofia Alvarez⁩')
    expect(button).toHaveClass('min-h-11', 'break-words')
    expect(button.className).not.toMatch(/truncate|whitespace-nowrap|line-clamp/)
    fireEvent.click(button)
    expect(onOpen).toHaveBeenCalledOnce()
  })
})
