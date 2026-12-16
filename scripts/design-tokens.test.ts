// Lives in scripts/ (node project) because vitest's web project serves every .css import, even ?raw, as an empty string.
// Guards the real tokens.css and fonts.css against SPEC §7.1-§7.3: the token set, the exact values, WCAG contrast of every
// pair §7.1 lists (both themes), the type scale, the radii and the font files (Community look, docs/design/COMMUNITY-LOOK.md).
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
    '--page': '#f7f8fa', '--bg': '#ffffff', '--panel': '#ffffff', '--surface': '#f7f8fa', '--ink': '#212121', '--muted': '#5b7083',
    '--line': '#ebeef0', '--brand-mark': '#7c3aed', '--line-strong': '#d9dee3', '--brand': '#7c3aed', '--brand-foreground': '#ffffff',
    '--brand-text': '#7c3aed', '--brand-soft': '#f5f3ff', '--unread': '#f5f3ff', '--success': '#1e7b4a', '--focus': '#7c3aed',
    '--danger': '#b3261e', '--like': '#7c3aed', '--nav-on': '#7c3aed', '--brand-line': '#ddd6fe',
    '--card-shadow': '0 2px 12px rgb(113 128 150 / 0.1)',
  } // prettier-ignore
  const darkValues: Tokens = {
    '--page': '#121216', '--bg': '#1c1c22', '--panel': '#1c1c22', '--surface': '#24242c', '--ink': '#ededf0', '--muted': '#a2a9b8',
    '--line': '#2e2e38', '--brand-mark': '#a78bfa', '--line-strong': '#3a3a46', '--brand': '#7c3aed', '--brand-foreground': '#ffffff',
    '--brand-text': '#a78bfa', '--brand-soft': '#2a2340', '--unread': '#2a2340', '--success': '#4cc38a', '--focus': '#a78bfa',
    '--danger': '#ff8a80', '--like': '#a78bfa', '--nav-on': '#a78bfa', '--brand-line': '#453a70',
    '--card-shadow': '0 2px 12px rgb(0 0 0 / 0.35)',
  } // prettier-ignore
  it('has the exact light values on :root', () => {
    for (const [token, value] of Object.entries(lightValues)) expect(light[token], token).toBe(value)
  })
  it('has the exact dark values on .dark', () => {
    for (const [token, value] of Object.entries(darkValues)) expect(dark[token], token).toBe(value)
  })
  it('has a .light scope that re-resolves every token, so a light frame stays light inside a dark page', () => {
    // The light values and the aliases (--nav-on: var(--brand-text), --background: var(--bg)) are declared on .light too.
    expect(Object.keys(block(':root, .light'))).toContain('--bg')
    expect(Object.keys(block(':root, .light'))).toContain('--page')
    expect(block(':root, .light, .dark')['--nav-on']).toBe('var(--brand-text)')
    // .dark utilities must not apply inside .light (nested scopes: the nearest one wins).
    expect(indexCss).toContain('@custom-variant dark (&:is(.dark *):not(.light *));')
  })
  it('defines the post container breakpoint (@post:) at 33.75rem, below the 1024-1279 px desktop feed column', () => {
    expect(indexCss).toMatch(/@theme\s*\{\s*--container-post:\s*33\.75rem;\s*\}/)
  })
  it('aliases like and nav-on to brand-text, and unread to brand-soft, in both themes', () => {
    for (const t of [light, dark]) {
      expect(t['--like']).toBe(t['--brand-text'])
      expect(t['--nav-on']).toBe(t['--brand-text'])
      expect(t['--unread']).toBe(t['--brand-soft'])
    }
  })
  it('is violet everywhere it is an accent: brand, brand-text and focus are one hue family, never vermilion', () => {
    for (const t of [light, dark]) for (const token of ['--brand', '--brand-text', '--focus', '--brand-soft']) expect(t[token], token).not.toMatch(/#cc3d18|#ff7a52|#fef4f0/)
  })
  it('puts the tab-bar shadow on the same colour as the card shadow, upward', () => {
    expect(light['--tabbar-shadow']).toBe('0 -2px 12px rgb(113 128 150 / 0.1)')
    expect(dark['--tabbar-shadow']).toBe('0 -2px 12px rgb(0 0 0 / 0.35)')
    expect(tokensCss).toContain('--shadow-card: var(--card-shadow);')
    expect(tokensCss).toContain('--shadow-tabbar: var(--tabbar-shadow);')
  })
  it('has the four tints, deeper in dark', () => {
    const tints = {
      '--tint-butter': ['#fbedc4', '#4a3f1c'], '--tint-sky': ['#dcebfb', '#1e3550'],
      '--tint-mint': ['#d9f2e3', '#1d3f30'], '--tint-blush': ['#fadfd8', '#4d2b24'],
    } // prettier-ignore
    for (const [token, [onLight, onDark]] of Object.entries(tints)) {
      expect(light[token], token).toBe(onLight)
      expect(dark[token], token).toBe(onDark)
    }
  })
  it('drops the Pit Board tokens', () => {
    for (const token of ['signal', 'signal-foreground', 'plate', 'plate-foreground'].map((name) => `--${name}`)) {
      expect(token in light || token in dark, token).toBe(false)
    }
  })
  it('maps shadcn onto the tokens: violet primary, surface secondary/accent, line-strong inputs', () => {
    const mapping = /:root,\s*\.light,\s*\.dark\s*\{([^}]*)\}/.exec(tokensCss)?.[1] ?? ''
    for (const line of [
      '--primary: var(--brand)', '--primary-foreground: var(--brand-foreground)', '--secondary: var(--surface)',
      '--accent: var(--surface)', '--border: var(--line)', '--input: var(--line-strong)', '--ring: var(--focus)',
      '--destructive: var(--danger)', '--muted-foreground: var(--muted)', '--background: var(--bg)', '--foreground: var(--ink)',
    ]) expect(mapping, line).toContain(line) // prettier-ignore
  })
  it('exposes a Tailwind colour for every token', () => {
    for (const name of ['page', 'brand-soft', 'brand-mark', 'brand', 'brand-foreground', 'brand-text', 'ink', 'muted', 'bg', 'panel', 'surface', 'line',
      'line-strong', 'brand-line', 'on-tint', 'like', 'nav-on', 'unread', 'success', 'danger', 'focus', 'tint-butter', 'tint-sky', 'tint-mint', 'tint-blush']) { // prettier-ignore
      expect(tokensCss, name).toContain(`--color-${name}: var(--${name});`)
    }
  })
})

