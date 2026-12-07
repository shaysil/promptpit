// Lives in scripts/ (node project) because vitest's web project serves every .css import, even ?raw, as an empty string.
// Guards the real tokens.css and fonts.css against SPEC §7.1-§7.3: the token set, the exact values, WCAG contrast of every
// pair §7.1 lists (both themes), the type scale, the radii and the font files.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REMOVED_COLOUR_TOKEN } from '../shared/design/removed-tokens.ts'

const read = (relative: string): string => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')
const indexHtml = read('index.html')
const fontsCss = read('src/design/fonts.css')
const tokensCss = read('src/design/tokens.css')
const indexCss = read('src/index.css')

type Tokens = Record<string, string>

/** Declarations of one top-level `selector { ... }` block (the selector alone on its line, not nested in @media). */
function block(selector: ':root, .light' | '.dark' | ':root, .light, .dark'): Tokens {
  const pattern = selector.replace(/\./g, '\\.').replace(/, /g, ',\\s*')
  const match = new RegExp(`(?:^|\\n)${pattern}\\s*\\{([^}]*)\\}`).exec(tokensCss)
  if (!match) throw new Error(`no ${selector} block in tokens.css`)
  const out: Tokens = {}
  for (const decl of (match[1] ?? '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[decl[1] as string] = (decl[2] as string).trim()
  return out
}

/** Every token of a theme: `:root` values, overridden by `.dark` values for the dark theme; `var(--x)` is resolved. */
function theme(name: 'light' | 'dark'): Tokens {
  const merged = name === 'light' ? { ...block(':root, .light'), ...block(':root, .light, .dark') } : { ...block(':root, .light'), ...block(':root, .light, .dark'), ...block('.dark') }
  const resolve = (value: string): string => {
    const ref = /^var\((--[\w-]+)\)$/.exec(value)
    return ref ? resolve(merged[ref[1] as string] ?? `unresolved ${ref[1]}`) : value
  }
  return Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, resolve(v)]))
}

const light = theme('light')
const dark = theme('dark')

function channel(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) throw new Error(`not a 6-digit hex colour: ${hex}`)
  const n = parseInt(m[1] as string, 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}
