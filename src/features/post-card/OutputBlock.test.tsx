import { render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { initI18n } from '@/i18n'
import { OutputBlock } from './OutputBlock'

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  await initI18n('en')
})

describe('OutputBlock', () => {
  it('is a labelled surface block without a border, indent or model line', () => {
    render(<OutputBlock output="Created 9 files." />)
    const block = screen.getByRole('group', { name: 'Output' })
    expect(block).toHaveClass('bg-surface', 'rounded-panel', 'px-3.5')
    // No border on the card and the post page, in either theme.
    expect(block.className).not.toMatch(/(^|[\s:])border/)
    expect(block).not.toHaveClass('border')
    expect(screen.getByText('Output')).toHaveClass('text-small', 'font-semibold', 'text-muted')
    expect(screen.getByText('Created 9 files.')).toHaveClass('overflow-x-auto', 'whitespace-pre-wrap')
  })

  it('takes its direction from the output text, falling back to the UI direction', async () => {
    const { rerender } = render(<OutputBlock output='"No date" במקום לנחש, זה השינוי הכי חכם פה' />)
    expect(screen.getByText(/No date/)).toHaveAttribute('dir', 'rtl')
    await initI18n('he')
    rerender(<OutputBlock output="Created 9 files." />)
    expect(screen.getByText('Created 9 files.')).toHaveAttribute('dir', 'ltr')
    rerender(<OutputBlock output="9 / 9" />)
    expect(screen.getByText('9 / 9')).toHaveAttribute('dir', 'rtl')
  })

  it('shows rendered children in place of the raw text', () => {
    render(
      <OutputBlock output="**bold**">
        <strong>bold</strong>
      </OutputBlock>,
    )
    expect(screen.getByText('bold').tagName).toBe('STRONG')
    expect(screen.queryByText('**bold**')).not.toBeInTheDocument()
  })
})
