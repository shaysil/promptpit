// The small pieces of the thread (PLAN RC.15, RC-spec §4, §8): connection line, typing line, code block, shared post, system line.
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SharedPostWire } from '@shared/chat-api.ts'
import { ToasterHost } from '@/components/ToasterHost'
import { createHttpDataLayer } from '@/data'
import { server, sessionHandlers } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { CodeBlockView } from './CodeBlockView'
import { CONNECTING_DELAY_MS, ConnectionLineView } from './ConnectionLine'
import { SharedPostCard } from './SharedPostCard'
import { SystemLine } from './SystemLine'
import { mountWith, OMAR, PRIYA } from '@/test/thread-test-kit'
import { TypingLine } from './TypingLine'

const mountPage = (ui: ReactNode) => mountWith(ui, '/messages/c1', '/messages/:conversationId', (queryClient) => createHttpDataLayer({ queryClient }))

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => server.use(...sessionHandlers()))
afterEach(() => {
  server.resetHandlers()
  vi.useRealTimers()
})

describe('ConnectionLine (RC-spec §8)', () => {
  it('shows nothing while the socket is open or the person is signed out', () => {
    const { rerender } = render(<ConnectionLineView state="open" />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    rerender(<ConnectionLineView state="closed" />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('hides "Connecting…" at 1,999 ms and shows it at 2,000 ms', () => {
    vi.useFakeTimers()
    expect(CONNECTING_DELAY_MS).toBe(2000)
    render(<ConnectionLineView state="connecting" />)
    act(() => void vi.advanceTimersByTime(1999))
    expect(screen.queryByText(en.chat.connection.connecting)).toBeNull()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.getByRole('status')).toHaveTextContent(en.chat.connection.connecting)
  })

  it('shows "Reconnecting…" at once, and goes away when the socket opens', () => {
    const { rerender } = render(<ConnectionLineView state="reconnecting" />)
    expect(screen.getByRole('status')).toHaveTextContent(en.chat.connection.reconnecting)
    rerender(<ConnectionLineView state="open" />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('starts the 2 s again when a thread connects again', () => {
    vi.useFakeTimers()
    const { rerender } = render(<ConnectionLineView state="connecting" />)
    act(() => void vi.advanceTimersByTime(1500))
    rerender(<ConnectionLineView state="open" />)
    rerender(<ConnectionLineView state="connecting" />)
    act(() => void vi.advanceTimersByTime(1999))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

describe('TypingLine (RC-spec §4)', () => {
  it('names one, two, and says "Several people" for three', () => {
    const { rerender } = render(<TypingLine names={[]} />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    rerender(<TypingLine names={['Omar']} />)
    expect(screen.getByRole('status')).toHaveTextContent(`${isolate('Omar')} is typing…`)
    rerender(<TypingLine names={['Omar', 'Maya']} />)
    expect(screen.getByRole('status')).toHaveTextContent(`${isolate('Omar')} and ${isolate('Maya')} are typing…`)
    rerender(<TypingLine names={['Omar', 'Maya', 'Priya']} />)
    expect(screen.getByRole('status')).toHaveTextContent(en.chat.typing.many)
    rerender(<TypingLine names={['A', 'B', 'C', 'D']} />)
    expect(screen.getByRole('status')).toHaveTextContent('Several people are typing…')
  })

  it('is the UI sentence in Hebrew: right to left, the Latin name isolated', async () => {
    await initI18n('he')
    try {
      render(<TypingLine names={['Omar']} />)
      const line = screen.getByRole('status')
      expect(line).toHaveAttribute('dir', 'rtl')
      expect(line).toHaveTextContent(he.chat.typing.one.replace('{{name}}', isolate('Omar')))
    } finally {
      await initI18n('en')
    }
  })
})

describe('CodeBlockView (RC-spec §4)', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')

  it('is monospace and left to right, with its label', () => {
    render(<CodeBlockView code={{ text: 'const a = 1', label: 'TypeScript' }} />)
    const block = screen.getByRole('group', { name: 'TypeScript' })
    expect(block).toHaveAttribute('dir', 'ltr')
    expect(block.querySelector('pre')).toHaveAttribute('dir', 'ltr')
    expect(block.querySelector('pre')).toHaveClass('font-mono')
    expect(block).toHaveTextContent('const a = 1')
    expect(screen.queryByRole('button', { name: en.chat.code.showMore })).toBeNull()
  })

  it('has a Copy button that is a 44 px box, not a 32 px one with a larger hit area', () => {
    render(<CodeBlockView code={{ text: 'const a = 1' }} />)
    expect(screen.getByRole('button', { name: en.chat.code.copy }).className).toMatch(/\bmin-h-11\b/)
  })

  it('without a label it is called "Code"', () => {
    render(<CodeBlockView code={{ text: 'x' }} />)
    expect(screen.getByRole('group', { name: en.chat.code.label })).toBeInTheDocument()
  })

  it('stays left to right in a Hebrew UI', async () => {
    await initI18n('he')
    try {
      render(
        <div dir="rtl">
          <CodeBlockView code={{ text: 'x = 1', label: 'פרומפט' }} />
        </div>,
      )
      expect(screen.getByRole('group', { name: 'פרומפט' })).toHaveAttribute('dir', 'ltr')
      expect(screen.getByRole('button', { name: he.chat.code.copy })).toBeInTheDocument()
    } finally {
      await initI18n('en')
    }
  })

  it('shows 12 lines of a longer code, and the rest after Show more', async () => {
    render(<CodeBlockView code={{ text: lines(13) }} />)
    const pre = document.querySelector('pre')!
    expect(pre).toHaveTextContent('line 12')
    expect(pre).not.toHaveTextContent('line 13')
    const more = screen.getByRole('button', { name: en.chat.code.showMore })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(more)
    expect(pre).toHaveTextContent('line 13')
    expect(screen.getByRole('button', { name: en.chat.code.showLess })).toHaveAttribute('aria-expanded', 'true')
  })

  it('does not collapse exactly 12 lines', () => {
    render(<CodeBlockView code={{ text: lines(12) }} />)
    expect(screen.queryByRole('button', { name: en.chat.code.showMore })).toBeNull()
  })

  it('copies the whole text, collapsed or not, and says Copied for 2 s', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<CodeBlockView code={{ text: lines(20) }} />)
    await userEvent.click(screen.getByRole('button', { name: en.chat.code.copy }))
    expect(writeText).toHaveBeenCalledWith(lines(20))
    expect(await screen.findByRole('button', { name: en.chat.code.copied })).toBeInTheDocument()
  })

  it('never says Copied when the clipboard refuses', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('no')) } })
    render(
      <ThemeProvider>
        <CodeBlockView code={{ text: 'x' }} />
        <ToasterHost />
      </ThemeProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: en.chat.code.copy }))
    expect(await screen.findByText(en.chat.code.copyFailed)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.chat.code.copied })).toBeNull()
  })
})

