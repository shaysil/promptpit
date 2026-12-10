import { act, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { LoadingScreen } from './LoadingScreen'

// MASCOT.md §5: the app-start loading screen. For 400 ms only the empty page; then the mark, Pit walking and "Loading".
// Fake timers drive the delay; the status keeps its name the whole time.

beforeAll(async () => {
  await initI18n('en')
})
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(async () => {
  vi.useRealTimers()
  await initI18n('en')
})

function mount() {
  const router = createMemoryRouter([{ path: '/', element: <LoadingScreen /> }])
  return render(<RouterProvider router={router} />)
}
const pit = (root: ParentNode = document) => root.querySelector('svg[data-expression="walk"]')
/** MASCOT.md §5: nothing but the empty page for the first 400 ms. */
const LOADING_DELAY_MS = 400
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('LoadingScreen', () => {
  it('shows nothing but the empty page for the first 400 ms', async () => {
    const { container } = mount()
    const status = screen.getByRole('status', { name: 'Loading' })
    expect(status).toBeEmptyDOMElement()
    expect(status).toHaveClass('bg-brand-soft', 'min-h-dvh')
    await advance(LOADING_DELAY_MS - 1)
    expect(status).toBeEmptyDOMElement()
    expect(pit(container)).toBeNull()
    expect(screen.queryByText('Loading')).toBeNull()
    expect(screen.queryByText('PromptPit')).toBeNull()
  })

  it('after 400 ms shows the mark and wordmark, Pit walking and "Loading"', async () => {
    const { container } = mount()
    await advance(LOADING_DELAY_MS)
    const status = screen.getByRole('status', { name: 'Loading' })
    expect(status).toContainElement(pit(container) as SVGElement)
    expect(pit(container)).toHaveAttribute('aria-hidden', 'true')
    // The wordmark row: the Ring P mark first, then the name, plain text and not a link.
    const wordmark = screen.getByText('PromptPit')
    expect(wordmark.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(wordmark.closest('a')).toBeNull()
    // The visible text, 16 / 500 in --muted, after Pit, with a 20 px gap.
    const text = screen.getByText('Loading')
    expect(text).toHaveClass('text-body', 'font-medium', 'text-muted')
    const column = text.parentElement!
    expect(column).toHaveClass('flex-col', 'items-center', 'gap-5')
    expect(column.firstElementChild).toBe(pit(container))
    expect(column.lastElementChild).toBe(text)
  })

  it('draws Pit 200 px wide below 640 px and 260 px from 640 px', async () => {
    const { container } = mount()
    await advance(LOADING_DELAY_MS)
    expect(pit(container)).toHaveClass('w-[200px]', 'sm:w-[260px]', 'h-auto')
  })

  it('lays the row out at the inline start with the 28 by 40 and 12 by 16 padding', async () => {
    mount()
    await advance(LOADING_DELAY_MS)
    const wordmark = screen.getByText('PromptPit')
    const row = wordmark.parentElement!
    expect(row).toHaveClass('px-4', 'pt-3', 'sm:px-10', 'sm:pt-7')
    // The inline row is left-to-right itself (Latin, never mirrored); nothing above it sets a direction or a side, so in
    // Hebrew the page's direction puts it at the right.
    expect(wordmark).toHaveAttribute('dir', 'ltr')
    for (let el: Element | null = row; el && el !== document.body; el = el.parentElement) {
      expect(el.getAttribute('dir'), el.className).toBeNull()
      expect(el.className).not.toMatch(/\b(?:ml|mr|pl|pr|left|right|text-left|text-right|justify-end|self-end)\b|\bflex-row-reverse\b/)
    }
    // Logical CSS only.
    expect(document.body.innerHTML).not.toMatch(/class="[^"]*\b(?:ml|mr|pl|pr|left|right|text-left)-/)
  })

  it('is gone at once when it unmounts, and a screen that unmounts before 400 ms never shows Pit', async () => {
    const first = mount()
    await advance(LOADING_DELAY_MS)
    expect(pit(first.container)).not.toBeNull()
    first.unmount()
    expect(pit()).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()

    const second = mount()
    await advance(LOADING_DELAY_MS - 100)
    second.unmount()
    await advance(1000)
    expect(pit()).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  // The router's start-up fallback hands over to RequireSession's screen in one commit (a remount): the wait is the
  // same one, so the count goes on and Pit never vanishes and comes back.
  it('a screen that takes over from one on screen keeps its count: Pit does not vanish and come back', async () => {
    const { rerender, container } = render(<LoadingScreen key="fallback" />)
    await advance(LOADING_DELAY_MS)
    expect(pit(container)).not.toBeNull()
    rerender(<LoadingScreen key="guard" />)
    expect(pit(container)).not.toBeNull()
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })

  it('a screen that takes over mid-count shows Pit 400 ms after the first one appeared', async () => {
    const { rerender, container } = render(<LoadingScreen key="fallback" />)
    await advance(300)
    rerender(<LoadingScreen key="guard" />)
    expect(pit(container)).toBeNull()
    await advance(99)
    expect(pit(container)).toBeNull()
    await advance(1)
    expect(pit(container)).not.toBeNull()
  })

  it('a new wait after the screen went away starts from zero', async () => {
    const { rerender, container } = render(<LoadingScreen key="first" />)
    await advance(LOADING_DELAY_MS)
    rerender(<></>)
    await advance(1000)
    rerender(<LoadingScreen key="later" />)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeEmptyDOMElement()
    await advance(LOADING_DELAY_MS - 1)
    expect(pit(container)).toBeNull()
    await advance(1)
    expect(pit(container)).not.toBeNull()
  })

  it('has nothing focusable inside the status, before or after 400 ms', async () => {
    mount()
    const status = screen.getByRole('status', { name: 'Loading' })
    const focusable = 'a, button, input, select, textarea, summary, [tabindex], [contenteditable]'
    expect(status.querySelector(focusable)).toBeNull()
    await advance(LOADING_DELAY_MS)
    expect(status.querySelector(focusable)).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('has no exit animation or enter animation of its own: the delay is a render delay', async () => {
    const { container } = mount()
    await advance(LOADING_DELAY_MS)
    const classes = [...container.querySelectorAll('[class]')].map((el) => el.getAttribute('class')).join(' ')
    expect(classes).not.toMatch(/animate-|transition|duration-|fade|delay-/)
  })

  it('keeps the name "Loading" before and after 400 ms in English', async () => {
    mount()
    expect(screen.getByRole('status', { name: en.auth.loading })).toBeInTheDocument()
    await advance(LOADING_DELAY_MS)
    expect(screen.getByRole('status', { name: en.auth.loading })).toBeInTheDocument()
  })

  it('keeps the name "בטעינה" before and after 400 ms in Hebrew, with the same Pit, not mirrored', async () => {
    await initI18n('he')
    document.documentElement.dir = 'rtl'
    try {
      const { container } = mount()
      expect(screen.getByRole('status', { name: he.auth.loading })).toBeInTheDocument()
      expect(pit(container)).toBeNull()
      await advance(LOADING_DELAY_MS)
      expect(screen.getByRole('status', { name: he.auth.loading })).toBeInTheDocument()
      expect(screen.getByText(he.auth.loading)).toBeInTheDocument()
      const svg = pit(container)!
      expect(svg).toHaveAttribute('direction', 'ltr')
      expect(svg.getAttribute('class')).not.toMatch(/rtl:|scale-x/)
      expect(svg).not.toHaveAttribute('transform')
    } finally {
      document.documentElement.dir = 'ltr'
    }
  })
})
