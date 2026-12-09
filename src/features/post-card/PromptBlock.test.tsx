import { act, fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@/i18n'
import { PromptBlock } from './PromptBlock'
import { COPIED_MS } from './useCopyPrompt'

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

describe('PromptBlock', () => {
  it('has no Copy button by default: Copy prompt is in the post card action bar', () => {
    render(<PromptBlock prompt={PROMPT} model="Claude Opus 5.5" />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Prompt' })).toHaveClass('py-3', 'px-3.5')
  })

  it('with `copyable` (the Shelves PromptCard) it is a labelled brand-soft block with a 44 px Copy text button', () => {
    render(<PromptBlock prompt={PROMPT} model="Claude Opus 5.5" copyable />)
    const block = screen.getByRole('group', { name: 'Prompt' })
    expect(block).toHaveClass('bg-brand-soft', 'border', 'border-brand-line', 'rounded-panel', 'px-3.5')
    expect(block.className).not.toMatch(/\bm[se]-\d/)
    expect(screen.getByText('Claude Opus 5.5')).toHaveClass('truncate', 'text-muted')
    const copy = screen.getByRole('button', { name: 'Copy prompt' })
    expect(copy).toHaveTextContent(/^Copy$/)
    // 44 px, above a card's stretched link, and no second violet fill.
    expect(copy).toHaveClass('h-11', 'min-w-11', 'relative', 'z-10', 'text-brand-text')
    expect(copy).not.toHaveClass('bg-brand')
    expect(screen.queryByRole('button', { name: 'Show full prompt' })).not.toBeInTheDocument()
  })

  it('copies the exact prompt, reads Copied for 2000 ms in a polite live region, then reverts', async () => {
    vi.useFakeTimers()
    render(<PromptBlock prompt={PROMPT} copyable />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(writeText).toHaveBeenCalledExactlyOnceWith(PROMPT)
    // The name stays; the visible text changes and the status region announces it.
    const button = screen.getByRole('button', { name: 'Copy prompt' })
    expect(button).toHaveTextContent(/^Copied$/)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Copied')
    expect(status).toHaveAttribute('aria-live', 'polite')

    act(() => void vi.advanceTimersByTime(COPIED_MS - 1))
    expect(button).toHaveTextContent(/^Copied$/)
    act(() => void vi.advanceTimersByTime(1))
    expect(button).toHaveTextContent(/^Copy$/)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(COPIED_MS).toBe(2000)
  })

  it('a second copy restarts the 2 s window', async () => {
    vi.useFakeTimers()
    render(<PromptBlock prompt={PROMPT} copyable />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    act(() => void vi.advanceTimersByTime(1500))
    const button = screen.getByRole('button', { name: 'Copy prompt' })
    fireEvent.click(button)
    await act(async () => {})
    act(() => void vi.advanceTimersByTime(1500))
    expect(button).toHaveTextContent(/^Copied$/)
    act(() => void vi.advanceTimersByTime(500))
    expect(button).toHaveTextContent(/^Copy$/)
  })

  it('does not claim Copied when the clipboard refuses, and says so in an error toast', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    writeText.mockRejectedValue(new Error('denied'))
    render(<PromptBlock prompt={PROMPT} copyable />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toHaveTextContent(/^Copy$/)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(error).toHaveBeenCalledExactlyOnceWith("Couldn't copy the prompt. Try again.")
  })

  it('also reports a missing clipboard (an insecure context) as a failure', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    render(<PromptBlock prompt={PROMPT} copyable />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(error).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeInTheDocument()
  })

  it('words the failure in Hebrew when the page is Hebrew', async () => {
    await initI18n('he')
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    writeText.mockRejectedValue(new Error('denied'))
    render(<PromptBlock prompt={PROMPT} copyable />)
    fireEvent.click(screen.getByRole('button', { name: 'העתקה של הפרומפט' }))
    await act(async () => {})
    expect(error).toHaveBeenCalledExactlyOnceWith('לא ניתן היה להעתיק את הפרומפט. אפשר לנסות שוב.')
  })

  it('sets no state, timer or toast when the write finishes after unmount', async () => {
    vi.useFakeTimers()
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    const consoleError = vi.spyOn(console, 'error')
    let resolve!: () => void
    writeText.mockReturnValue(new Promise<void>((r) => (resolve = r)))
    const { unmount } = render(<PromptBlock prompt={PROMPT} copyable />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    unmount()
    await act(async () => resolve())
    expect(vi.getTimerCount()).toBe(0)
    expect(error).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('a failed write after unmount stays silent too', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    let reject!: (e: Error) => void
    writeText.mockReturnValue(new Promise<void>((_, r) => (reject = r)))
    const { unmount } = render(<PromptBlock prompt={PROMPT} copyable />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    unmount()
    await act(async () => reject(new Error('denied')))
    expect(error).not.toHaveBeenCalled()
  })

  it('keeps the prompt text dir="ltr" in DM Mono while the page is RTL, and the block follows the page', async () => {
    await initI18n('he')
    render(<PromptBlock prompt={PROMPT} copyable />)
    const text = screen.getByText(/You are a senior reviewer/)
    expect(text).toHaveAttribute('dir', 'ltr')
    expect(text).toHaveClass('font-mono', 'text-code')
    expect(screen.getByRole('group', { name: 'פרומפט' })).not.toHaveAttribute('dir')
    expect(screen.getByRole('button', { name: 'העתקה של הפרומפט' })).toHaveTextContent('העתקה')
  })

  it.each([3, 5] as const)('clamps to %i lines without blank lines, and still copies the whole text', async (clamp) => {
    const prompt = 'first\n\nsecond\n   \nthird'
    render(<PromptBlock prompt={prompt} clamp={clamp} copyable />)
    const text = screen.getByText(/first/)
    expect(text).toHaveClass(`line-clamp-${clamp}`)
    expect(text.textContent).toBe('first\nsecond\nthird')
    // The clamped element has no padding of its own, so no part of the next line can show.
    expect(text.className).not.toMatch(/(^| )p[xybt]?-/)
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }))
    await act(async () => {})
    expect(writeText).toHaveBeenCalledExactlyOnceWith(prompt)
  })

  it('shows the whole prompt, blank lines included, when there is no clamp', () => {
    render(<PromptBlock prompt={'first\n\nsecond'} copyable />)
    const text = screen.getByText(/first/)
    expect(text.className).not.toMatch(/line-clamp/)
    expect(text.textContent).toBe('first\n\nsecond')
  })
})
