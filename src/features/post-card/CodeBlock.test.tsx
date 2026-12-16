// The Code post card (MK-spec §1): the code block and its clamp, Copy code, the source line and the images.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import css from '@/index.css?raw'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Post } from '@shared/domain/types.ts'
import { DataProvider } from '@/data'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { CodeBlock } from './CodeBlock'
import { CodeSource } from './CodeSource'
import { sourcePath } from './source-path'
import { PostBody } from './PostBody'
import { PostCardView } from './PostCardView'
import { COPIED_MS } from './useCopyText'

const AUTHOR = { displayName: 'Maya Rosen', handle: 'maya-rosen' }
const NOW = new Date('2026-12-08T12:00:00Z')
const BASE = { id: 'p1', authorId: 'u1', createdAt: '2026-12-08T07:00:00Z', likeCount: 0, commentCount: 0 }
const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')
const codePost = (extra: Partial<Extract<Post, { type: 'code' }>> = {}): Extract<Post, { type: 'code' }> => ({
  ...BASE,
  type: 'code',
  code: 'const a = 1',
  ...extra,
})

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <DataProvider>
        <ThemeProvider>
          <MemoryRouter>{children}</MemoryRouter>
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>
  )
}

/** The shell's width query: 640 px and up is the wide layout. */
function setWide(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query === '(min-width: 640px)',
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }))
}

/**
 * A stand-in for IntersectionObserver. `auto`: every observed block is at once on screen. Otherwise `appear()` brings
 * the observed blocks to the screen. `margins` collects the rootMargin of each observer.
 */
function stubObserver(auto: boolean) {
  const pending: Array<() => void> = []
  const margins: string[] = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      callback: IntersectionObserverCallback
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.callback = callback
        margins.push(options?.rootMargin ?? '')
      }
      observe() {
        const fire = () => this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
        if (auto) queueMicrotask(fire)
        else pending.push(fire)
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    },
  )
  return { margins, appear: () => act(() => pending.splice(0).forEach((fire) => fire())) }
}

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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  await initI18n('en')
})

