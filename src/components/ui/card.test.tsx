// The Card primitive (SPEC §7.3, §7.4): a white 16px card with a 1px --line border and the card shadow.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Card } from './card'

describe('Card', () => {
  it('is a --bg card with a 16px radius, a 1px --line border, the card shadow and 16px padding', () => {
    render(<Card data-testid="c">x</Card>)
    const card = screen.getByTestId('c')
    expect(card).toHaveAttribute('data-slot', 'card')
    expect(card).toHaveClass('bg-bg', 'rounded-card', 'border', 'border-line', 'shadow-card', 'p-4')
  })
  it('lets the caller change the padding and the element, and keeps the rest', () => {
    render(
      <Card as="section" aria-label="Friends" className="p-3.5">
        x
      </Card>,
    )
    const card = screen.getByRole('region', { name: 'Friends' })
    expect(card.tagName).toBe('SECTION')
    expect(card).toHaveClass('p-3.5', 'rounded-card', 'shadow-card')
    expect(card).not.toHaveClass('p-4')
  })
  it('has no gradient and no drop shadow other than the card shadow', () => {
    render(<Card data-testid="c">x</Card>)
    expect(screen.getByTestId('c').className).not.toMatch(/gradient|shadow-(md|lg|xl|dialog)/)
  })
})
