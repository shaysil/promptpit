// Syntax highlighting for the code viewer (SPEC §6.5.4): the language from the path, and Shiki's HTML on the --panel background.
import { describe, expect, it } from 'vitest'
import tokens from '@/design/tokens.css?raw'
import { CONTRAST_FIXES, HIGHLIGHT_MAX_CHARS, highlight, highlightCode, languageFor } from './highlight'

describe('languageFor', () => {
  it('knows the viewer languages from the file extension', () => {
    expect(languageFor('src/App.tsx')).toBe('tsx')
    expect(languageFor('src/main.ts')).toBe('ts')
    expect(languageFor('vite.config.mts')).toBe('ts')
    expect(languageFor('index.js')).toBe('js')
    expect(languageFor('server.cjs')).toBe('js')
    expect(languageFor('Button.jsx')).toBe('jsx')
    expect(languageFor('package.json')).toBe('json')
    expect(languageFor('styles/app.css')).toBe('css')
    expect(languageFor('index.html')).toBe('html')
    expect(languageFor('README.md')).toBe('md')
    expect(languageFor('docs/Guide.MD')).toBe('md')
    expect(languageFor('main.py')).toBe('py')
    expect(languageFor('scripts/build.sh')).toBe('sh')
    expect(languageFor('.github/workflows/ci.yml')).toBe('yaml')
    expect(languageFor('compose.yaml')).toBe('yaml')
  })

  it('has no language for anything else', () => {
    expect(languageFor('LICENSE')).toBeNull()
    expect(languageFor('.gitignore')).toBeNull()
    expect(languageFor('logo.png')).toBeNull()
    expect(languageFor('src.ts/README')).toBeNull()
  })
})

describe('highlight', () => {
  it('colours a source file, one line element per line, on the --panel background', async () => {
    const html = await highlight('const a: number = 1\nexport { a }\n', 'src/a.ts', 'light')
    expect(html).toMatch(/^<pre class="shiki github-light/)
    expect(html).toContain('background-color:var(--panel)')
    // Keyboard users can scroll a wide block (§10.1).
    expect(html).toMatch(/^<pre [^>]*tabindex="0"/)
    expect(html.match(/class="line"/g)).toHaveLength(2)
    // Tokens are coloured spans, and the code text is escaped, never markup.
    expect(html).toMatch(/<span style="color:#[0-9A-Fa-f]{6}">const<\/span>/)
  })

  it('uses the dark theme in dark mode', async () => {
    const html = await highlight('x = 1\n', 'a.py', 'dark')
    expect(html).toMatch(/^<pre class="shiki github-dark/)
    expect(html).toContain('background-color:var(--panel)')
  })

  it('shows a file with no known language as plain, escaped text', async () => {
    const html = await highlight('<script>alert(1)</script>\nMIT', 'LICENSE', 'light')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&#x3C;script>')
    expect(html.match(/class="line"/g)).toHaveLength(2)
  })

  it('does not colour a very long file (plain text, still one element per line)', async () => {
    const code = 'let x = 1\n'.repeat(Math.ceil(HIGHLIGHT_MAX_CHARS / 10) + 1)
    const html = await highlight(code, 'big.ts', 'light')
    expect(html).not.toMatch(/<span style="color:[^"]+">let<\/span>/)
    expect(html).toContain('let x = 1')
  })
})

describe('highlightCode', () => {
  it('colours code by grammar, one line element per line, and keeps tabs and Hebrew', async () => {
    const html = await highlightCode('function a() {\n\treturn 1 // שלום\n}\n', 'ts', 'light')
    expect(html).toMatch(/^<pre class="shiki github-light/)
    expect(html.match(/class="line"/g)).toHaveLength(3)
    expect(html).toMatch(/<span style="color:#[0-9A-Fa-f]{6}">function<\/span>/)
    expect(html).toContain('\t')
    expect(html).toContain('שלום')
  })

  it('uses the dark theme in dark mode and colours a grammar the viewer has no extension for', async () => {
    const html = await highlightCode('SELECT 1;\n', 'sql', 'dark')
    expect(html).toMatch(/^<pre class="shiki github-dark/)
    expect(html).toMatch(/<span style="color:#[0-9A-Fa-f]{6}">SELECT<\/span>/)
  })

  it('is plain, escaped text with no grammar', async () => {
    const html = await highlightCode('<b>x</b>\n\n', null, 'light')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&#x3C;b>')
    // The last newline ends the last line; the blank line before it stays.
    expect(html.match(/class="line"/g)).toHaveLength(2)
    expect(html).not.toMatch(/<span style="color/)
  })

  it('agrees with highlight() for a path', async () => {
    expect(await highlight('x = 1\n', 'a.py', 'light')).toBe(await highlightCode('x = 1\n', 'py', 'light'))
  })
})

describe('token colours on the panel (§10.1)', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi! + 0.05) / (lo! + 0.05)
  }

  /** `--panel` of a theme block of tokens.css (`.light { ... }`, `.dark { ... }`): the surface the code is drawn on. */
  const panelOf = (theme: 'light' | 'dark') => {
    const block = tokens.slice(tokens.indexOf(`.${theme} {`))
    return /--panel:\s*(#[0-9a-f]{6})/i.exec(block.slice(0, block.indexOf('}')))![1]!
  }
  for (const [theme, load] of [
    ['light', () => import('shiki/themes/github-light.mjs')],
    ['dark', () => import('shiki/themes/github-dark.mjs')],
  ] as const) {
    const panel = panelOf(theme)
    it(`every token colour of the ${theme} theme passes 4.5:1 after the fixes`, async () => {
      const colors = new Set<string>()
      const { default: themeData } = await load()
      const rules = (themeData as { tokenColors?: Array<{ settings?: { foreground?: string; background?: string } }> }).tokenColors ?? []
      // A rule with its own background (an error line, a deleted line) draws on that, not on the panel.
      for (const rule of rules) if (!rule.settings?.background && rule.settings?.foreground && /^#[0-9a-f]{6}$/i.test(rule.settings.foreground)) colors.add(rule.settings.foreground.toLowerCase())
      expect(colors.size).toBeGreaterThan(8)
      const failing = [...colors].map((c) => CONTRAST_FIXES[theme][c] ?? c).filter((c) => contrast(c, panel) < 4.5)
      expect(failing).toEqual([])
    })
  }

  it('writes the fixed colour into the HTML', async () => {
    const html = await highlightCode('# a comment\nx = 1\n', 'py', 'dark')
    expect(html.toLowerCase()).toContain('color:#8b949e')
    expect(html.toLowerCase()).not.toContain('color:#6a737d')
  })
})