describe('CodeBlock', () => {
  it('is a labelled group, left to right, DM Mono, one line per line and never wrapped', () => {
    render(<CodeBlock code={lines(3)} language="TypeScript" />, { wrapper })
    const block = screen.getByRole('group', { name: 'Code, TypeScript' })
    expect(block).toHaveAttribute('dir', 'ltr')
    expect(block).toHaveClass('code-block', 'font-mono', 'text-code', 'rounded-panel')
    const pre = block.querySelector('pre')!
    expect(pre).toHaveAttribute('tabindex', '0')
    expect(pre.textContent).toBe('line 1\nline 2\nline 3')
    // The block never wraps and never mirrors: no wrapping or direction utility on it, no logical-flip class.
    expect(block.className).not.toMatch(/whitespace-(pre-wrap|normal)|break-words|rtl:/)
  })

  it('is named "Code" with no language and shows no language row', () => {
    render(<CodeBlock code="x" />, { wrapper })
    const block = screen.getByRole('group', { name: 'Code' })
    expect(within(block).queryByText('Code')).toBeNull()
  })

  it('shows the code as it is, shown without its final newline, with CRLF as one break', () => {
    render(<CodeBlock code={'a\r\n\tb \r\n\r\n'} />, { wrapper })
    expect(screen.getByRole('group').querySelector('pre')!.textContent).toBe('a\n\tb \n')
  })

  it('colours a known language with Shiki, one span per line, and keeps tabs and Hebrew', async () => {
    stubObserver(true)
    const code = 'function a() {\n\treturn 1 // שלום\n}\n'
    render(<CodeBlock code={code} language="TypeScript" />, { wrapper })
    const block = screen.getByRole('group', { name: 'Code, TypeScript' })
    await waitFor(() => expect(block).toHaveAttribute('data-highlighted'))
    expect(block.querySelectorAll('span.line')).toHaveLength(3)
    expect(block.querySelector('pre')!.className).toMatch(/shiki github-light/)
    expect(block.querySelector('pre')!.textContent).toContain('\treturn 1 // שלום')
  })

  it('loads the colours only when the block is within 200 px of the screen', async () => {
    const observer = stubObserver(false)
    render(<CodeBlock code="const a = 1" language="TypeScript" />, { wrapper })
    expect(observer.margins).toEqual(['200px'])
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(screen.getByRole('group')).not.toHaveAttribute('data-highlighted')
    observer.appear()
    await waitFor(() => expect(screen.getByRole('group')).toHaveAttribute('data-highlighted'))
  })

  it('colours only the lines a clamped card shows, and the rest after "Show all code"', async () => {
    setWide(false)
    stubObserver(true)
    render(<CodeBlock code={Array.from({ length: 30 }, (_, i) => `const a${i} = ${i}`).join('\n')} language="TypeScript" clamp="feed" />, {
      wrapper,
    })
    const block = screen.getByRole('group')
    await waitFor(() => expect(block).toHaveAttribute('data-highlighted'))
    expect(block.querySelectorAll('span.line')).toHaveLength(8)
    fireEvent.click(screen.getByRole('button', { name: 'Show all code' }))
    await waitFor(() => expect(block.querySelectorAll('span.line')).toHaveLength(30))
  })

  it('keeps an unknown or missing language plain: no Shiki', async () => {
    stubObserver(true)
    const { rerender } = render(<CodeBlock code="x = 1" language="Brainfuck" />, { wrapper })
    rerender(<CodeBlock code="x = 1" />)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    const block = screen.getByRole('group')
    expect(block).not.toHaveAttribute('data-highlighted')
    expect(block.querySelector('.shiki')).toBeNull()
  })

  describe('clamp', () => {
    it('on a phone the feed shows 8 lines and then "Show all code"', () => {
      setWide(false)
      render(<CodeBlock code={lines(9)} clamp="feed" />, { wrapper })
      const block = screen.getByRole('group')
      expect(block).toHaveAttribute('data-cut')
      expect(block.style.getPropertyValue('--code-lines')).toBe('8')
      expect(screen.getByRole('button', { name: 'Show all code' })).toBeInTheDocument()
    })

    it('on a wide screen the feed shows 12 lines', () => {
      setWide(true)
      const { rerender } = render(<CodeBlock code={lines(12)} clamp="feed" />, { wrapper })
      expect(screen.getByRole('group')).not.toHaveAttribute('data-cut')
      expect(screen.queryByRole('button', { name: 'Show all code' })).toBeNull()
      rerender(<CodeBlock code={lines(13)} clamp="feed" />)
      expect(screen.getByRole('group')).toHaveAttribute('data-cut')
      expect(screen.getByRole('group').style.getPropertyValue('--code-lines')).toBe('12')
      expect(screen.getByRole('button', { name: 'Show all code' })).toBeInTheDocument()
    })

    it('has no button for code that fits, a final newline included', () => {
      setWide(false)
      render(<CodeBlock code={lines(8) + '\n'} clamp="feed" />, { wrapper })
      expect(screen.queryByRole('button')).toBeNull()
    })

    it('shows everything on the post page, however long', () => {
      setWide(false)
      render(<CodeBlock code={lines(200)} clamp="none" />, { wrapper })
      expect(screen.getByRole('group')).not.toHaveAttribute('data-cut')
      expect(screen.queryByRole('button')).toBeNull()
      expect(screen.getByRole('group').querySelector('pre')!.textContent).toContain('line 200')
    })

    it('"Show all code" expands in place, goes away and moves the focus to the code', () => {
      setWide(false)
      render(<CodeBlock code={lines(30)} clamp="feed" />, { wrapper })
      fireEvent.click(screen.getByRole('button', { name: 'Show all code' }))
      expect(screen.getByRole('group')).not.toHaveAttribute('data-cut')
      expect(screen.queryByRole('button')).toBeNull()
      expect(screen.getByRole('group').querySelector('pre')).toHaveFocus()
    })
  })

  it('stays left to right in Hebrew, and names itself in Hebrew', async () => {
    await initI18n('he')
    render(<CodeBlock code={'// הערה\nconst a = 1'} />, { wrapper })
    const block = screen.getByRole('group', { name: 'קוד' })
    expect(block).toHaveAttribute('dir', 'ltr')
    expect(block.querySelector('pre')!.textContent).toBe('// הערה\nconst a = 1')
  })

  it('sets a language written in Hebrew in its own direction inside the left-to-right block', async () => {
    await initI18n('he')
    render(<CodeBlock code="x" language="עברית" />, { wrapper })
    expect(screen.getByText('עברית')).toHaveAttribute('dir', 'rtl')
    expect(screen.getByRole('group', { name: 'קוד, עברית' })).toHaveAttribute('dir', 'ltr')
  })
})

