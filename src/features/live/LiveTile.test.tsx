import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { firstNameOf, LiveTile } from './LiveTile'

describe('firstNameOf', () => {
  it('takes the first word', () => {
    expect(firstNameOf('Maya Rosen')).toBe('Maya')
    expect(firstNameOf('  יעל כהן ')).toBe('יעל')
    expect(firstNameOf('')).toBe('')
  })
})

describe('LiveTile', () => {
  it('is a 136 x 68 tile on the given tint with the repo name LTR, the first name and a play glyph', () => {
    const { container } = render(<LiveTile repo="habit-heatmap" authorName="Maya Rosen" tint="butter" onOpen={() => {}} />)
    const tile = screen.getByRole('button', { name: /habit-heatmap/ })
    expect(tile).toHaveClass('h-[68px]', 'w-[136px]', 'rounded-tile', 'bg-tint-butter', 'text-on-tint')
    expect(screen.getByText('habit-heatmap')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('Maya')).toBeInTheDocument()
    expect(screen.queryByText('Maya Rosen')).not.toBeInTheDocument()
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    const avatar = container.querySelector('[data-slot="avatar"]')
    expect(avatar).toHaveClass('size-5', 'bg-on-tint', 'text-brand-foreground')
  })

  it('keeps the mini avatar dark on the pastel tint in both themes (not the ink token, which turns near-white in dark)', () => {
    const { container } = render(<LiveTile repo="habit-heatmap" authorName="Maya Rosen" tint="butter" onOpen={() => {}} />)
    const avatar = container.querySelector('[data-slot="avatar"]')!
    expect(avatar.className).not.toMatch(/\bbg-ink\b|\btext-bg\b/)
    expect(avatar).toHaveClass('bg-on-tint')
  })

  it('derives the tint from the repo name when none is given', () => {
    render(<LiveTile repo="shiur-bot" authorName="Tal" onOpen={() => {}} />)
    expect(screen.getByRole('button', { name: /shiur-bot/ }).className).toMatch(/bg-tint-(butter|sky|mint|blush)/)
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
