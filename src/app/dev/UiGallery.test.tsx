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
  PostCardReference,
  PostPiecesReference,
  TokenSwatches,
  TOKENS,
} from './CommunityReference'
import { PitReference } from './PitReference'
import UiGallery, { ThemeAndLanguage } from './UiGallery'

beforeAll(async () => {
  await initI18n('en')
  await i18n.loadLanguages('he') // Hebrew loads on demand (src/i18n/index.ts); the gallery shows both languages.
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
    for (const size of ['size-7', 'size-9', 'size-[38px]', 'size-11', 'size-[76px]']) {
      expect(avatars.some((el) => el.classList.contains(size)), size).toBe(true)
    }
    for (const tint of ['bg-tint-butter', 'bg-tint-sky', 'bg-tint-mint', 'bg-tint-blush']) {
      expect(avatars.some((el) => el.classList.contains(tint)), tint).toBe(true)
    }
    expect(avatars.some((el) => el.classList.contains('bg-brand'))).toBe(false)
  })

  it('Pit: every expression, light and dark, LTR and RTL; the badges only on wave-card; decorative and never mirrored; only walk walks', async () => {
    const { container } = render(<PitReference />)
    // The still expressions load on first use (MascotStill.tsx), and until then an empty box holds the place: wait until all 12
    // Pits of the 4 frames are drawn (the walking one is not lazy).
    await waitFor(() => expect(container.querySelectorAll('svg[data-expression] [data-pit="body"]')).toHaveLength(48))
    const frames = [...container.querySelectorAll<HTMLElement>('[data-frame]')]
    expect(frames.map((f) => f.dataset.frame).sort()).toEqual(['dark-ltr', 'dark-rtl', 'light-ltr', 'light-rtl'])
    for (const frame of frames) {
      expect(frame.classList.contains('dark')).toBe(frame.dataset.frame!.startsWith('dark'))
      const pits = [...frame.querySelectorAll('svg[data-expression]')]
      for (const pit of pits) expect(pit).toHaveAttribute('aria-hidden', 'true')
      // The four sizes of wave-card, then one of each of the eight expressions.
      const sizes = frame.querySelector('[data-row="sizes"]')!
      expect(sizes.querySelectorAll('svg[data-expression="wave-card"]')).toHaveLength(4)
      // Badges at 300 and 200 px with extras; none without them or at 150 px.
      expect(sizes.querySelectorAll('[data-pit="extras"]')).toHaveLength(2)
      const row = frame.querySelector('[data-row="expressions"]')!
      expect([...row.querySelectorAll('svg[data-expression]')].map((p) => p.getAttribute('data-expression'))).toEqual([
        'wave-card',
        'wave',
        'rest',
        'offline',
        'error',
        'lost',
        'thinking',
        'walk',
      ])
      expect(pits).toHaveLength(12)
      // The extras of rest, offline, lost and thinking are part of them; wave-card shows no badges at this size.
      expect(row.querySelectorAll('[data-pit="extras"]')).toHaveLength(4)
      // Only `walk` is animated (MASCOT.md §5): one walking Pit in the row, and none in the size row.
      expect(row.querySelectorAll('svg.pit-walk')).toHaveLength(1)
      expect(sizes.querySelectorAll('svg.pit-walk')).toHaveLength(0)
    }
  })

  it('Post pieces: light and dark, LTR and RTL, at phone and desktop width, each in its own language', () => {
    const { container } = render(
      <MemoryRouter>
        <PostPiecesReference />
      </MemoryRouter>,
    )
    const frames = [...container.querySelectorAll<HTMLElement>('[data-frame]')]
    expect(new Set(frames.map((f) => f.dataset.frame))).toEqual(
      new Set(['light', 'dark'].flatMap((t) => ['ltr', 'rtl'].flatMap((d) => [`${t}-${d}-phone`, `${t}-${d}-desktop`]))),
    )
    for (const frame of frames) {
      for (const slot of ['prompt-block', 'output-block', 'repo-card']) {
        expect(frame.querySelector(`[data-slot="${slot}"]`), slot).not.toBeNull()
      }
      expect(within(frame).getByRole('group', { name: frame.dir === 'rtl' ? 'פרומפט' : 'Prompt' })).toBeInTheDocument()
      for (const block of frame.querySelectorAll('[data-slot="prompt-block"]')) {
        expect(block.querySelector('p')).toHaveAttribute('dir', 'ltr')
      }
    }
  })

  it('Post card: every state in light and dark, LTR and RTL', () => {
    const { container } = render(
      <MemoryRouter>
        <PostCardReference />
      </MemoryRouter>,
    )
    const frames = [...container.querySelectorAll<HTMLElement>('[data-frame]')]
    expect(frames).toHaveLength(8)
    const phones = frames.filter((frame) => frame.dataset.frame!.endsWith('phone'))
    expect(phones).toHaveLength(4)
    for (const frame of phones) {
      const cards = frame.querySelectorAll('[data-slot="post-card"]')
      expect(cards).toHaveLength(2)
      for (const card of cards) expect(card).toHaveClass('rounded-none', 'border-x-0', 'shadow-none', '-mx-3')
    }
    for (const frame of frames.filter((f) => f.dataset.frame!.endsWith('desktop'))) {
      expect(frame.querySelectorAll('[data-slot="post-card"]')).toHaveLength(4)
      for (const slot of ['prompt-block', 'repo-attachment', 'repo-card', 'counts-row', 'action-bar']) {
        expect(frame.querySelector(`[data-slot="${slot}"]`), slot).not.toBeNull()
      }
      expect(frame.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1)
      expect(frame.querySelectorAll('[data-slot="counts-row"]')).toHaveLength(3)
    }
  })

  it('light frames carry the `light` scope and dark frames `dark`, so a light frame stays light on a dark page', () => {
    document.documentElement.classList.add('dark')
    const { container } = render(
      <MemoryRouter>
        <PostPiecesReference />
      </MemoryRouter>,
    )
    for (const frame of container.querySelectorAll<HTMLElement>('[data-frame]')) {
      const dark = frame.dataset.frame!.startsWith('dark')
      expect(frame.classList.contains('dark'), frame.dataset.frame).toBe(dark)
      expect(frame.classList.contains('light'), frame.dataset.frame).toBe(!dark)
    }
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
// 2 to 4 s on the 8 GB development machine and 9 to 17 s under load (measured with CPU burners). They use the 15 s
// project limit (vitest.config.ts); an 8 s limit set here, when the default was 5 s, was below it and failed three tests under load.
describe('UiGallery page', () => {
  it('renders every section without console errors', () => {
    const error = vi.spyOn(console, 'error')
    renderGallery()
    for (const heading of [
      'Color tokens',
      'Fonts and type scale',
      'Buttons',
      'Inputs',
      'Composer pieces',
      'Overlays',
      'Menus and pickers',
      'Underlined tabs and chips',
      'Badges, switch, tooltip, skeleton',
      'Scroll area',
      'Toasts',
      'Avatars',
      'Pit, the mascot',
      'Post pieces: blocks, repo card, likers line',
      'Post card: one form, by type and state',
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

  it('shows the composer pieces: the model combobox suggests, the block fields are labelled', async () => {
    renderGallery()
    const model = screen.getByRole('combobox', { name: 'Model (optional)' })
    await userEvent.click(model)
    expect(await screen.findByRole('option', { name: 'Custom model' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'מודל פנימי' }).querySelector('[dir]')).toHaveAttribute('dir', 'rtl')
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveAttribute('dir', 'ltr')
    // Empty, it follows the page; typed in, the letters decide.
    expect(screen.getByRole('textbox', { name: 'Output (optional)' })).not.toHaveAttribute('dir')
    expect(screen.getByText('Enter a web address that starts with https://')).toBeInTheDocument()
  })

  it('opens the confirm dialog from the gallery', async () => {
    renderGallery()
    await userEvent.click(screen.getByRole('button', { name: 'Confirm (danger)' }))
    expect(await screen.findByRole('dialog', { name: 'Delete this post?' })).toBeInTheDocument()
  })
})
