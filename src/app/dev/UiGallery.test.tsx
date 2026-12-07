import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { tintFor } from '@shared/rules/avatar.ts'
import tokensCss from '@/design/tokens.css?raw'
import { ThemeProvider } from '@/design/theme'
import { i18n, initI18n } from '@/i18n'
import {
  AvatarGrid,
  contrastLabel,
  contrastRatio,
  FeedTopReference,
  LiveRowReferenceSet,
  PostPiecesReference,
  TokenSwatches,
  TOKENS,
} from './CommunityReference'
import UiGallery, { ThemeAndLanguage } from './UiGallery'

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  document.documentElement.classList.remove('dark')
  localStorage.clear()
  await initI18n('en')
})

// The toggles are tested on their own, not through the whole page (about a dozen themed frames), so they do not
// depend on how fast the machine renders it.
function renderToggles() {
  return render(
    <MemoryRouter>
      <ThemeProvider>
        <ThemeAndLanguage />
      </ThemeProvider>
    </MemoryRouter>,
  )
}

function renderGallery() {
  return render(
    <MemoryRouter>
      <ThemeProvider>
        <UiGallery />
      </ThemeProvider>
    </MemoryRouter>,
  )
}

// The reference sections are rendered on their own, so these tests stay fast and need no page-wide queries.
describe('Community look reference sections', () => {
  it('Avatars: every size, every tint, no violet avatar, and Hebrew initials', () => {
    const { container } = render(<AvatarGrid />)
    expect(screen.getAllByText('יכ').length).toBeGreaterThan(0)
    const avatars = [...container.querySelectorAll('[data-slot="avatar"]')]
    for (const size of ['size-5', 'size-7', 'size-[38px]', 'size-11', 'size-[76px]']) {
      expect(avatars.some((el) => el.classList.contains(size)), size).toBe(true)
    }
    for (const tint of ['bg-tint-butter', 'bg-tint-sky', 'bg-tint-mint', 'bg-tint-blush']) {
      expect(avatars.some((el) => el.classList.contains(tint)), tint).toBe(true)
    }
    expect(avatars.some((el) => el.classList.contains('bg-brand'))).toBe(false)
  })

  it('Post pieces: light and dark, LTR and RTL, at phone and desktop width, each in its own language', () => {
    const { container } = render(<PostPiecesReference />)
    const frames = [...container.querySelectorAll<HTMLElement>('[data-frame]')]
    expect(new Set(frames.map((f) => f.dataset.frame))).toEqual(
      new Set(['light', 'dark'].flatMap((t) => ['ltr', 'rtl'].flatMap((d) => [`${t}-${d}-phone`, `${t}-${d}-desktop`]))),
    )
    for (const frame of frames) {
      const rtl = frame.dir === 'rtl'
      const copy = within(frame).getAllByRole('button', { name: rtl ? 'העתקת הפרומפט' : 'Copy prompt' })
      expect(copy).toHaveLength(1)
      // A white pill on the violet bubble, so the control has a visible edge (not brand on brand).
      expect(copy[0]!.querySelector('[data-slot="copy-pill"]')).toHaveClass('bg-brand-foreground')
      // The prompt text is LTR even in an RTL frame; the bubble follows the frame.
      const bubble = frame.querySelector('[data-slot="prompt-bubble"]')!
      expect(bubble.querySelector('p')).toHaveAttribute('dir', 'ltr')
      expect(bubble).not.toHaveAttribute('dir')
      expect(bubble).toHaveClass('rounded-panel')
      expect(frame.querySelector('[data-slot="output-bubble"] .rounded-panel')).not.toBeNull()
      expect(bubble).toHaveClass('bg-brand')
      // The post is a white card (16 px radius, 1 px line, card shadow) that is the @post: container.
      const card = frame.querySelector('article[data-slot="card"]')!
      expect(card).toHaveClass('bg-bg', 'rounded-card', 'border-line', 'shadow-card', '@container')
      expect(card.querySelector('[data-slot="repo-card"]')).toHaveClass('bg-surface', 'border-line', 'rounded-panel')
      const repoName = within(frame).getByText('maya-rosen/habit-heatmap')
      expect(repoName).toHaveAttribute('dir', 'ltr')
      expect(repoName).toHaveClass('font-mono')
    }
  })

  it('light frames carry the `light` scope and dark frames `dark`, so a light frame stays light on a dark page', () => {
    document.documentElement.classList.add('dark')
    const { container } = render(<PostPiecesReference />)
    for (const frame of container.querySelectorAll<HTMLElement>('[data-frame]')) {
      const dark = frame.dataset.frame!.startsWith('dark')
      expect(frame.classList.contains('dark'), frame.dataset.frame).toBe(dark)
      expect(frame.classList.contains('light'), frame.dataset.frame).toBe(!dark)
    }
  })

  it('Live story circles: 64 px circles with a violet ring that scroll sideways, "View all" at the heading end', () => {
    const { container } = render(<LiveRowReferenceSet />)
    const tiles = container.querySelectorAll('[data-slot="live-tile"]')
    expect(tiles.length).toBeGreaterThanOrEqual(4)
    for (const tile of tiles) {
      expect(tile.querySelector('[data-slot="live-circle"]')).toHaveClass('size-16', 'rounded-pill', 'ring-brand-mark', 'text-on-tint')
      expect(tile.querySelector('[data-slot="avatar"]')).toBeNull()
    }
    expect(tiles[0]!.parentElement).toHaveClass('overflow-x-auto')
    expect(screen.getAllByRole('link', { name: 'View all' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'הצגת הכול' }).length).toBeGreaterThan(0)
  })

  it('Feed top: a composer card (the user on their own tint, placeholder, type menu, primary Post) and underlined tabs with the filter pill', () => {
    const { container } = render(<FeedTopReference />)
    const cards = [...container.querySelectorAll('[data-slot="composer-card"]')]
    expect(cards).toHaveLength(4)
    for (const card of cards) {
      expect(card).toHaveClass('bg-bg', 'rounded-card', 'shadow-card')
      expect(card.querySelector('[data-slot="avatar"]')).toHaveClass(`bg-tint-${tintFor('dana-levi')}`, 'text-on-tint')
      const post = within(card as HTMLElement).getByRole('button', { name: /^(Post|פרסום)$/ })
      expect(post).toHaveClass('bg-brand', 'text-brand-foreground', 'rounded-pill')
    }
    const tabs = screen.getAllByRole('tab', { name: /^(Everyone|כולם)$/ })
    expect(tabs).toHaveLength(4)
    for (const tab of tabs) {
      expect(tab).toHaveAttribute('aria-selected', 'true')
      expect(tab).toHaveClass('h-[42px]', 'data-active:text-brand-text', 'data-active:before:bg-brand-mark')
    }
    expect(container.querySelectorAll('[data-slot="filter-pill"]')).toHaveLength(4)
  })

  it('Color tokens: every swatch has its contrast labels, and the values match src/design/tokens.css', () => {
    render(<TokenSwatches />)
    for (const row of TOKENS) {
      expect(screen.getAllByText(`--${row.key}`).length).toBeGreaterThan(0)
      for (const check of row.on ?? []) {
        for (const theme of ['light', 'dark'] as const) {
          expect(screen.getAllByText(contrastLabel(row, check, theme)).length).toBeGreaterThan(0)
        }
      }
    }
    const blockAt = (start: RegExp) => {
      const index = start.exec(tokensCss)?.index
      if (index === undefined) throw new Error(`no ${start} block in tokens.css`)
      return tokensCss.slice(index, tokensCss.indexOf('}', index))
    }
    // A token's colour in one theme: its #hex in that theme's block, else the stylesheet's (an unchanged or aliased
    // token, e.g. `--unread: var(--brand-soft)`), following one `var(--other)` indirection within the theme.
    const resolve = (themeBlock: string, key: string): string | undefined => {
      const find = (css: string) => new RegExp(String.raw`--${key}:\s*(#[0-9a-fA-F]{6}|var\(--([a-z-]+)\))`).exec(css)
      const m = find(themeBlock) ?? find(tokensCss)
      if (!m) return undefined
      return m[2] ? resolve(themeBlock, m[2]) : m[1]!.toLowerCase()
    }
    const light = blockAt(/^:root,\s*\.light\s*\{/m)
    const dark = blockAt(/^\.dark\s*\{/m)
    expect(light).toContain('--bg:') // Guards against reading an empty stylesheet.
    for (const row of TOKENS) {
      expect(row.light, `--${row.key} light`).toBe(resolve(light, row.key))
      expect(row.dark, `--${row.key} dark`).toBe(resolve(dark, row.key))
    }
  })

  it('contrast labels match the ratios in SPEC §7.1', () => {
    const row = (key: string) => TOKENS.find((t) => t.key === key)!
    expect(contrastRatio('#ffffff', '#7c3aed')).toBeCloseTo(5.7, 1)
    expect(contrastLabel(row('brand'), { fg: 'brand-foreground' }, 'light')).toBe('brand-foreground on --brand 5.70:1 AA')
    expect(contrastLabel(row('surface'), { fg: 'muted' }, 'light')).toMatch(/^muted on --surface 4\.83:1 AA$/)
    expect(contrastLabel(row('bg'), { fg: 'muted' }, 'dark')).toMatch(/^muted on --bg 7\.19:1 AAA$/)
    expect(contrastLabel(row('bg'), { fg: 'focus', min: 3 }, 'light')).toMatch(/passes 3:1$/)
    expect(contrastLabel(row('brand-soft'), { fg: 'brand-text' }, 'light')).toBe('brand-text on --brand-soft 5.20:1 AA')
    expect(contrastLabel(row('page'), { fg: 'brand-text' }, 'dark')).toBe('brand-text on --page 6.87:1 AA')
    expect(contrastLabel(row('bg'), { fg: 'bg' as never }, 'light')).toMatch(/fails$/)
  })
})

// Integration tests: each renders the whole page (a few hundred components, twelve themed frames), which takes
// 3 to 5 s on the 8 GB development machine, so they get 8 s instead of the 5 s default.
describe('UiGallery page', { timeout: 8_000 }, () => {
  it('renders every section without console errors', () => {
    const error = vi.spyOn(console, 'error')
    renderGallery()
    for (const heading of [
      'Color tokens',
      'Fonts and type scale',
      'Buttons',
      'Inputs',
      'Overlays',
      'Menus and pickers',
      'Underlined tabs and chips',
      'Badges, switch, tooltip, skeleton',
      'Scroll area',
      'Toasts',
      'Avatars',
      'Post pieces: prompt bubble, output bubble, repo card, actions row',
      'Live story circles',
      'Composer card and underlined tabs with the filter pill',
      'Cards',
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('the theme toggle switches <html> to dark', async () => {
    renderToggles()
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }))
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'))
  })

  it('the language toggle switches <html> to rtl', async () => {
    renderToggles()
    await userEvent.click(screen.getByRole('button', { name: 'עברית' }))
    await waitFor(() => expect(document.documentElement.dir).toBe('rtl'))
  })

  it('the language toggle follows the current language, including external changes', async () => {
    renderToggles()
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
    await act(() => i18n.changeLanguage('he'))
    expect(screen.getByRole('button', { name: 'עברית' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('opens the confirm dialog from the gallery', async () => {
    renderGallery()
    await userEvent.click(screen.getByRole('button', { name: 'Confirm (danger)' }))
    expect(await screen.findByRole('dialog', { name: 'Delete this post?' })).toBeInTheDocument()
  })
})