describe('contrast of every pair SPEC §7.1 lists (WCAG 2.2 AA)', () => {
  // [foreground token, background token, minimum ratio, where it is used]. 4.5 for text, 3 for non-text marks.
  const pairs: Array<[string, string, number, string]> = [
    ['--ink', '--bg', 4.5, 'body text, and the prompt text on its inner panel'],
    ['--ink', '--panel', 4.5, 'bars and sheets'],
    ['--ink', '--surface', 4.5, 'output bubble, cards, dialogs in dark'],
    ['--ink', '--unread', 4.5, 'unread alert row'],
    ['--ink', '--page', 4.5, 'text on the page behind the cards'],
    ['--ink', '--brand-soft', 4.5, 'active desktop nav row'],
    ['--muted', '--bg', 4.5, 'secondary text'],
    ['--muted', '--panel', 4.5, 'inactive nav'],
    ['--muted', '--surface', 4.5, 'secondary text on cards'],
    ['--muted', '--unread', 4.5, 'secondary text in an unread row'],
    ['--muted', '--page', 4.5, 'inactive tab-bar items and secondary text on the page'],
    ['--muted', '--brand-soft', 4.5, 'secondary text on --brand-soft'],
    ['--brand-text', '--unread', 4.5, 'accent text in an unread row'],
    ['--brand-text', '--brand-soft', 4.5, 'active desktop nav row'],
    ['--brand-text', '--page', 4.5, 'violet text or an icon on the page'],
    ['--brand-foreground', '--brand', 4.5, 'prompt bubble, Post, New post, unread badge'],
    ['--brand-text', '--bg', 4.5, 'liked heart, text buttons, links'],
    ['--brand-text', '--surface', 4.5, 'text button on a card or a dark dialog'],
    ['--bg', '--ink', 4.5, 'the current filter chip and a pressed type chip'],
    ['--on-tint', '--tint-butter', 4.5, 'initials and tile text on a tint'],
    ['--on-tint', '--tint-sky', 4.5, 'initials and tile text on a tint'],
    ['--on-tint', '--tint-mint', 4.5, 'initials and tile text on a tint'],
    ['--on-tint', '--tint-blush', 4.5, 'initials and tile text on a tint'],
    ['--brand', '--brand-foreground', 4.5, 'violet text on the white Copy pill'],
    ['--danger', '--bg', 4.5, 'errors and destructive actions'],
    ['--danger', '--surface', 4.5, 'destructive action in a dark dialog'],
    ['--danger', '--page', 4.5, 'errors on the page'],
    ['--success', '--bg', 4.5, 'live site found'],
    ['--success', '--surface', 4.5, 'live site found on a card'],
    // Non-text marks (WCAG 1.4.11): 3:1.
    // --brand-mark is the violet for non-text marks (light #7C3AED, dark = --brand-text): the active tab underline,
    // the Live ring, the checked Switch, the unread dot. --brand itself is a fill that carries white text.
    ['--brand-mark', '--page', 3, 'Live ring and active tab underline on the page'],
    ['--brand-mark', '--bg', 3, 'active tab underline, checked switch, unread dot on a card'],
    ['--brand-mark', '--surface', 3, 'marks on a card inside area'],
    ['--brand-mark', '--brand-soft', 3, 'unread dot on an unread row, marks on the active nav row'],
    ['--brand-mark', '--unread', 3, 'unread dot on an unread row'],
    ['--bg', '--brand-mark', 3, 'checked switch thumb on the violet track'],
    ['--focus', '--bg', 3, 'focus ring'],
    ['--focus', '--surface', 3, 'focus ring on a card'],
    ['--focus', '--page', 3, 'focus ring on the page'],
    ['--focus', '--brand-soft', 3, 'focus ring on the active nav row'],
  ] // prettier-ignore

  for (const [themeName, tokens] of [['light', light], ['dark', dark]] as const) {
    describe(themeName, () => {
      it.each(pairs)('%s on %s is at least %s:1 (%s)', (fg, bg, min) => {
        const ratio = contrast(tokens[fg] as string, tokens[bg] as string)
        expect(ratio, `${fg} ${tokens[fg]} on ${bg} ${tokens[bg]} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min)
      })
    })
  }

  it('--brand-mark is #7c3aed in light and the --brand-text violet in dark; --brand stays #7c3aed in both (white text on it is 5.7:1)', () => {
    expect(light['--brand-mark']).toBe('#7c3aed')
    expect(dark['--brand-mark']).toBe(dark['--brand-text'])
    expect(dark['--brand-mark']).toBe('#a78bfa')
    expect(light['--brand']).toBe('#7c3aed')
    expect(dark['--brand']).toBe('#7c3aed')
    expect(tokensCss).toContain('--color-brand-mark: var(--brand-mark);')
    // The reason for the token: dark --brand itself is under 3:1 on the dark card and unread row.
    expect(contrast(dark['--brand'] as string, dark['--unread'] as string)).toBeLessThan(3)
  })

  it.each(['--tint-butter', '--tint-sky', '--tint-mint', '--tint-blush'])(
    '--on-tint on %s is above 12.7:1 in light and 8.9 to 10.7:1 in dark (SPEC §7.1)',
    (tint) => {
      expect(contrast(light['--on-tint'] as string, light[tint] as string)).toBeGreaterThanOrEqual(12.7)
      const ratio = contrast(dark['--on-tint'] as string, dark[tint] as string)
      expect(Math.round(ratio * 10) / 10).toBeGreaterThanOrEqual(8.9)
      expect(Math.round(ratio * 10) / 10).toBeLessThanOrEqual(10.7)
    },
  )

  it('reproduces the ratios the spec quotes (SPEC §7.1, computed 2026-12-07)', () => {
    const c = (t: Tokens, fg: string, bg: string) => contrast(t[fg] as string, t[bg] as string)
    expect(c(light, '--brand-foreground', '--brand')).toBeCloseTo(5.7, 1)
    expect(c(light, '--brand-text', '--bg')).toBeCloseTo(5.7, 1)
    expect(c(light, '--brand-text', '--brand-soft')).toBeCloseTo(5.2, 1)
    expect(c(light, '--ink', '--bg')).toBeCloseTo(16.1, 1)
    // The prompt text panel: ink on --bg is the text pair, in both themes (dark is --bg #1c1c22, not a white box).
    expect(c(dark, '--ink', '--bg')).toBeGreaterThanOrEqual(14.5)
    expect(c(light, '--ink', '--brand-soft')).toBeCloseTo(14.68, 1)
    expect(c(light, '--muted', '--bg')).toBeCloseTo(5.13, 1)
    expect(c(light, '--muted', '--surface')).toBeCloseTo(4.83, 1)
    expect(c(light, '--muted', '--brand-soft')).toBeCloseTo(4.68, 1)
    expect(c(dark, '--brand-text', '--page')).toBeCloseTo(6.87, 1)
    expect(c(dark, '--brand-text', '--bg')).toBeCloseTo(6.23, 1)
    expect(c(dark, '--muted', '--page')).toBeCloseTo(7.92, 1)
    expect(c(dark, '--muted', '--bg')).toBeCloseTo(7.19, 1)
    expect(c(dark, '--ink', '--page')).toBeCloseTo(15.99, 1)
    expect(c(light, '--danger', '--bg')).toBeCloseTo(6.54, 1)
    // The prompt block (amended 2026-12-08).
    expect(c(dark, '--ink', '--brand-soft')).toBeCloseTo(12.72, 1)
    expect(c(dark, '--brand-text', '--brand-soft')).toBeCloseTo(5.46, 1)
    expect(c(dark, '--muted', '--brand-soft')).toBeCloseTo(6.3, 1)
  })
})

describe('type scale and radii (SPEC §7.2, §7.3)', () => {
  /** [role, size, line height, weight or null (inherits 400)]. `tab`: the phone tab bar's seven labels (MK-spec §6 fallback). */
  const roles: Array<[string, string, string, string | null]> = [
    ['title', '24px', '1.15', '800'], ['heading', '18px', '1.2', '600'], ['body', '16px', '1.5', null],
    ['name', '16px', '1.3', '600'], ['label', '14px', '1.2', '600'], ['meta', '14px', '1.45', null],
    ['small', '12px', '1.35', '500'], ['tab', '11px', '1.35', '500'], ['code', '13px', '1.6', null],
  ] // prettier-ignore
  const declared = (prefix: string) =>
    [...tokensCss.matchAll(new RegExp(`--${prefix}-([a-z0-9-]+?):\\s*([^;]+);`, 'g'))].map((m) => [m[1] as string, m[2] as string] as const)

  it('defines exactly the §7.2 type roles, with their size, line height and weight', () => {
    const stock = /^(xs|sm|base|lg|[23]?xl)$/
    const names = declared('text').map(([n]) => n).filter((n) => !n.includes('--') && !stock.test(n))
    expect(names.sort()).toEqual(roles.map(([role]) => role).sort())
    for (const [role, size, lineHeight, weight] of roles) {
      expect(tokensCss, role).toContain(`--text-${role}: ${size};`)
      expect(tokensCss, role).toContain(`--text-${role}--line-height: ${lineHeight};`)
      if (weight) expect(tokensCss, role).toContain(`--text-${role}--font-weight: ${weight};`)
    }
    expect(tokensCss).toContain('--text-title--letter-spacing: -0.025em;')
    expect(indexCss).toMatch(/body\s*\{[^}]*@apply text-body;/)
  })
  it("pins Tailwind's stock text sizes onto the roles, so no other size appears", () => {
    for (const [stock, role] of [['xs', 'small'], ['sm', 'meta'], ['base', 'body'], ['lg', 'heading'], ['xl', 'title'], ['2xl', 'title'], ['3xl', 'title']]) {
      expect(tokensCss, stock).toContain(`--text-${stock}: var(--text-${role});`)
    }
  })
  it('has three radii only: pill, 16 px card, 12 px panel (stock sizes pinned onto 12 and 16)', () => {
    expect(Object.fromEntries(declared('radius'))).toEqual({
      pill: '9999px', card: '16px', panel: '12px',
      sm: '12px', md: '12px', lg: '12px', xl: '16px', '2xl': '16px', '3xl': '16px', '4xl': '16px',
    }) // prettier-ignore
    expect(block(':root, .light, .dark')['--radius']).toBe('12px')
  })
  it('no source file still uses a removed radius or type role (Tailwind would silently drop the class)', () => {
    const removed =
      /\brounded(?:-[a-z]{1,2})?-(?:bubble|tile|input|cover|tail)\b|--radius-(?:bubble|tile|input|cover|tail)\b|\btext-(?:wordmark|page-title|profile-name|screen-title|button|tab-label)\b|\btext-\[[\d.]+px\]|\brounded(?:-[a-z]{1,2})?-\[(?!inherit\])|\brounded(?:-[a-z]{1,2})?-xs\b|\btext-[4-9]xl\b/
    for (const sample of ['rounded-[1px]', 'rounded-t-[calc(var(--radius)-5px)]', 'rounded-xs', 'rounded-ss-xs', 'text-4xl', 'text-9xl']) {
      expect(removed.test(sample), sample).toBe(true)
    }
    for (const sample of ['rounded-[inherit]', 'rounded-panel', 'text-3xl']) expect(removed.test(sample), sample).toBe(false)
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? files(path) : /(?<!\.test)\.(tsx?|css)$/.test(path) ? [path] : []
      })
    const found = files(fileURLToPath(new URL('../src', import.meta.url))).filter((path) => removed.test(readFileSync(path, 'utf8')))
    expect(found).toEqual([])
  })
  it('has no Pit Board radius aliases left (MR.2 migrated every use; --radius-card is the Community look 16 px card)', () => {
    expect(tokensCss).not.toMatch(/--radius-(?:control|plate)\b/)
  })
  it('has the ink-on-tint text colour and the one dialog shadow', () => {
    expect(light['--on-tint']).toBe('#212121')
    expect(dark['--on-tint']).toBe('#ededf0')
    expect(tokensCss).toContain('--color-on-tint: var(--on-tint);')
    expect(tokensCss).toContain('--shadow-dialog: var(--dialog-shadow);')
    expect(light['--dialog-shadow']).toBeDefined()
    expect(dark['--dialog-shadow']).toBeDefined()
  })
  it('has no floating New post button tokens any more (Community look: five tabs, no floating button)', () => {
    expect(tokensCss).not.toMatch(/--(?:color-)?fab\b|--fab-|--shadow-fab/)
    expect(indexCss).not.toMatch(/--fab-/)
    expect(light['--fab-shadow']).toBeUndefined()
    expect(dark['--fab-shadow']).toBeUndefined()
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
  it('index.html sets the browser theme-color: white in light, the dark page colour in dark', () => {
    expect(indexHtml).toMatch(/<meta name="theme-color" content="#ffffff" media="\(prefers-color-scheme: light\)"/i)
    expect(indexHtml).toMatch(/<meta name="theme-color" content="#121216" media="\(prefers-color-scheme: dark\)"/i)
    // The browser bar matches the dark page, #121216 (§6.13); light stays white, the colour of the top bar.
    expect(light['--bg']).toBe('#ffffff')
    expect(dark['--page']).toBe('#121216')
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
