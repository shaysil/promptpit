import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, MemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Post, RepoRef } from '@shared/domain/types.ts'
import { initI18n } from '@/i18n'
import { COPIED_MS } from './useCopyText'
import { PostCardView } from './PostCardView'

const NOW = new Date('2026-12-08T12:00:00Z')
const AUTHOR = { displayName: 'Maya Rosen', handle: 'maya-rosen' }
const BASE = { id: 'p1', authorId: 'u1', createdAt: '2026-12-08T07:00:00Z', likeCount: 0, commentCount: 0 }
const PROMPT_TEXT = 'You are a senior reviewer.\n1. bugs\n2. missing tests'
const PROMPT: Extract<Post, { type: 'prompt' }> = { ...BASE, type: 'prompt', prompt: PROMPT_TEXT, model: 'Claude Opus 5.5', caption: 'Review helper' }
const REPO: RepoRef = {
  owner: 'maya-rosen',
  name: 'habit-heatmap',
  url: 'https://github.com/maya-rosen/habit-heatmap',
  liveUrl: 'https://maya-rosen.github.io/habit-heatmap/',
  snapshot: {
    description: 'A 12-week habit heatmap',
    language: 'TypeScript',
    stars: 1400,
    pushedAt: '2026-12-07T10:00:00Z',
    defaultBranch: 'main',
    fetchedAt: '2026-12-08T10:00:00Z',
  },
}
const NO_LIVE: RepoRef = { ...REPO, liveUrl: undefined }
const LINK_REPO: Post = { ...BASE, type: 'link', url: REPO.url, repo: REPO }
const TEXT: Post = { ...BASE, type: 'text', caption: 'Small PRs are underrated.' }
const VIDEO: Post = { ...BASE, type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } }
const LINK: Post = { ...BASE, type: 'link', url: 'https://www.example.com/a' }

let writeText: ReturnType<typeof vi.fn>

beforeAll(async () => {
  await initI18n('en')
})

beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
})

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await initI18n('en')
})

type Props = Partial<React.ComponentProps<typeof PostCardView>>
const view = (post: Post, props: Props = {}) =>
  render(
    <MemoryRouter>
      <PostCardView post={post} author={AUTHOR} reaction={null} onReact={() => {}} onToggleLike={() => {}} now={NOW} {...props} />
    </MemoryRouter>,
  )
const card = () => screen.getByRole('article')
const strip = (text: string | null | undefined) => (text ?? '').replace(/[⁦-⁩]/g, '')

/** jsdom has no layout: say how much of an element is hidden. */
function overflowing(hidden: boolean) {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(hidden ? 200 : 100)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100)
}

describe('header', () => {
  it.each([
    ['a prompt', PROMPT, 'Shared a prompt, 5 h ago'],
    ['a project', LINK_REPO, 'Shared a project, 5 h ago'],
    ['a link', LINK, 'Shared a link, 5 h ago'],
    ['a video', VIDEO, 'Shared a video, 5 h ago'],
    ['a thought', TEXT, 'Shared a thought, 5 h ago'],
  ])('says "%s" and when', (_name, post, meta) => {
    view(post)
    const time = within(card()).getByText('5 h ago')
    expect(time.tagName).toBe('TIME')
    expect(time).toHaveAttribute('datetime', BASE.createdAt)
    expect(time.closest('p')).toHaveTextContent(meta)
    expect(time.closest('p')).toHaveClass('text-meta', 'text-muted')
  })

  it('is a 48 px avatar and the name as a link to the profile in 16/600', () => {
    const { container } = view(PROMPT)
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-12')
    const name = screen.getByRole('link', { name: 'Maya Rosen' })
    expect(name).toHaveAttribute('href', '/u/maya-rosen')
    expect(name).toHaveClass('text-name')
  })

  it('marks an edited post, and shows the menu only when one is passed', () => {
    const { rerender } = view({ ...PROMPT, editedAt: '2026-12-08T08:00:00Z' })
    expect(screen.getByText('edited')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'More options' })).not.toBeInTheDocument()
    rerender(
      <MemoryRouter>
        <PostCardView post={PROMPT} author={AUTHOR} reaction={null} onReact={() => {}} onToggleLike={() => {}} menu={<button aria-label="More options" />} now={NOW} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
  })

  it('words the meta in Hebrew', async () => {
    await initI18n('he')
    view(PROMPT)
    expect(within(card()).getByText('לפני 5 שע׳').closest('p')).toHaveTextContent('שיתוף פרומפט, לפני 5 שע׳')
  })

  it('sets the caption direction from its letters, not dir="auto"', () => {
    view({ ...TEXT, caption: 'שיתוף של פוסט קצר בעברית' })
    expect(screen.getByText(/שיתוף של פוסט/)).toHaveAttribute('dir', 'rtl')
  })
})

