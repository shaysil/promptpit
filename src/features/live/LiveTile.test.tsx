import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { firstNameOf, LiveTile, repoInitials } from './LiveTile'

describe('firstNameOf', () => {
  it('takes the first word', () => {
    expect(firstNameOf('Maya Rosen')).toBe('Maya')
    expect(firstNameOf('  יעל כהן ')).toBe('יעל')
    expect(firstNameOf('')).toBe('')
  })
})

describe('repoInitials', () => {
  it('uses the first letters of the first two words, or the first two letters of one word', () => {
    expect(repoInitials('habit-heatmap')).toBe('HH')
    expect(repoInitials('dom-examples')).toBe('DE')
    expect(repoInitials('next.js')).toBe('NJ')
    expect(repoInitials('shiur')).toBe('SH')
    expect(repoInitials('a')).toBe('A')
    expect(repoInitials('')).toBe('')
  })
})

describe('LiveTile (a story circle, SPEC §7.4)', () => {
  it('is a 64 px circle on the given tint with a 2 px violet ring, the initials inside and the repo name LTR under it', () => {
    const { container } = render(<LiveTile repo="habit-heatmap" authorName="Maya Rosen" tint="butter" onOpen={() => {}} />)
    const tile = screen.getByRole('button', { name: /habit-heatmap/ })
    expect(tile).toHaveClass('w-[72px]', 'flex-col', 'items-center')
    const circle = container.querySelector('[data-slot="live-circle"]')!
    expect(circle).toHaveClass('size-16', 'rounded-pill', 'bg-tint-butter', 'text-on-tint', 'ring-2', 'ring-brand-mark', 'ring-offset-2')
    expect(circle).toHaveAttribute('aria-hidden', 'true')
    expect(circle).toHaveTextContent('HH')
    const name = screen.getByText('habit-heatmap')
    expect(name).toHaveAttribute('dir', 'ltr')
    expect(name).toHaveClass('text-meta', 'truncate')
    // It is under the circle, not inside it.
    expect(circle).not.toContainElement(name)
    expect(circle.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('is no longer the 136 x 68 tile: no tile radius, no mini avatar, no play glyph', () => {
    const { container } = render(<LiveTile repo="habit-heatmap" authorName="Maya Rosen" tint="butter" onOpen={() => {}} />)
    const tile = screen.getByRole('button')
    expect(tile.className).not.toMatch(/h-\[68px\]|w-\[136px\]|rounded-tile/)
    expect(container.querySelector('[data-slot="avatar"]')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()
  })

  it('keeps the author in the accessible name without drawing the full name', () => {
    render(<LiveTile repo="habit-heatmap" authorName="Maya Rosen" onOpen={() => {}} />)
    expect(screen.getByRole('button', { name: 'habit-heatmap, Maya' })).toBeInTheDocument()
    expect(screen.queryByText('Maya Rosen')).not.toBeInTheDocument()
  })

  it('derives the tint from the repo name when none is given', () => {
    const { container } = render(<LiveTile repo="shiur-bot" authorName="Tal" onOpen={() => {}} />)
    expect(container.querySelector('[data-slot="live-circle"]')!.className).toMatch(/bg-tint-(butter|sky|mint|blush)/)
  })

  it('renders a link with href, and a button that calls onOpen without one', () => {
    const onOpen = vi.fn()
    const { rerender } = render(<LiveTile repo="focus-timer" authorName="Dana Levi" href="/live/focus-timer" />)
    expect(screen.getByRole('link', { name: /focus-timer/ })).toHaveAttribute('href', '/live/focus-timer')
    rerender(<LiveTile repo="focus-timer" authorName="Dana Levi" onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: /focus-timer/ }))
    expect(onOpen).toHaveBeenCalledOnce()
  })
})