describe('the block styles (index.css)', () => {
  const rule = (selector: string) => new RegExp(`${selector.replace(/[[\]().]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''

  it('never wraps and scrolls sideways inside the block', () => {
    expect(rule('.code-block pre')).toMatch(/white-space:\s*pre;/)
    expect(rule('.code-block pre')).toMatch(/overflow-x:\s*auto;/)
    expect(rule('.code-block code')).toMatch(/min-width:\s*max-content;/)
  })

  it('clamps the code to the --code-lines lines, with an em fallback first and no cut-off scrollbar', () => {
    const clamp = rule('.code-block[data-cut] code')
    expect(clamp).toMatch(/overflow-y:\s*hidden;/)
    const heights = [...clamp.matchAll(/max-height:\s*([^;]+);/g)].map((m) => m[1])
    expect(heights).toEqual(['calc(var(--code-lines) * 1.6em)', 'calc(var(--code-lines) * 1lh)'])
    // The `<pre>` itself has no height limit, so its scrollbar is not inside a cut box.
    expect(rule('.code-block pre')).not.toMatch(/max-height/)
  })

  it('keeps the focus ring inside the scroller', () => {
    expect(rule('.code-block pre:focus-visible')).toMatch(/outline-offset:\s*-2px;/)
  })
})

describe('CodeSource', () => {
  it('reads the path of a repo file and of a gist', () => {
    expect(sourcePath('https://github.com/maya/app/blob/main/src/a.ts')).toBe('maya/app/blob/main/src/a.ts')
    expect(sourcePath('https://github.com/maya/app/')).toBe('maya/app')
    expect(sourcePath('https://gist.github.com/maya/abc123')).toBe('gist.github.com/maya/abc123')
    expect(sourcePath('https://www.github.com/maya/app')).toBe('maya/app')
    expect(sourcePath('https://github.com/maya/my%20app/%D7%A9')).toBe('maya/my app/ש')
    expect(sourcePath('https://github.com/maya/100%25/%E0%A4%A')).toBe('maya/100%25/%E0%A4%A')
    expect(sourcePath('https://evil.example/maya/app')).toBeNull()
    expect(sourcePath('https://github.com.evil.example/maya/app')).toBeNull()
    expect(sourcePath('https://notgithub.com/maya/app')).toBeNull()
    expect(sourcePath('http://github.com/maya/app')).toBeNull()
    expect(sourcePath('javascript:alert(1)')).toBeNull()
    expect(sourcePath('nonsense')).toBeNull()
  })

  it('is one line: the logo, the path left to right, and a secondary Open on GitHub', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<CodeSource url="https://github.com/maya/app/blob/main/a.ts" />, { wrapper })
    const line = screen.getByRole('group', { name: 'Code source' })
    expect(within(line).getByText('maya/app/blob/main/a.ts')).toHaveAttribute('dir', 'ltr')
    const button = within(line).getByRole('button', { name: 'Open on GitHub' })
    expect(button).not.toHaveClass('bg-brand')
    fireEvent.click(button)
    expect(open).toHaveBeenCalledWith('https://github.com/maya/app/blob/main/a.ts', '_blank', 'noopener,noreferrer')
  })

  it('shows nothing for an address that is not https', () => {
    render(<CodeSource url="http://github.com/maya/app" />, { wrapper })
    expect(screen.queryByRole('group')).toBeNull()
  })
})

describe('PostBody of a Code post', () => {
  const images = [
    { mediaId: 'm1', width: 800, height: 600, mime: 'image/webp' },
    { mediaId: 'm2', width: 800, height: 600, mime: 'image/webp' },
  ]
  const body = (post: Post, props: Partial<React.ComponentProps<typeof PostBody>> = {}) =>
    render(<PostBody post={post} author={AUTHOR} {...props} />, { wrapper })

  it('shows the code, then the screenshots, then the source line', () => {
    setWide(true)
    body(codePost({ language: 'Bash', images, sourceUrl: 'https://gist.github.com/maya/abc' } as Partial<Post & { type: 'code' }>))
    const code = screen.getByRole('group', { name: 'Code, Bash' })
    const shots = screen.getByRole('group', { name: 'Screenshots' })
    const source = screen.getByRole('group', { name: 'Code source' })
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(code, shots)).toBe(true)
    expect(follows(shots, source)).toBe(true)
    expect(screen.getAllByRole('img').length).toBe(2)
  })

  it('shows no screenshots and no source line when the post has none', () => {
    body(codePost())
    expect(screen.queryByRole('group', { name: 'Screenshots' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Code source' })).toBeNull()
  })

  it('clamps in the feed and shows everything with `full`', () => {
    setWide(false)
    const { unmount } = body(codePost({ code: lines(40) }))
    expect(screen.getByRole('button', { name: 'Show all code' })).toBeInTheDocument()
    unmount()
    body(codePost({ code: lines(40) }), { full: true })
    expect(screen.queryByRole('button', { name: 'Show all code' })).toBeNull()
  })
})

describe('PostCardView of a Code post', () => {
  const CODE = '\nif (a) {\r\n\treturn 1 \u200f\r\n}\r\n\r\n'
  const view = (post: Post, props: Partial<React.ComponentProps<typeof PostCardView>> = {}) =>
    render(<PostCardView post={post} author={AUTHOR} reaction={null} onReact={() => {}} onToggleLike={() => {}} now={NOW} {...props} />, { wrapper })

  it('has Like, Comment and Copy code, and the header says "Shared code"', () => {
    view(codePost({ code: CODE }))
    const bar = screen.getByRole('button', { name: 'Like' }).parentElement!
    expect([...bar.children].filter((el) => !el.classList.contains('sr-only')).map((el) => el.textContent)).toEqual(['Like', 'Comment', 'Copy code'])
    expect(bar).toHaveClass('grid-cols-3')
    expect(screen.getByText(/Shared code/)).toBeInTheDocument()
  })

  it('copies the code exactly: a leading blank line, tabs, CRLF, trailing spaces, an RLM and the final newlines', async () => {
    view(codePost({ code: CODE }))
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce())
    expect(writeText.mock.calls[0]![0]).toBe(CODE)
  })

  it('copies the whole code when the card shows only the first lines', async () => {
    setWide(false)
    const code = lines(50)
    view(codePost({ code }))
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(code))
  })

  it('reads Copied for 2000 ms (announced politely), then reverts, and tells onCopied once', async () => {
    vi.useFakeTimers()
    const onCopied = vi.fn()
    // The action bar takes the callback from the card's `copy` target: use the bar itself.
    const { ActionBar } = await import('./ActionBar')
    render(
      <ActionBar reaction={null} onReact={() => {}} onToggleLike={() => {}} href="/p/p1" copy={{ text: CODE, kind: 'code', onCopied }} />,
      { wrapper },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
    await act(async () => {})
    expect(onCopied).toHaveBeenCalledOnce()
    const button = screen.getByRole('button', { name: 'Copied' })
    expect(button.querySelector('svg')).toHaveClass('lucide-check')
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
    act(() => void vi.advanceTimersByTime(COPIED_MS - 1))
    expect(button).toHaveTextContent(/^Copied$/)
    act(() => void vi.advanceTimersByTime(1))
    expect(button).toHaveTextContent(/^Copy code$/)
  })

  it('toasts and never says Copied when the clipboard refuses, and does not call onCopied', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    const onCopied = vi.fn()
    const { ActionBar } = await import('./ActionBar')
    const { toast } = await import('@/lib/toast')
    const error = vi.spyOn(toast, 'error').mockImplementation(() => '')
    render(<ActionBar reaction={null} onReact={() => {}} onToggleLike={() => {}} href="/p/p1" copy={{ text: 'x', kind: 'code', onCopied }} />, {
      wrapper,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't copy the code. Try again."))
    expect(onCopied).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
  })

  it('in Hebrew: the code stays left to right, Copy code and Copied are Hebrew, the card is not mirrored', async () => {
    await initI18n('he')
    view(codePost({ code: '// שלום\nconst a = 1', language: 'TypeScript' }))
    expect(screen.getByRole('group', { name: 'קוד, TypeScript' })).toHaveAttribute('dir', 'ltr')
    // The accessible name contains the visible label (WCAG 2.5.3).
    const copy = screen.getByRole('button', { name: 'העתקה של הקוד' })
    expect(copy).toHaveTextContent(/^העתקה$/)
    fireEvent.click(copy)
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith('// שלום\nconst a = 1'))
    expect(await screen.findByRole('button', { name: 'הועתק' })).toBeInTheDocument()
  })
})