describe('card shape', () => {
  it('is a 16 px bordered card with the card shadow, and full-bleed on phones', () => {
    view(TEXT)
    expect(card()).toHaveClass('rounded-card', 'border', 'border-line', 'bg-bg', 'shadow-card')
    // Phone: no radius, no side borders, no shadow; 1 px --line top and bottom only.
    expect(card()).toHaveClass('max-sm:rounded-none', 'max-sm:border-x-0', 'max-sm:shadow-none')
  })

  it('a text post is the caption only: no body, no Copy', () => {
    view(TEXT)
    expect(within(card()).queryByRole('group')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument()
  })
})

describe('prompt post', () => {
  it('has the prompt block with the label and model, in DM Mono LTR, and no copy button inside it', () => {
    view(PROMPT)
    const block = screen.getByRole('group', { name: 'Prompt' })
    expect(block).toHaveClass('bg-brand-soft', 'border-brand-line', 'rounded-panel')
    expect(within(block).getByText('Claude Opus 5.5')).toHaveClass('text-muted')
    expect(within(block).queryByRole('button')).not.toBeInTheDocument()
    const text = within(block).getByText(/You are a senior reviewer/)
    expect(text).toHaveAttribute('dir', 'ltr')
    expect(text).toHaveClass('font-mono', 'text-code')
  })

  it('clamps to 6 lines (4 on phones) and shows "Show full prompt" only when something is hidden', () => {
    overflowing(true)
    view(PROMPT)
    const text = screen.getByText(/You are a senior reviewer/)
    expect(text).toHaveClass('line-clamp-4', 'sm:line-clamp-6')
    fireEvent.click(screen.getByRole('button', { name: 'Show full prompt' }))
    expect(text).toHaveFocus()
    expect(text).toHaveAttribute('tabindex', '-1')
    expect(text.className).not.toMatch(/line-clamp/)
    expect(screen.queryByRole('button', { name: 'Show full prompt' })).not.toBeInTheDocument()
  })

  it('has no "Show full prompt" when the prompt fits', () => {
    overflowing(false)
    view(PROMPT)
    expect(screen.queryByRole('button', { name: 'Show full prompt' })).not.toBeInTheDocument()
  })

  it('measures again once the fonts are ready, since DM Mono can wrap more than its fallback', async () => {
    let ready!: () => void
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise<void>((r) => (ready = r)) } })
    try {
      overflowing(false)
      view(PROMPT)
      expect(screen.queryByRole('button', { name: 'Show full prompt' })).not.toBeInTheDocument()
      overflowing(true)
      await act(async () => ready())
      expect(screen.getByRole('button', { name: 'Show full prompt' })).toBeInTheDocument()
    } finally {
      Reflect.deleteProperty(document, 'fonts')
    }
  })

  it('shows the whole prompt with no clamp and no button on the post page', () => {
    overflowing(true)
    view({ ...PROMPT, prompt: 'first\n\nsecond' }, { full: true })
    const text = screen.getByText(/first/)
    expect(text.className).not.toMatch(/line-clamp/)
    expect(text.textContent).toBe('first\n\nsecond')
    expect(screen.queryByRole('button', { name: 'Show full prompt' })).not.toBeInTheDocument()
  })

  it('clamps the output to 4 lines with "Show more", only when something is hidden', async () => {
    overflowing(true)
    view({ ...PROMPT, output: 'The answer is **42**.' })
    const output = await screen.findByRole('group', { name: 'Output' })
    const body = output.querySelector('[data-slot="output-body"]')!
    expect(body).toHaveClass('max-h-24', 'overflow-y-hidden')
    fireEvent.click(within(output).getByRole('button', { name: 'Show more' }))
    expect(body).toHaveFocus()
    expect(body).toHaveAttribute('tabindex', '-1')
    expect(body).not.toHaveClass('max-h-24')
    expect(within(output).queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
  })

  it('does not clamp the output on the post page, and has no "Show more" when it fits', async () => {
    overflowing(true)
    const { unmount } = view({ ...PROMPT, output: 'Long answer' }, { full: true })
    const output = await screen.findByRole('group', { name: 'Output' })
    expect(output.querySelector('[data-slot="output-body"]')).not.toHaveClass('max-h-24')
    expect(within(output).queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
    unmount()
    overflowing(false)
    view({ ...PROMPT, output: 'Short' })
    expect(within(await screen.findByRole('group', { name: 'Output' })).queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
  })

  it('attaches the repo as a one-line box with a primary Open app when it has a live URL', () => {
    view({ ...PROMPT, repo: REPO })
    const box = screen.getByRole('group', { name: 'maya-rosen/habit-heatmap' })
    expect(box).toHaveClass('rounded-panel', 'border-line')
    expect(within(box).getByText('maya-rosen/habit-heatmap')).toHaveAttribute('dir', 'ltr')
    expect(within(box).getByText('A 12-week habit heatmap')).toHaveClass('truncate')
    const open = within(box).getByRole('button', { name: 'Open app' })
    expect(open).toHaveClass('bg-brand')
    expect(within(box).queryByRole('button', { name: 'View code' })).not.toBeInTheDocument()
  })

  it('has a secondary View code instead of Open app without a live URL', () => {
    view({ ...PROMPT, repo: NO_LIVE })
    const box = screen.getByRole('group', { name: 'maya-rosen/habit-heatmap' })
    expect(within(box).queryByRole('button', { name: 'Open app' })).not.toBeInTheDocument()
    const code = within(box).getByRole('button', { name: 'View code' })
    expect(code).toHaveClass('border-line-strong')
    expect(code).not.toHaveClass('bg-brand')
    expect(box.querySelector('.bg-brand')).toBeNull()
  })
})

describe('project post', () => {
  it('is the project card: tint band, short name, owner/name, description, meta, View code and Open live app', () => {
    const { container } = view(LINK_REPO, { now: NOW })
    const project = screen.getByRole('group', { name: 'maya-rosen/habit-heatmap' })
    const band = project.querySelector('[data-slot="repo-band"]')!
    expect(band).toHaveClass('h-28', 'text-on-tint')
    expect(band.className).toMatch(/bg-tint-(butter|sky|mint|blush)/)
    expect(within(band as HTMLElement).getByText('habit-heatmap')).toHaveClass('text-title')
    expect(within(band as HTMLElement).getByText('maya-rosen/habit-heatmap')).toHaveAttribute('dir', 'ltr')
    expect(within(project).getByText('A 12-week habit heatmap')).toHaveClass('line-clamp-2')
    expect(container.querySelector('[data-slot="language-dot"]')).toHaveClass('size-2.5')
    expect(within(project).getByText('TypeScript')).toBeInTheDocument()
    expect(within(project).getByText('1,400 stars')).toHaveClass('sr-only')
    expect(within(project).getByText('Updated yesterday')).toBeInTheDocument()
    expect(within(project).getByRole('button', { name: 'View code' })).toHaveClass('border-line-strong')
    expect(within(project).getByRole('button', { name: 'Open live app' })).toHaveClass('bg-brand')
  })

  it('has no Open live app without a live URL', () => {
    view({ ...LINK_REPO, repo: NO_LIVE } as Post)
    expect(screen.queryByRole('button', { name: 'Open live app' })).not.toBeInTheDocument()
  })
})

describe('counts row', () => {
  it('is absent with no likes and no comments', () => {
    const { container } = view(PROMPT)
    expect(container.querySelector('[data-slot="counts-row"]')).toBeNull()
  })

  it('shows the heart circle and the likers, opening the likers list', () => {
    const onOpenLikers = vi.fn()
    const { container } = view({ ...PROMPT, likeCount: 2 }, { likerName: 'Sofia Alvarez', onOpenLikers })
    const row = container.querySelector('[data-slot="counts-row"]')!
    const likers = within(row as HTMLElement).getByRole('button', { name: /Sofia Alvarez.* and 1 other like this/ })
    expect(strip(likers.textContent)).toBe('Sofia Alvarez and 1 other')
    const heart = likers.querySelector('[data-slot="likers-heart"]')!
    expect(heart).toHaveClass('size-5', 'bg-brand', 'rounded-pill')
    expect(heart.querySelector('svg')).toHaveClass('fill-current')
    expect(heart.querySelector('svg')).toHaveClass('text-brand-foreground')
    fireEvent.click(likers)
    expect(onOpenLikers).toHaveBeenCalledOnce()
    expect(within(row as HTMLElement).queryByText(/comment/)).not.toBeInTheDocument()
  })

  it.each([
    [1, '1 comment'],
    [3, '3 comments'],
  ])('shows %i comments at the end, to the post page', (count, label) => {
    view({ ...PROMPT, commentCount: count })
    const link = within(card()).getByRole('link', { name: label })
    expect(link).toHaveAttribute('href', '/p/p1')
    expect(link).toHaveClass('ms-auto')
    expect(card().querySelector('[data-slot="likers-heart"]')).toBeNull()
  })

  it.each([
    [1, 'תגובה אחת'],
    [2, 'שתי תגובות'],
    [7, '7 תגובות'],
  ])('has the Hebrew plural for %i comments', async (count, label) => {
    await initI18n('he')
    view({ ...PROMPT, commentCount: count })
    expect(within(card()).getByRole('link', { name: label })).toBeInTheDocument()
  })

  it.each([
    [1, 'Sofia Alvarez', 'Sofia Alvarez likes this'],
    [3, 'Sofia Alvarez and 2 others', 'Sofia Alvarez and 2 others like this'],
  ])('names the liker for %i likes, and says "like this" in the accessible name only', (count, visible, name) => {
    view({ ...PROMPT, likeCount: count }, { likerName: 'Sofia Alvarez', onOpenLikers: () => {} })
    const button = screen.getByRole('button', { name: /like this|likes this/ })
    expect(strip(button.textContent)).toBe(visible)
    expect(strip(button.getAttribute('aria-label'))).toBe(name)
  })

  it('shows the reaction stack and "reacted" when the post has top reactions, and today\'s heart without them', () => {
    const { container } = view({ ...PROMPT, likeCount: 3, topReactions: ['like', 'fire'] }, { likerName: 'Sofia Alvarez', onOpenLikers: () => {} })
    expect(container.querySelectorAll('[data-slot="reaction-stack"] > span')).toHaveLength(2)
    expect(screen.getByRole('button', { name: /reacted to this/ })).toBeInTheDocument()
    expect(container.querySelector('[data-slot="likers-heart"]')).toBeNull()
  })

  it('a post with only likes keeps the single heart circle and "like this"', () => {
    const { container } = view({ ...PROMPT, likeCount: 3 }, { likerName: 'Sofia Alvarez', onOpenLikers: () => {} })
    expect(container.querySelector('[data-slot="reaction-stack"]')).toBeNull()
    expect(container.querySelector('[data-slot="likers-heart"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: /like this/ })).toBeInTheDocument()
  })

  it('falls back to the like count while the liker is unknown', () => {
    view({ ...PROMPT, likeCount: 3 }, { onOpenLikers: () => {} })
    expect(screen.getByRole('button', { name: '3 likes' })).toBeInTheDocument()
  })

  it('uses the page action for "N comments" when the card is the post page', () => {
    const onComment = vi.fn()
    view({ ...PROMPT, commentCount: 2 }, { full: true, onComment })
    expect(within(card()).queryByRole('link', { name: '2 comments' })).not.toBeInTheDocument()
    fireEvent.click(within(card()).getByRole('button', { name: '2 comments' }))
    expect(onComment).toHaveBeenCalledOnce()
  })
})

describe('action bar', () => {
  it('has Like and Comment on a text post: two equal 44 px buttons, no counts in them', () => {
    view({ ...TEXT, likeCount: 3, commentCount: 2 })
    const like = screen.getByRole('button', { name: 'Like' })
    const comment = within(card()).getByRole('link', { name: 'Comment' })
    for (const control of [like, comment]) expect(control).toHaveClass('h-11', 'text-label', 'text-muted', 'flex-1')
    expect(like).toHaveTextContent(/^Like$/)
    expect(comment).toHaveTextContent(/^Comment$/)
    expect(like.parentElement).toHaveClass('border-t', 'border-line', 'mx-2')
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument()
  })

  it('marks a liked post with aria-pressed, a filled heart and brand-text', () => {
    const { rerender } = view(TEXT)
    expect(screen.getByRole('button', { name: 'Like' })).toHaveAttribute('aria-pressed', 'false')
    rerender(
      <MemoryRouter>
        <PostCardView post={TEXT} author={AUTHOR} reaction="like" onReact={() => {}} onToggleLike={() => {}} now={NOW} />
      </MemoryRouter>,
    )
    const like = screen.getByRole('button', { name: 'Like' })
    expect(like).toHaveAttribute('aria-pressed', 'true')
    expect(like).toHaveClass('text-brand-text')
    expect(like.querySelector('svg')).toHaveClass('fill-current')
  })

  it('calls the like handler on each tap (the data layer coalesces them)', () => {
    const onToggleLike = vi.fn()
    view(TEXT, { onToggleLike })
    fireEvent.click(screen.getByRole('button', { name: 'Like' }))
    expect(onToggleLike).toHaveBeenCalledOnce()
  })

  it('Comment leads to the post page and asks for the comment field', async () => {
    const router = createMemoryRouter([
      { path: '/', element: <PostCardView post={TEXT} author={AUTHOR} reaction={null} onReact={() => {}} onToggleLike={() => {}} /> },
      { path: '/p/:postId', element: <p>post screen</p> },
    ])
    render(<RouterProvider router={router} />)
    const comment = within(card()).getByRole('link', { name: 'Comment' })
    expect(comment).toHaveAttribute('href', '/p/p1')
    await act(async () => void fireEvent.click(comment))
    expect(router.state.location.pathname).toBe('/p/p1')
    expect(router.state.location.state).toEqual({ focusComment: true })
  })

  it('pops the heart only when the viewer likes, and only fades it under reduced motion', () => {
    const card = (liked: boolean) => (
      <MemoryRouter>
        <PostCardView post={TEXT} author={AUTHOR} reaction={liked ? 'like' : null} onReact={() => {}} onToggleLike={() => {}} now={NOW} />
      </MemoryRouter>
    )
    const { rerender } = render(card(false))
    const heart = () => screen.getByRole('button', { name: 'Like' }).querySelector('svg')!
    fireEvent.click(screen.getByRole('button', { name: 'Like' }))
    rerender(card(true))
    expect(heart()).toHaveClass('motion-safe:animate-like-pop', 'motion-reduce:animate-like-fade')
    // jsdom has no AnimationEvent, so React listens for the prefixed name there.
    fireEvent(heart(), new Event('webkitAnimationEnd', { bubbles: true }))
    expect(heart().getAttribute('class')).not.toMatch(/animate-/)
  })

  it('does not pop a post that is already liked, or on unlike', () => {
    view(TEXT, { reaction: 'like' })
    const like = screen.getByRole('button', { name: 'Like' })
    expect(like.querySelector('svg')!.getAttribute('class')).not.toMatch(/animate-/)
    fireEvent.click(like)
    expect(like.querySelector('svg')!.getAttribute('class')).not.toMatch(/animate-/)
  })

  it('on the post page, Comment is a button that calls onComment', () => {
    const onComment = vi.fn()
    view(TEXT, { full: true, onComment })
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    expect(onComment).toHaveBeenCalledOnce()
  })

  it('has Copy prompt only on prompt posts, as the third button', () => {
    view(PROMPT)
    const bar = screen.getByRole('button', { name: 'Like' }).parentElement!
    expect([...bar.children].filter((el) => !el.classList.contains('sr-only')).map((el) => el.textContent)).toEqual(['Like', 'Comment', 'Copy prompt'])
    expect(bar).toHaveClass('grid-cols-3')
  })

  it('copies the whole prompt, reads Copied for 2000 ms (announced politely), then reverts', async () => {
    vi.useFakeTimers()
    view(PROMPT)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(writeText).toHaveBeenCalledExactlyOnceWith(PROMPT_TEXT)
    const button = screen.getByRole('button', { name: 'Copied' })
    expect(button).toHaveTextContent(/^Copied$/)
    expect(button.querySelector('svg')).toHaveClass('lucide-check')
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Copied')
    expect(status).toHaveAttribute('aria-live', 'polite')
    act(() => void vi.advanceTimersByTime(COPIED_MS - 1))
    expect(button).toHaveTextContent(/^Copied$/)
    act(() => void vi.advanceTimersByTime(1))
    expect(button).toHaveTextContent(/^Copy prompt$/)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(COPIED_MS).toBe(2000)
  })

  it('copies once on a double click', async () => {
    let resolve!: () => void
    writeText.mockReturnValue(new Promise<void>((r) => (resolve = r)))
    view(PROMPT)
    const button = screen.getByRole('button', { name: 'Copy prompt' })
    act(() => {
      fireEvent.click(button)
      fireEvent.click(button)
    })
    await act(async () => resolve())
    expect(writeText).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('does not claim Copied when the clipboard refuses, and toasts', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    writeText.mockRejectedValue(new Error('denied'))
    view(PROMPT)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toHaveTextContent(/^Copy prompt$/)
    expect(error).toHaveBeenCalledExactlyOnceWith("Couldn't copy the prompt. Try again.")
  })

  it('stays silent when the write finishes after unmount', async () => {
    vi.useFakeTimers()
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    let resolve!: () => void
    writeText.mockReturnValue(new Promise<void>((r) => (resolve = r)))
    const { unmount } = view(PROMPT)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    unmount()
    await act(async () => resolve())
    expect(vi.getTimerCount()).toBe(0)
    expect(error).not.toHaveBeenCalled()
  })

  it('a second copy restarts the 2 s window', async () => {
    vi.useFakeTimers()
    view(PROMPT)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    act(() => void vi.advanceTimersByTime(1500))
    const button = screen.getByRole('button', { name: 'Copied' })
    fireEvent.click(button)
    await act(async () => {})
    act(() => void vi.advanceTimersByTime(1500))
    expect(button).toHaveTextContent(/^Copied$/)
    act(() => void vi.advanceTimersByTime(500))
    expect(button).toHaveTextContent(/^Copy prompt$/)
  })

  it('also reports a missing clipboard (an insecure context) as a failure', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    view(PROMPT)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(error).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeInTheDocument()
  })

  it('words a refused copy in Hebrew when the page is Hebrew', async () => {
    await initI18n('he')
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    writeText.mockRejectedValue(new Error('denied'))
    view(PROMPT)
    fireEvent.click(screen.getByRole('button', { name: 'העתקה של הפרומפט' }))
    await act(async () => {})
    expect(error).toHaveBeenCalledExactlyOnceWith('לא ניתן היה להעתיק את הפרומפט. אפשר לנסות שוב.')
  })

  it('a failed write after unmount stays silent too', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    let reject!: (e: Error) => void
    writeText.mockReturnValue(new Promise<void>((_, r) => (reject = r)))
    const { unmount } = view(PROMPT)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    unmount()
    await act(async () => reject(new Error('denied')))
    expect(error).not.toHaveBeenCalled()
  })

  it.each([
    ['en', 'Copy prompt', 'Copy prompt'],
    ['he', 'העתקה', 'העתקה של הפרומפט'],
  ] as const)('in %s shows a short Copy label that starts its accessible name and truncates', async (lang, label, name) => {
    await initI18n(lang)
    view(PROMPT)
    const copy = screen.getByRole('button', { name })
    expect(copy).toHaveTextContent(label)
    expect(copy.textContent).toBe(label)
    expect(name.startsWith(label)).toBe(true)
    expect(within(copy).getByText(label)).toHaveClass('truncate', 'min-w-0')
  })

  it('is worded in Hebrew', async () => {
    await initI18n('he')
    view(PROMPT)
    expect(screen.getByRole('button', { name: 'לייק' })).toBeInTheDocument()
    expect(within(card()).getByRole('link', { name: 'תגובה' })).toBeInTheDocument()
  })
})
