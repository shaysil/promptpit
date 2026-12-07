import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import tokensCss from '@/design/tokens.css?raw'
import { ThemeProvider } from '@/design/theme'
import { i18n, initI18n } from '@/i18n'
import { contrastLabel, contrastRatio, TOKENS } from './ShowAndTellReference'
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

// The gallery renders twelve themed frames and every component: give each test room on a slow machine.
describe('UiGallery', { timeout: 20_000 }, () => {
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

  it('shows Hebrew initials, every size and tint, and the ink variant', () => {
    renderGallery()
    expect(screen.getAllByText('יכ').length).toBeGreaterThan(0)
    const avatars = document.querySelectorAll('[data-slot="avatar"]')
    for (const size of ['size-5', 'size-[38px]', 'size-11', 'size-[76px]']) {
      expect([...avatars].some((el) => el.classList.contains(size)), size).toBe(true)
    }
    for (const tint of ['bg-tint-butter', 'bg-tint-sky', 'bg-tint-mint', 'bg-tint-blush', 'bg-ink']) {
      expect([...avatars].some((el) => el.classList.contains(tint)), tint).toBe(true)
    }
  })

  it('shows the prompt bubble in light and dark, LTR and RTL, at phone and desktop width', () => {
    renderGallery()
    const frames = [...document.querySelectorAll<HTMLElement>('[data-frame]')]
    const post = frames.filter((f) => f.dataset.frame!.endsWith('phone') || f.dataset.frame!.endsWith('desktop'))
    expect(new Set(post.map((f) => f.dataset.frame))).toEqual(
      new Set(
        ['light', 'dark'].flatMap((t) => ['ltr', 'rtl'].flatMap((d) => [`${t}-${d}-phone`, `${t}-${d}-desktop`])),
      ),
    )
    for (const frame of frames) {
      const rtl = frame.dir === 'rtl'
      expect(frame.classList.contains('dark')).toBe(frame.dataset.frame!.startsWith('dark'))
      const copy = within(frame).queryAllByRole('button', { name: rtl ? 'העתקת הפרומפט' : 'Copy prompt' })
      if (frame.querySelector('[data-slot="prompt-bubble"]')) {
        expect(copy).toHaveLength(1)
        // A white pill on the vermilion bubble, so the control has a visible edge (not brand on brand).
        expect(copy[0]!.querySelector('[data-slot="copy-pill"]')).toHaveClass('bg-brand-foreground')
        // The prompt text is LTR even in an RTL frame; the bubble follows the frame.
        expect(frame.querySelector('[data-slot="prompt-bubble"] p')).toHaveAttribute('dir', 'ltr')
        expect(frame.querySelector('[data-slot="prompt-bubble"]')).not.toHaveAttribute('dir')
        expect(frame.querySelector('[data-slot="output-bubble"]')).not.toBeNull()
        expect(frame.querySelector('[data-slot="repo-card"]')).not.toBeNull()
        const repoName = within(frame).getByText('maya-rosen/habit-heatmap')
        expect(repoName).toHaveAttribute('dir', 'ltr')
        expect(repoName).toHaveClass('font-mono')
      }
    }
  })

  it('shows a Live tiles row of 136 x 68 tiles that scrolls sideways', () => {
    renderGallery()
    const tiles = document.querySelectorAll('[data-slot="live-tile"]')
    expect(tiles.length).toBeGreaterThanOrEqual(4)
    for (const tile of tiles) expect(tile).toHaveClass('h-[68px]', 'w-[136px]', 'rounded-tile')
    expect(tiles[0]!.parentElement).toHaveClass('overflow-x-auto')
  })

  it('every token swatch has a contrast label, and the values match src/design/tokens.css', () => {
    renderGallery()
    for (const row of TOKENS) {
      expect(screen.getAllByText(`--${row.key}`).length).toBeGreaterThan(0)
      for (const check of row.on ?? []) {
        for (const theme of ['light', 'dark'] as const) {
          expect(screen.getAllByText(contrastLabel(row, check, theme)).length).toBeGreaterThan(0)
        }
      }
    }
    const block = (selector: string) => {
      const start = tokensCss.indexOf(`${selector} {`)
      return tokensCss.slice(start, tokensCss.indexOf('}', start))
    }
    // A token's colour in one theme: its #hex in that theme's block, else the stylesheet's (an unchanged or aliased
    // token, e.g. `--focus: var(--ink)`), following one `var(--other)` indirection within the theme.
    const resolve = (themeBlock: string, key: string): string | undefined => {
      const find = (css: string) => new RegExp(String.raw`--${key}:\s*(#[0-9a-fA-F]{6}|var\(--([a-z-]+)\))`).exec(css)
      const m = find(themeBlock) ?? find(tokensCss)
      if (!m) return undefined
      return m[2] ? resolve(themeBlock, m[2]) : m[1]!.toLowerCase()
    }
    const light = block(':root')
    const dark = block('.dark')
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
