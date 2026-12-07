import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import tokensCss from '@/design/tokens.css?raw'
import { ThemeProvider } from '@/design/theme'
import { i18n, initI18n } from '@/i18n'
import {
  AvatarGrid,
  contrastLabel,
  contrastRatio,
  LiveRowReferenceSet,
  PostPiecesReference,
  TokenSwatches,
  TOKENS,
} from './ShowAndTellReference'
import UiGallery from './UiGallery'

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  document.documentElement.classList.remove('dark')
  localStorage.clear()
  await initI18n('en')
})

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
describe('Show and Tell reference sections', () => {
  it('Avatars: every size, every tint, the ink variant and Hebrew initials', () => {
    const { container } = render(<AvatarGrid />)
    expect(screen.getAllByText('יכ').length).toBeGreaterThan(0)
    const avatars = [...container.querySelectorAll('[data-slot="avatar"]')]
    for (const size of ['size-5', 'size-[38px]', 'size-11', 'size-[76px]']) {
      expect(avatars.some((el) => el.classList.contains(size)), size).toBe(true)
    }
    for (const tint of ['bg-tint-butter', 'bg-tint-sky', 'bg-tint-mint', 'bg-tint-blush', 'bg-ink']) {
      expect(avatars.some((el) => el.classList.contains(tint)), tint).toBe(true)
    }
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
      // A white pill on the vermilion bubble, so the control has a visible edge (not brand on brand).
      expect(copy[0]!.querySelector('[data-slot="copy-pill"]')).toHaveClass('bg-brand-foreground')
      // The prompt text is LTR even in an RTL frame; the bubble follows the frame, so its tail mirrors.
      const bubble = frame.querySelector('[data-slot="prompt-bubble"]')!
      expect(bubble.querySelector('p')).toHaveAttribute('dir', 'ltr')
      expect(bubble).not.toHaveAttribute('dir')
      expect(bubble).toHaveClass('rounded-ee-tail')
      expect(frame.querySelector('[data-slot="output-bubble"] .rounded-es-tail')).not.toBeNull()
      expect(frame.querySelector('[data-slot="repo-card"]')).not.toBeNull()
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

  it('Live tiles row: 136 x 68 tiles that scroll sideways, with a dark mini avatar on the tint', () => {
    const { container } = render(<LiveRowReferenceSet />)
    const tiles = container.querySelectorAll('[data-slot="live-tile"]')
    expect(tiles.length).toBeGreaterThanOrEqual(4)
    for (const tile of tiles) {
      expect(tile).toHaveClass('h-[68px]', 'w-[136px]', 'rounded-tile')
      expect(tile.querySelector('[data-slot="avatar"]')).toHaveClass('bg-on-tint')
    }
    expect(tiles[0]!.parentElement).toHaveClass('overflow-x-auto')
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
    // token, e.g. `--focus: var(--ink)`), following one `var(--other)` indirection within the theme.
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
    expect(contrastRatio('#ffffff', '#cc3d18')).toBeCloseTo(4.94, 2)
    expect(contrastLabel(row('brand'), { fg: 'brand-foreground' }, 'light')).toBe('brand-foreground on --brand 4.94:1 AA')
    expect(contrastLabel(row('surface'), { fg: 'muted' }, 'light')).toMatch(/^muted on --surface 5\.28:1 AA$/)
    expect(contrastLabel(row('bg'), { fg: 'muted' }, 'dark')).toMatch(/^muted on --bg 7\.88:1 AAA$/)
    expect(contrastLabel(row('bg'), { fg: 'focus', min: 3 }, 'light')).toMatch(/passes 3:1$/)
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
      'Pill tabs and chips',
      'Badges, switch, tooltip, skeleton',
      'Scroll area',
      'Toasts',
      'Avatars',
      'Post pieces: prompt bubble, output bubble, repo card, actions row',
      'Live tiles row',
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('the theme toggle switches <html> to dark', async () => {
    renderGallery()
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }))
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'))
  })

  it('the language toggle switches <html> to rtl', async () => {
    renderGallery()
    await userEvent.click(screen.getByRole('button', { name: 'עברית' }))
    await waitFor(() => expect(document.documentElement.dir).toBe('rtl'))
  })

  it('the language toggle follows the current language, including external changes', async () => {
    renderGallery()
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