describe('SharedPostCard (RC-spec §4)', () => {
  const available: SharedPostWire = {
    id: 'p7',
    available: true,
    author: OMAR,
    kind: 'prompt',
    firstLine: 'Summarise this repo',
    image: { mediaId: 'img1', width: 400, height: 300, mime: 'image/webp' },
  }

  it('links to the post with its author, kind, first line and first image', async () => {
    mountPage(<SharedPostCard post={available} />)
    const link = await screen.findByRole('link')
    expect(link).toHaveAttribute('href', '/p/p7')
    expect(link).toHaveTextContent('Omar Haddad')
    expect(link).toHaveTextContent(en.post.kind.prompt)
    expect(link).toHaveTextContent('Summarise this repo')
    expect(link.querySelector('img')).toHaveAttribute('src', expect.stringContaining('img1'))
    // A prompt reads left to right whatever its letters.
    expect(screen.getByText('Summarise this repo')).toHaveAttribute('dir', 'ltr')
  })

  it('reads a code post left to right, with its own kind label', async () => {
    mountPage(<SharedPostCard post={{ ...available, kind: 'code', firstLine: 'const שלום = 1', image: undefined }} />)
    const link = await screen.findByRole('link')
    expect(link).toHaveTextContent(en.post.kind.code)
    expect(screen.getByText('const שלום = 1')).toHaveAttribute('dir', 'ltr')
  })

  it('says "This post is no longer available" for a deleted post, with no link', async () => {
    mountPage(<SharedPostCard post={{ id: 'p7', available: false }} />)
    expect(await screen.findByText(en.chat.thread.sharedUnavailable)).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('holds the place of a post that is still being sent', async () => {
    mountPage(<SharedPostCard pending />)
    expect(await screen.findByText(en.chat.thread.sharedPending)).toBeInTheDocument()
  })
})

describe('SystemLine (RC-spec §5)', () => {
  it('reads "Omar added Priya" with the names isolated, in the UI direction', () => {
    render(<SystemLine system={{ kind: 'added', actorId: 'u2', targetIds: ['u4'] }} people={[OMAR, PRIYA]} />)
    const line = screen.getByText(/added/)
    expect(line).toHaveTextContent(`${isolate('Omar Haddad')} added ${isolate('Priya Natarajan')}`)
    expect(line).toHaveAttribute('dir', 'ltr')
  })

  it('takes the UI direction in Hebrew, even with a Latin name in the sentence', async () => {
    await initI18n('he')
    try {
      render(<SystemLine system={{ kind: 'left', actorId: 'u4' }} people={[PRIYA]} />)
      const line = screen.getByText(/Priya/)
      expect(line).toHaveAttribute('dir', 'rtl')
      expect(line).toHaveTextContent(he.chat.system.left.replace('{{actor}}', isolate('Priya Natarajan')))
    } finally {
      await initI18n('en')
    }
  })

  it('names a person it does not know as an unknown person', () => {
    render(<SystemLine system={{ kind: 'left', actorId: 'gone' }} people={[]} />)
    expect(screen.getByText(/left/)).toHaveTextContent(isolate(en.feed.unknownAuthor))
  })
})