/** WCAG 2.x contrast ratio of two opaque colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe('colour tokens (SPEC §7.1)', () => {
  const lightValues: Tokens = {
    '--bg': '#ffffff', '--panel': '#ffffff', '--surface': '#f3f5f9', '--ink': '#15171c', '--muted': '#5f6675',
    '--line': '#e6e9ef', '--line-strong': '#d5dae3', '--brand': '#cc3d18', '--brand-foreground': '#ffffff',
    '--brand-text': '#cc3d18', '--unread': '#fef4f0', '--success': '#1e7b4a', '--focus': '#15171c', '--danger': '#b3261e',
  } // prettier-ignore
  const darkValues: Tokens = {
    '--bg': '#111318', '--panel': '#111318', '--surface': '#1b1e26', '--ink': '#f1f2f5', '--muted': '#a2a9b8',
    '--line': '#2a2e39', '--line-strong': '#3a3f4c', '--brand': '#cc3d18', '--brand-foreground': '#ffffff',
    '--brand-text': '#ff7a52', '--unread': '#2a1c18', '--success': '#4cc38a', '--focus': '#f1f2f5', '--danger': '#ff8a80',
  } // prettier-ignore
  it('has the exact light values on :root', () => {
    for (const [token, value] of Object.entries(lightValues)) expect(light[token], token).toBe(value)
  })
  it('has the exact dark values on .dark', () => {
    for (const [token, value] of Object.entries(darkValues)) expect(dark[token], token).toBe(value)
  })
  it('has a .light scope that re-resolves every token, so a light frame stays light inside a dark page', () => {
    // The light values and the aliases (--focus: var(--ink), --background: var(--bg)) are declared on .light too.
    expect(Object.keys(block(':root, .light'))).toContain('--bg')
    expect(block(':root, .light, .dark')['--focus']).toBe('var(--ink)')
    // .dark utilities must not apply inside .light (nested scopes: the nearest one wins).
    expect(indexCss).toContain('@custom-variant dark (&:is(.dark *):not(.light *));')
  })
  it('defines the post container breakpoint (@post:) at 33.75rem, below the 1024-1279 px desktop feed column', () => {
    expect(indexCss).toMatch(/@theme\s*\{\s*--container-post:\s*33\.75rem;\s*\}/)
  })
  it('aliases like, nav-on and focus to brand-text, ink and ink in both themes', () => {
    for (const t of [light, dark]) {
      expect(t['--like']).toBe(t['--brand-text'])
      expect(t['--nav-on']).toBe(t['--ink'])
      expect(t['--focus']).toBe(t['--ink'])
    }
  })
  it('has the four tints, identical in both themes', () => {
    const tints = { '--tint-butter': '#fbedc4', '--tint-sky': '#dcebfb', '--tint-mint': '#d9f2e3', '--tint-blush': '#fadfd8' }
    for (const [token, value] of Object.entries(tints)) {
      expect(light[token], token).toBe(value)
      expect(dark[token], token).toBe(value)
    }
  })
  it('drops the Pit Board tokens', () => {
    for (const token of ['signal', 'signal-foreground', 'plate', 'plate-foreground'].map((name) => `--${name}`)) {
      expect(token in light || token in dark, token).toBe(false)
    }
  })
  it('maps shadcn onto the tokens: ink primary, surface secondary/accent, line-strong inputs', () => {
    const mapping = /:root,\s*\.light,\s*\.dark\s*\{([^}]*)\}/.exec(tokensCss)?.[1] ?? ''
    for (const line of [
      '--primary: var(--ink)', '--primary-foreground: var(--bg)', '--secondary: var(--surface)',
      '--accent: var(--surface)', '--border: var(--line)', '--input: var(--line-strong)', '--ring: var(--focus)',
      '--destructive: var(--danger)', '--muted-foreground: var(--muted)', '--background: var(--bg)', '--foreground: var(--ink)',
    ]) expect(mapping, line).toContain(line) // prettier-ignore
  })
  it('exposes a Tailwind colour for every token', () => {
    for (const name of ['brand', 'brand-foreground', 'brand-text', 'ink', 'muted', 'bg', 'panel', 'surface', 'line',
      'line-strong', 'like', 'nav-on', 'unread', 'success', 'danger', 'focus', 'tint-butter', 'tint-sky', 'tint-mint', 'tint-blush']) { // prettier-ignore
      expect(tokensCss, name).toContain(`--color-${name}: var(--${name});`)
    }
  })
})

describe('contrast of every pair SPEC §7.1 lists (WCAG 2.2 AA)', () => {
  // [foreground token, background token, minimum ratio, where it is used]. 4.5 for text, 3 for non-text marks.
  const pairs: Array<[string, string, number, string]> = [
    ['--ink', '--bg', 4.5, 'body text'],
    ['--ink', '--panel', 4.5, 'bars and sheets'],
    ['--ink', '--surface', 4.5, 'output bubble, cards, dialogs in dark'],
    ['--ink', '--unread', 4.5, 'unread alert row'],
    ['--muted', '--bg', 4.5, 'secondary text'],
    ['--muted', '--panel', 4.5, 'inactive nav'],
    ['--muted', '--surface', 4.5, 'secondary text on cards'],
    ['--muted', '--unread', 4.5, 'secondary text in an unread row'],
    ['--brand-text', '--unread', 4.5, 'accent text in an unread row'],
    ['--brand-foreground', '--brand', 4.5, 'prompt bubble, Post, New post, unread badge'],
    ['--brand-text', '--bg', 4.5, 'liked heart, text buttons, links'],
    ['--brand-text', '--surface', 4.5, 'text button on a card or a dark dialog'],
    ['--danger', '--bg', 4.5, 'errors and destructive actions'],
    ['--danger', '--surface', 4.5, 'destructive action in a dark dialog'],
    ['--success', '--bg', 4.5, 'live site found'],
    ['--success', '--surface', 4.5, 'live site found on a card'],
    // Non-text marks (WCAG 1.4.11): 3:1.
    ['--brand', '--bg', 3, 'unread dot on the page'],
    ['--brand', '--unread', 3, 'unread dot on an unread row'],
    ['--focus', '--bg', 3, 'focus ring'],
    ['--focus', '--surface', 3, 'focus ring on a card'],
  ] // prettier-ignore

  for (const [themeName, tokens] of [['light', light], ['dark', dark]] as const) {
    describe(themeName, () => {
      it.each(pairs)('%s on %s is at least %s:1 (%s)', (fg, bg, min) => {
        const ratio = contrast(tokens[fg] as string, tokens[bg] as string)
        expect(ratio, `${fg} ${tokens[fg]} on ${bg} ${tokens[bg]} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min)
      })
    })
  }

  it.each(['--tint-butter', '--tint-sky', '--tint-mint', '--tint-blush'])(
    'text on %s is #15171c in both themes and is above 14:1 (initials on a tint, SPEC §7.1)',
    (tint) => {
      for (const tokens of [light, dark]) expect(contrast('#15171c', tokens[tint] as string)).toBeGreaterThanOrEqual(14)
    },
  )

  it('reproduces the ratios the spec quotes', () => {
    expect(contrast(light['--brand-foreground'] as string, light['--brand'] as string)).toBeCloseTo(4.94, 1)
    expect(contrast(light['--muted'] as string, light['--bg'] as string)).toBeCloseTo(5.76, 1)
    expect(contrast(light['--danger'] as string, light['--bg'] as string)).toBeCloseTo(6.54, 1)
    expect(contrast(dark['--muted'] as string, dark['--bg'] as string)).toBeCloseTo(7.88, 1)
    expect(contrast(dark['--brand-text'] as string, dark['--bg'] as string)).toBeCloseTo(7.22, 1)
    expect(contrast(dark['--danger'] as string, dark['--bg'] as string)).toBeCloseTo(8.14, 1)
    expect(contrast(dark['--success'] as string, dark['--bg'] as string)).toBeCloseTo(8.39, 1)
    expect(contrast(dark['--brand-text'] as string, dark['--unread'] as string)).toBeCloseTo(6.38, 1)
    expect(contrast(light['--brand-text'] as string, light['--unread'] as string)).toBeCloseTo(4.57, 1)
    expect(contrast(light['--muted'] as string, light['--unread'] as string)).toBeCloseTo(5.33, 1)
  })
})

describe('type scale and radii (SPEC §7.2, §7.3)', () => {
  it('pins the type scale tokens', () => {
    for (const decl of [
      '--text-wordmark: 23px', '--text-page-title: 26px', '--text-profile-name: 23px', '--text-screen-title: 17px',
      '--text-name: 15.5px', '--text-button: 14.5px', '--text-small: 13.5px', '--text-meta: 12.5px', '--text-tab-label: 11.5px',
      '--text-code: 13px',
    ]) expect(tokensCss, decl).toContain(decl) // prettier-ignore
    expect(block(':root, .light')['--text-body']).toBe('15px')
    // The wordmark and page title are 800 at -0.025em, the profile name 700 at -0.015em (SPEC §7.2).
    for (const [role, weight, spacing] of [['wordmark', '800', '-0.025em'], ['page-title', '800', '-0.025em'], ['profile-name', '700', '-0.015em']]) {
      expect(tokensCss, role).toContain(`--text-${role}--font-weight: ${weight};`)
      expect(tokensCss, role).toContain(`--text-${role}--letter-spacing: ${spacing};`)
    } // prettier-ignore
    expect(tokensCss).toMatch(/@media \(min-width: 1024px\)\s*\{\s*:root\s*\{\s*--text-body:\s*16px/)
  })
  it('pins the radii: pill, 20 bubbles and cards, 18 tiles, 14 inputs, a 12-16 cover', () => {
    for (const decl of ['--radius-pill: 9999px', '--radius-bubble: 20px', '--radius-tile: 18px', '--radius-input: 14px', '--radius-tail: 6px']) {
      expect(tokensCss, decl).toContain(decl)
    }
    const cover = /--radius-cover:\s*(\d+)px/.exec(tokensCss)
    expect(Number(cover?.[1])).toBeGreaterThanOrEqual(12)
    expect(Number(cover?.[1])).toBeLessThanOrEqual(16)
  })
  it('has no Pit Board radius aliases left (MR.2 migrated every use)', () => {
    expect(tokensCss).not.toMatch(/--radius-(?:control|card|plate)\b/)
  })
  it('has the ink-on-tint text colour and the one dialog shadow', () => {
    expect(light['--on-tint']).toBe('#15171c')
    expect(dark['--on-tint']).toBe('#15171c')
    expect(tokensCss).toContain('--color-on-tint: var(--on-tint);')
    expect(tokensCss).toContain('--shadow-dialog: var(--dialog-shadow);')
    expect(light['--dialog-shadow']).toBeDefined()
    expect(dark['--dialog-shadow']).toBeDefined()
  })
  it('has the floating New post shadow: the accent at 35% in light, black at 50% in dark (§7.3)', () => {
    expect(tokensCss).toContain('--shadow-fab: var(--fab-shadow);')
    expect(light['--fab-shadow']).toBe('0 8px 20px rgb(204 61 24 / 0.35)')
    expect(dark['--fab-shadow']).toBe('0 8px 20px rgb(0 0 0 / 0.5)')
  })
  it('uses Rubik for text and DM Mono (then Rubik for Hebrew) for code, with no width-axis utilities', () => {
    expect(tokensCss).toMatch(/--font-sans:\s*'Rubik Variable',\s*system-ui/)
    expect(tokensCss).toMatch(/--font-mono:\s*'DM Mono',\s*'Rubik Variable'/)
    expect(tokensCss).not.toMatch(/wdth/)
  })
})

describe('fonts.css (SPEC §7.2)', () => {
  const urls = [...fontsCss.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1] as string)
  it('loads only the Latin and Hebrew subsets of Rubik and the Latin 400 and 500 files of DM Mono', () => {
    expect(urls.sort()).toEqual([
      '@fontsource-variable/rubik/files/rubik-hebrew-wght-normal.woff2',
      '@fontsource-variable/rubik/files/rubik-latin-wght-normal.woff2',
      '@fontsource/dm-mono/files/dm-mono-latin-400-normal.woff2',
      '@fontsource/dm-mono/files/dm-mono-latin-500-normal.woff2',
    ])
    for (const url of urls) expect(url).toMatch(/-(latin|hebrew)-/)
  })
  it('declares the families, a 300-900 weight range for Rubik, 400 and 500 for DM Mono, and font-display swap', () => {
    expect(fontsCss).toContain("font-family: 'Rubik Variable'")
    expect(fontsCss).toContain("font-family: 'DM Mono'")
    expect(fontsCss).toContain('font-weight: 300 900')
    expect(fontsCss).toMatch(/font-weight: 400;/)
    expect(fontsCss).toMatch(/font-weight: 500;/)
    expect(fontsCss.match(/font-display: swap/g)).toHaveLength(4)
  })
  it('names no removed family', () => {
    expect(fontsCss).not.toMatch(/archivo|heebo|red hat/i)
  })
})

describe('theme colour (SPEC §6.13)', () => {
  it('index.html sets the browser theme-color to the page background, light and dark', () => {
    expect(indexHtml).toMatch(/<meta name="theme-color" content="#ffffff" media="\(prefers-color-scheme: light\)"/i)
    expect(indexHtml).toMatch(/<meta name="theme-color" content="#111318" media="\(prefers-color-scheme: dark\)"/i)
    expect(light['--bg']).toBe('#ffffff')
    expect(dark['--bg']).toBe('#111318')
  })
})

describe('stylesheets', () => {
  function cssFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? cssFiles(path) : path.endsWith('.css') ? [path] : []
    })
  }
  /** What a stylesheet still uses of the removed colour tokens, the width axis and the old font families. */
  function removedInStylesheet(css: string): string[] {
    const found = REMOVED_COLOUR_TOKEN.test(css) ? ['removed colour token'] : []
    for (const word of ['wdth', 'Archivo', 'Heebo', 'Red Hat']) if (css.includes(word)) found.push(word)
    return found
  }
  it('no stylesheet still uses the Pit Board tokens, the width axis or the old font families', () => {
    const files = cssFiles(fileURLToPath(new URL('../src', import.meta.url)))
    expect(files.length).toBeGreaterThanOrEqual(3)
    for (const file of files) {
      const found = removedInStylesheet(readFileSync(file, 'utf8'))
      expect(found, `${file}: ${found.join(', ')}`).toEqual([])
    }
  })
  it('the removed-token check does catch a planted --signal, @apply bg-signal and the plate equivalents', () => {
    for (const planted of [
      '--signal: #ffd21f;', '.x { @apply bg-signal; }', '--color-signal: var(--signal);', '--plate-foreground: #fff;',
      '@apply text-plate-foreground', 'wdth 100', 'font-family: Archivo',
    ]) expect(removedInStylesheet(planted), planted).not.toEqual([]) // prettier-ignore
    expect(removedInStylesheet('--radius-plate: 9999px; .x { @apply rounded-plate; }')).toEqual([])
  })
})
