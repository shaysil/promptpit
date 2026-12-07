import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { RepoRef } from '@shared/domain/types.ts'
import { tintFor } from '@shared/rules/avatar.ts'
import { initI18n } from '@/i18n'
import { firstNameOf, LargeTile } from './LargeTile'

const REPO: RepoRef = {
  owner: 'maya-rosen',
  name: 'habit-heatmap',
  url: 'https://github.com/maya-rosen/habit-heatmap',
  liveUrl: 'https://maya-rosen.github.io/habit-heatmap/',
  snapshot: { description: 'A 12-week habit heatmap', stars: 14, pushedAt: '2026-12-07T10:00:00Z', defaultBranch: 'main', fetchedAt: '2026-12-08T10:00:00Z' },
}

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  await initI18n('en')
})

describe('firstNameOf', () => {
  it('takes the first word', () => {
    expect(firstNameOf('Maya Rosen')).toBe('Maya')
    expect(firstNameOf('  יעל כהן ')).toBe('יעל')
    expect(firstNameOf('')).toBe('')
  })
})

describe('LargeTile', () => {
  it('is a flat 16 px tile on the repo tint with the full name, short name, two-line description and author', () => {
    const { container } = render(<LargeTile repo={REPO} authorName="Maya Rosen" onOpenLive={() => {}} onViewCode={() => {}} />)
    const tile = screen.getByRole('article')
    expect(tile).toHaveClass(`bg-tint-${tintFor('habit-heatmap')}`, 'text-on-tint', 'rounded-card', 'relative')
    expect(tile.className).not.toMatch(/shadow/)
    const full = screen.getByText('maya-rosen/habit-heatmap')
    expect(full.closest('[dir="ltr"]')).not.toBeNull()
    expect(full.closest('[dir="ltr"]')!.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('heading', { name: 'habit-heatmap' })).toHaveClass('text-title', 'truncate')
    expect(screen.getByText('A 12-week habit heatmap')).toHaveClass('line-clamp-2')
    expect(screen.getByText(/^by/).textContent?.replace(/[⁨⁩]/g, '')).toBe('by Maya')
    // Projects never look like people: no circle, no initials.
    expect(container.querySelector('.rounded-pill:not(button)')).toBeNull()
    expect(container.querySelector('[data-slot="avatar"]')).toBeNull()
    expect(screen.queryByText('HH')).not.toBeInTheDocument()
  })

  it('has exactly one action: a solid Open live app when there is a live URL', () => {
    const onOpenLive = vi.fn()
    render(<LargeTile repo={REPO} authorName="Maya Rosen" onOpenLive={onOpenLive} onViewCode={() => {}} />)
    const button = screen.getByRole('button')
    expect(button).toHaveAccessibleName('Open live app')
    expect(button).toHaveClass('bg-brand', 'h-11')
    fireEvent.click(button)
    expect(onOpenLive).toHaveBeenCalledOnce()
  })

  it('has a secondary View code without a live URL', () => {
    const onViewCode = vi.fn()
    render(<LargeTile repo={{ ...REPO, liveUrl: undefined }} authorName="Maya Rosen" onOpenLive={() => {}} onViewCode={onViewCode} />)
    const button = screen.getByRole('button')
    expect(button).toHaveAccessibleName('View code')
    expect(button).not.toHaveClass('bg-brand')
    fireEvent.click(button)
    expect(onViewCode).toHaveBeenCalledOnce()
  })

  it('words the buttons and the author in Hebrew, and the description follows its own script', async () => {
    await initI18n('he')
    render(<LargeTile repo={REPO} authorName="יעל כהן" onOpenLive={() => {}} onViewCode={() => {}} />)
    expect(screen.getByRole('button', { name: 'לאפליקציה החיה' })).toBeInTheDocument()
    expect(screen.getByText(/^מאת/)).toBeInTheDocument()
    expect(screen.getByText('A 12-week habit heatmap')).toHaveAttribute('dir', 'ltr')
  })
})
