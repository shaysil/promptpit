import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@/i18n'
import { COPIED_MS, PromptBubble } from './PromptBubble'

const PROMPT = 'You are a senior reviewer.\n1. bugs\n2. missing tests'

let writeText: ReturnType<typeof vi.fn>

beforeAll(async () => {
  await initI18n('en')
})

beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
})

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.documentElement.dir = 'ltr'
  await initI18n('en')
})

/** jsdom has no layout: pretend the text is taller than its clamped box. */
function mockClipped(clipped: boolean) {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(clipped ? 200 : 100)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100)
}

describe('PromptBubble', () => {
  it('shows the prompt with a Prompt label, a Copy prompt pill and no link when nothing is clipped', () => {
    render(<PromptBubble prompt={PROMPT} />)
    const bubble = screen.getByRole('region', { name: 'Prompt' })
    expect(bubble).toHaveClass('bg-brand', 'rounded-bubble', 'rounded-ee-[6px]', 'ms-7')
    expect(bubble).toHaveTextContent('You are a senior reviewer.')
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show full prompt' })).not.toBeInTheDocument()
  })

  it('the Copy prompt pill is a white pill on the bubble, not brand on brand', () => {
    render(<PromptBubble prompt={PROMPT} />)
    const pill = screen.getByRole('button', { name: 'Copy prompt' }).querySelector('[data-slot="copy-pill"]')
    expect(pill).toHaveClass('bg-brand-foreground', 'rounded-pill')
    expect(pill).not.toHaveClass('bg-brand')
  })

  it('copies the exact prompt, reads Copied for 2000 ms in a polite live region, then reverts', async () => {
    vi.useFakeTimers()
    render(<PromptBubble prompt={PROMPT} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(writeText).toHaveBeenCalledExactlyOnceWith(PROMPT)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Copied')
    expect(status).toHaveAttribute('aria-live', 'polite')

    act(() => void vi.advanceTimersByTime(COPIED_MS - 1))
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(COPIED_MS).toBe(2000)
  })

  it('a second copy restarts the 2 s window', async () => {
    vi.useFakeTimers()
    render(<PromptBubble prompt={PROMPT} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    act(() => void vi.advanceTimersByTime(1500))
    fireEvent.click(screen.getByRole('button', { name: 'Copied' }))
    await act(async () => {})
    act(() => void vi.advanceTimersByTime(1500))
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(500))
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeInTheDocument()
  })

  it('does not claim Copied when the clipboard refuses', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    render(<PromptBubble prompt={PROMPT} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument()
  })

  it('keeps the prompt text dir="ltr" while the page is RTL, and the bubble follows the page', async () => {
    await initI18n('he')
    expect(document.documentElement.dir).toBe('rtl')
    render(<PromptBubble prompt={PROMPT} />)
    const text = screen.getByText(/You are a senior reviewer/)
    expect(text).toHaveAttribute('dir', 'ltr')
    expect(text).toHaveClass('font-mono')
    expect(screen.getByRole('region', { name: 'פרומפט' })).not.toHaveAttribute('dir')
    expect(screen.getByRole('button', { name: 'העתקת הפרומפט' })).toBeInTheDocument()
  })

  it('clamps to 5 lines in a narrow container and 8 in a wide one by default', () => {
    render(<PromptBubble prompt={PROMPT} />)
    const text = screen.getByText(/You are a senior reviewer/)
    expect(text).toHaveClass('line-clamp-(--prompt-clamp)', '[--prompt-clamp:5]', '@xl:[--prompt-clamp:8]')
  })

  it('uses clampLines when given', () => {
    render(<PromptBubble prompt={PROMPT} clampLines={3} />)
    const text = screen.getByText(/You are a senior reviewer/)
    expect(text.style.getPropertyValue('--prompt-clamp')).toBe('3')
    expect(text).not.toHaveClass('[--prompt-clamp:5]')
  })

  it('offers Show full prompt only when the text is clipped, and the link removes the clamp', () => {
    mockClipped(true)
    render(<PromptBubble prompt={PROMPT} clampLines={2} />)
    const show = screen.getByRole('button', { name: 'Show full prompt' })
    expect(show).toHaveClass('underline')
    fireEvent.click(show)
    expect(screen.queryByRole('button', { name: 'Show full prompt' })).not.toBeInTheDocument()
    const text = screen.getByText(/You are a senior reviewer/)
    expect(text).toHaveClass('line-clamp-none')
    expect(text).not.toHaveClass('line-clamp-(--prompt-clamp)')
  })
})
