// The feed filter pill (SPEC §7.4): one 32 px pill with a 1 px --line-strong border and a chevron, in a 44 px hit area.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FilterPill } from './FilterPill'

describe('FilterPill', () => {
  it('is a pill button showing the current filter, with a decorative chevron', () => {
    render(<FilterPill aria-haspopup="menu">All posts</FilterPill>)
    const pill = screen.getByRole('button', { name: 'All posts' })
    expect(pill).toHaveAttribute('type', 'button')
    expect(pill).toHaveClass('rounded-pill', 'border', 'border-line-strong', 'bg-bg', 'h-8')
    expect(pill.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
  it('keeps a 44 px target through the shared hit-area utility and is positioned', () => {
    render(<FilterPill>Prompts</FilterPill>)
    expect(screen.getByRole('button')).toHaveClass('hit-area', 'relative')
  })
})
