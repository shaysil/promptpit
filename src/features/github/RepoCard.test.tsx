import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { RepoRef } from '@shared/domain/types.ts'
import { initI18n } from '@/i18n'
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

describe('RepoCard', () => {
  it('shows a GitHub logo cover, the LTR full name, description and whole meta items', () => {
    const { container } = card()
    const group = screen.getByRole('group', { name: 'maya-rosen/habit-heatmap' })
    expect(group).toHaveClass('bg-surface', 'rounded-panel')
    expect(container.querySelector('[data-slot="repo-cover"] svg')).not.toBeNull()
    expect(container.querySelector('[data-slot="repo-cover"]')).toHaveTextContent(/^$/)
    expect(screen.getByText('maya-rosen/habit-heatmap')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('A 12-week habit heatmap')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('TypeScript')).toHaveClass('whitespace-nowrap')
    expect(screen.getByText('1,400').parentElement).toHaveClass('whitespace-nowrap')
    expect(screen.getByText('1,400 stars')).toHaveClass('sr-only')
    expect(screen.getByText('Updated yesterday')).toHaveClass('whitespace-nowrap')
  })

  it('has View code (secondary) and Open live app (the one solid button)', () => {
    const onViewCode = vi.fn()
    const onOpenLive = vi.fn()
    card({ onViewCode, onOpenLive })
    const code = screen.getByRole('button', { name: 'View code' })
    const live = screen.getByRole('button', { name: 'Open live app' })
    expect(code).not.toHaveClass('bg-brand')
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
    ['rate-limited', 'Previews are temporarily unavailable.'],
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
