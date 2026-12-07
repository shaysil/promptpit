import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { OutputBubble } from './OutputBubble'

describe('OutputBubble', () => {
  it('shows the model name with an ink dot above a surface bubble tailed at block-end / inline-start', () => {
    const { container } = render(<OutputBubble model="Claude Opus 5.5">Created 9 files.</OutputBubble>)
    expect(screen.getByText('Claude Opus 5.5')).toBeInTheDocument()
    expect(container.querySelector('.bg-ink.rounded-pill')).toHaveAttribute('aria-hidden', 'true')
    const bubble = screen.getByText('Created 9 files.')
    expect(bubble).toHaveClass('bg-surface', 'rounded-bubble', 'rounded-es-[6px]', 'me-7')
    expect(bubble).toHaveAttribute('dir', 'auto')
  })

  it('leaves the name row out when there is no model', () => {
    const { container } = render(<OutputBubble>Done.</OutputBubble>)
    expect(container.querySelector('.bg-ink')).toBeNull()
    expect(screen.getByText('Done.')).toBeInTheDocument()
  })
})
