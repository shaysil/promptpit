import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { RepoRef } from '@shared/domain/types.ts'
import { languageColor } from '@/design/languageColors'
import { initI18n } from '@/i18n'
import { RepoAttachment } from './RepoAttachment'
import { RepoCard } from './RepoCard'

const NOW = new Date('2026-12-08T12:00:00Z')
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

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  await initI18n('en')
})

const card = (props: Partial<React.ComponentProps<typeof RepoCard>> = {}) =>
  render(<RepoCard repo={REPO} onViewCode={() => {}} onOpenLive={() => {}} now={NOW} {...props} />)

describe('RepoCard (the project card)', () => {
  it('has a tint band with the GitHub logo, the short name and the LTR full name, then description and whole meta items', () => {
    const { container } = card()
    const group = screen.getByRole('group', { name: 'maya-rosen/habit-heatmap' })
    expect(group).toHaveClass('rounded-panel', 'border', 'border-line')
    const band = container.querySelector('[data-slot="repo-band"]')!
    expect(band).toHaveClass('h-28', 'text-on-tint')
    expect(band.querySelector('svg')).not.toBeNull()
    expect(band).toHaveTextContent('habit-heatmapmaya-rosen/habit-heatmap')
    expect(screen.getByText('habit-heatmap')).toHaveClass('text-title')
    expect(screen.getByText('maya-rosen/habit-heatmap')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('A 12-week habit heatmap')).toHaveClass('line-clamp-2')
    expect(screen.getByText('A 12-week habit heatmap')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('TypeScript').parentElement).toHaveClass('whitespace-nowrap')
    expect(screen.getByText('1,400').parentElement).toHaveClass('whitespace-nowrap')
    expect(screen.getByText('1,400 stars')).toHaveClass('sr-only')
    expect(screen.getByText('Updated yesterday')).toHaveClass('whitespace-nowrap')
  })

  it('colours the language dot with GitHub\'s colour, or --muted for an unknown language', () => {
    const { container, rerender } = card()
    const dot = () => container.querySelector('[data-slot="language-dot"]') as HTMLElement
    expect(dot()).toHaveStyle({ backgroundColor: languageColor('TypeScript')! })
    expect(dot()).toHaveAttribute('aria-hidden', 'true')
    rerender(<RepoCard repo={{ ...REPO, snapshot: { ...REPO.snapshot!, language: 'Brainfuck' } }} onViewCode={() => {}} onOpenLive={() => {}} />)
    expect(dot()).toHaveClass('bg-muted')
  })

  it('has View code (secondary) and Open live app (the one solid button)', () => {
    const onViewCode = vi.fn()
    const onOpenLive = vi.fn()
    card({ onViewCode, onOpenLive })
    const code = screen.getByRole('button', { name: 'View code' })
    const live = screen.getByRole('button', { name: 'Open live app' })
    expect(code).not.toHaveClass('bg-brand')
    expect(code).toHaveClass('border-line-strong')
    expect(live).toHaveClass('bg-brand')
    fireEvent.click(code)
    fireEvent.click(live)
    expect(onViewCode).toHaveBeenCalledOnce()
    expect(onOpenLive).toHaveBeenCalledOnce()
  })

  it('offers only View code without a live URL, and hides zero stars', () => {
    card({ repo: { ...REPO, liveUrl: undefined, snapshot: { ...REPO.snapshot!, stars: 0 } } })
    expect(screen.getByRole('button', { name: 'View code' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open live app' })).not.toBeInTheDocument()
    expect(screen.queryByText(/stars?$/)).not.toBeInTheDocument()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('shows a skeleton while loading', () => {
    const { container } = card({ status: 'loading' })
    expect(screen.getByRole('status')).toHaveTextContent('Loading the preview')
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it.each([
    ['error', 'Preview unavailable'],
    ['rate-limited', 'GitHub previews are busy right now. Try again in a few minutes.'],
  ] as const)('on %s says so and keeps the repo name and an Open on GitHub link', (status, message) => {
    card({ status })
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByText('maya-rosen/habit-heatmap')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Open on GitHub' })
    expect(link).toHaveAttribute('href', REPO.url)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noreferrer')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('is worded in Hebrew', async () => {
    await initI18n('he')
    card()
    expect(screen.getByRole('button', { name: 'לצפייה בקוד' })).toBeInTheDocument()
    expect(screen.getByText('עודכן אתמול')).toBeInTheDocument()
  })
})

describe('RepoAttachment', () => {
  const attachment = (repo: RepoRef = REPO, onViewCode = () => {}, onOpenLive = () => {}) =>
    render(<RepoAttachment repo={repo} onViewCode={onViewCode} onOpenLive={onOpenLive} />)

  it('is one line: logo square, LTR owner/name and a one-line description that opens the code', () => {
    const onViewCode = vi.fn()
    const { container } = attachment(REPO, onViewCode)
    const box = screen.getByRole('group', { name: 'maya-rosen/habit-heatmap' })
    expect(box).toHaveClass('rounded-panel', 'border', 'border-line')
    expect(container.querySelector('.size-10 svg')).not.toBeNull()
    expect(screen.getByText('maya-rosen/habit-heatmap')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('maya-rosen/habit-heatmap')).toHaveClass('font-mono', 'truncate')
    expect(screen.getByText('A 12-week habit heatmap')).toHaveClass('truncate', 'text-muted')
    fireEvent.click(screen.getByText('A 12-week habit heatmap'))
    expect(onViewCode).toHaveBeenCalledOnce()
  })

  it('has a primary Open app with a live URL and no View code', () => {
    const onOpenLive = vi.fn()
    attachment(REPO, () => {}, onOpenLive)
    const open = screen.getByRole('button', { name: 'Open app' })
    expect(open).toHaveClass('bg-brand')
    fireEvent.click(open)
    expect(onOpenLive).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'View code' })).not.toBeInTheDocument()
  })

  it('has a secondary View code without a live URL', () => {
    attachment({ ...REPO, liveUrl: undefined })
    expect(screen.queryByRole('button', { name: 'Open app' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View code' })).not.toHaveClass('bg-brand')
  })

  it('works without a description', () => {
    attachment({ ...REPO, snapshot: undefined })
    expect(screen.getByText('maya-rosen/habit-heatmap')).toBeInTheDocument()
  })
})
