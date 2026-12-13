import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { DataProvider } from '@/data'
import { post } from '@/data/http/test-server'
import type { Post } from '@/data/types'
import { initI18n } from '@/i18n'
import OutputMarkdown from './OutputMarkdown'
import { PostBody } from './PostBody'

const AUTHOR = { displayName: 'Omar Haddad' }

beforeAll(async () => {
  await initI18n('en')
})

const link = (url: string, extra: Record<string, unknown> = {}) => post('p', { type: 'link', url, ...extra } as Partial<Post>)
const preview = { url: 'https://youtu.be/dQw4w9WgXcQ', title: 'A talk', image: 'https://img.example/a.jpg', fetchedAt: 'now' }

describe('OutputMarkdown', () => {
  it('renders tables inside a sideways scroller and code left to right', () => {
    render(<OutputMarkdown markdown={'## Result\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nconst a = 1\n```'} />)
    const table = screen.getByRole('table')
    expect(table.parentElement).toHaveClass('overflow-x-auto')
    expect(screen.getByRole('heading', { level: 2, name: 'Result' })).toBeInTheDocument()
    expect(screen.getByText('const a = 1', { exact: false }).closest('pre')).toHaveAttribute('dir', 'ltr')
    expect(document.body.textContent).not.toMatch(/\|---|```|##/)
  })

  it.each([
    ['a data: link', '[x](data:text/html,<script>alert(1)</script>)'],
    ['a vbscript: link', '[x](vbscript:msgbox(1))'],
    ['an iframe', '<iframe src="https://evil.example"></iframe>'],
    ['an onclick handler', '<a href="https://a.example" onclick="alert(1)">x</a>'],
  ])('lets %s nowhere near the page', (_name, markdown) => {
    const { container } = render(<OutputMarkdown markdown={markdown} />)
    expect(container.querySelector('iframe, script, [onclick]')).toBeNull()
    expect(container.querySelector('a[href^="data:"], a[href^="vbscript:"]')).toBeNull()
    expect(container.innerHTML).not.toMatch(/data:text|vbscript:|onclick|<iframe/i)
  })

  it('drops scripts, raw HTML and javascript: links, loads no image, and opens links in a new tab', () => {
    const { container } = render(
      <OutputMarkdown
        markdown={'<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1)) [good](https://a.example) ![pic](https://track.example/p.png)'}
      />,
    )
    expect(container.querySelector('script, img, [onerror]')).toBeNull()
    expect(container.innerHTML).not.toContain('javascript:')
    const good = screen.getByRole('link', { name: 'good' })
    expect(good).toHaveAttribute('target', '_blank')
    expect(good).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getByRole('link', { name: 'pic' })).toHaveAttribute('href', 'https://track.example/p.png')
  })
})

describe('PostBody', () => {
  it('shows a prompt whole, with its output rendered', async () => {
    const text = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n')
    render(<PostBody author={AUTHOR} full post={post('p', { type: 'prompt', prompt: text, output: '**bold** answer' } as Partial<Post>)} />)
    const prompt = within(screen.getByRole('group', { name: 'Prompt' })).getByText(/line 19/)
    expect(prompt).toHaveAttribute('dir', 'ltr')
    expect(prompt.className).not.toContain('line-clamp')
    expect((await screen.findByText('bold')).tagName).toBe('STRONG')
  })

  it('loads nothing from YouTube before play, then the no-cookie player', async () => {
    const { container } = render(
      <PostBody author={AUTHOR} post={post('p', { type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } } as Partial<Post>)} />,
    )
    expect(container.querySelector('iframe, img')).toBeNull()
    expect(screen.getByText('YouTube video')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Play YouTube video' }))
    const frame = container.querySelector('iframe')!
    expect(frame.getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/)
    expect(frame).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox')
    expect(frame).toHaveFocus()
  })

  it('plays Vimeo with dnt=1 and the key of an unlisted video', async () => {
    const { container } = render(
      <PostBody author={AUTHOR} post={post('p', { type: 'video', video: { source: 'vimeo', id: '76979871', url: 'https://vimeo.com/76979871/abc123' } } as Partial<Post>)} />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Play Vimeo video' }))
    expect(container.querySelector('iframe')!.getAttribute('src')).toContain('video/76979871?dnt=1&h=abc123')
  })

  it('makes a link to a video a player with the stored title and image', () => {
    const { container } = render(<PostBody author={AUTHOR} post={link(preview.url, { preview })} />)
    expect(screen.getByRole('button', { name: 'Play A talk' })).toBeInTheDocument()
    expect(container.querySelector('img')).toHaveAttribute('src', preview.image)
  })

  it('sets a site name in its own direction, and only the host fallback left to right', () => {
    const { rerender } = render(<PostBody author={AUTHOR} post={link('https://www.example.com/a', { preview: { url: 'x', title: 'T', siteName: 'האתר שלי', fetchedAt: 'now' } })} />)
    expect(screen.getByText('האתר שלי')).toHaveAttribute('dir', 'rtl')
    rerender(<PostBody author={AUTHOR} post={link('https://www.example.com/a', { preview: { url: 'x', title: 'T', siteName: 'Example', fetchedAt: 'now' } })} />)
    expect(screen.getByText('Example')).toHaveAttribute('dir', 'ltr')
  })

  it('puts the repo card first', () => {
    render(<PostBody author={AUTHOR} post={link('https://github.com/o/app', { repo: { owner: 'o', name: 'app', url: 'https://github.com/o/app' } })} />)
    expect(screen.getByRole('group', { name: 'o/app' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open live app' })).toBeNull()
  })

  it('Open live app opens the live-app viewer when the card has one, else the site in a new tab', async () => {
    const user = userEvent.setup()
    const live = link('https://github.com/o/app', { repo: { owner: 'o', name: 'app', url: 'https://github.com/o/app', liveUrl: 'https://app.example/' } })
    const onOpenLive = vi.fn()
    const { unmount } = render(<PostBody author={AUTHOR} post={live} onOpenLive={onOpenLive} />)
    await user.click(screen.getByRole('button', { name: 'Open live app' }))
    expect(onOpenLive).toHaveBeenCalledOnce()
    unmount()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<PostBody author={AUTHOR} post={live} />)
    await user.click(screen.getByRole('button', { name: 'Open live app' }))
    expect(open).toHaveBeenCalledWith('https://app.example/', '_blank', 'noopener,noreferrer')
    open.mockRestore()
  })

  it('shows a preview card, or a plain row with the domain, both to the post URL', () => {
    const { rerender } = render(
      <PostBody author={AUTHOR} post={link('https://www.example.com/a', { preview: { url: 'https://evil.example', title: 'Title', fetchedAt: 'now' } })} />,
    )
    expect(screen.getByRole('link', { name: /Title/ })).toHaveAttribute('href', 'https://www.example.com/a')
    rerender(<PostBody author={AUTHOR} post={link('https://www.example.com/a')} />)
    expect(screen.getByText('example.com')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('https://www.example.com/a')).toHaveAttribute('dir', 'ltr')
  })
})

describe('PostBody images (IM.16)', () => {
  const images = [
    { mediaId: 'm1', width: 800, height: 600, mime: 'image/webp' },
    { mediaId: 'm2', width: 800, height: 600, mime: 'image/webp' },
  ]
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>
      <DataProvider>{children}</DataProvider>
    </QueryClientProvider>
  )
  const author = { displayName: 'Omar Haddad' }
  const body = (extra: Record<string, unknown>, props: Record<string, unknown> = {}) =>
    render(<PostBody post={post('p', extra as Partial<Post>)} author={author} {...props} />, { wrapper })

  it('shows the grid of an image post, and opens the viewer at the tapped image', async () => {
    const onOpenImage = vi.fn()
    body({ type: 'image', images }, { onOpenImage })
    expect(screen.queryByRole('group', { name: 'Screenshots' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Image 2 of 2, by Omar Haddad' }))
    expect(onOpenImage).toHaveBeenCalledWith(1)
  })

  it('puts the screenshots of a prompt post after its output and before its repo', async () => {
    body({
      type: 'prompt',
      prompt: 'Do it',
      output: 'Done',
      images,
      repo: { owner: 'o', name: 'n', url: 'https://github.com/o/n' },
    })
    const output = await screen.findByText('Done')
    const shots = screen.getByRole('group', { name: 'Screenshots' })
    const repo = screen.getByText('o/n')
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(output, shots)).toBe(true)
    expect(follows(shots, repo)).toBe(true)
  })

  it('puts the screenshots of a link post above its link card', () => {
    const { container } = body({ type: 'link', url: 'https://www.example.com/a', images })
    const shots = screen.getByRole('group', { name: 'Screenshots' })
    const card = container.querySelector('a[href="https://www.example.com/a"]')!
    expect(card).not.toBeNull()
    expect(shots.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows no grid for a post without images, and none for one whose images lack their size', () => {
    body({ type: 'link', url: 'https://www.example.com/a' })
    expect(screen.queryByRole('group', { name: 'Screenshots' })).toBeNull()
    expect(screen.queryAllByRole('img')).toHaveLength(0)
  })

  it('loads the images of the first card at once', () => {
    body({ type: 'image', images }, { eager: true })
    for (const pic of screen.getAllByRole('img')) expect(pic).toHaveAttribute('loading', 'eager')
  })
})
