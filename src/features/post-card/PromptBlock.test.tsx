import { render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { initI18n } from '@/i18n'
import { PromptBlock } from './PromptBlock'

const PROMPT = 'You are a senior reviewer.\n1. bugs\n2. missing tests'

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  await initI18n('en')
})

describe('PromptBlock', () => {
  it('is a labelled brand-soft block with the model and no button: Copy prompt is in the action bar', () => {
    render(<PromptBlock prompt={PROMPT} model="Claude Opus 5.5" />)
    const block = screen.getByRole('group', { name: 'Prompt' })
    expect(block).toHaveClass('bg-brand-soft', 'border', 'border-brand-line', 'rounded-panel', 'px-3.5', 'py-3')
    expect(block.className).not.toMatch(/\bm[se]-\d/)
    expect(screen.getByText('Claude Opus 5.5')).toHaveClass('truncate', 'text-muted')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('keeps the prompt text dir="ltr" in DM Mono while the page is RTL, and the block follows the page', async () => {
    await initI18n('he')
    render(<PromptBlock prompt={PROMPT} />)
    const text = screen.getByText(/You are a senior reviewer/)
    expect(text).toHaveAttribute('dir', 'ltr')
    expect(text).toHaveClass('font-mono', 'text-code')
    expect(screen.getByRole('group', { name: 'פרומפט' })).not.toHaveAttribute('dir')
  })

  it('clamps the feed preview without blank lines', () => {
    render(<PromptBlock prompt={'first\n\nsecond\n   \nthird'} clamp="feed" />)
    const text = screen.getByText(/first/)
    expect(text).toHaveClass('line-clamp-4', 'sm:line-clamp-6')
    expect(text.textContent).toBe('first\nsecond\nthird')
    // The clamped element has no padding of its own, so no part of the next line can show.
    expect(text.className).not.toMatch(/(^| )p[xybt]?-/)
  })

  it('shows the whole prompt, blank lines included, when there is no clamp', () => {
    render(<PromptBlock prompt={'first\n\nsecond'} />)
    const text = screen.getByText(/first/)
    expect(text.className).not.toMatch(/line-clamp/)
    expect(text.textContent).toBe('first\n\nsecond')
  })
})
