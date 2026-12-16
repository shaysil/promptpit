// Non-text contrast (WCAG 1.4.11, SPEC §10.1): the token pairs that draw a focus ring, a state ring, the unread badge and the
// thought-cloud dots keep 3:1 (text on a fill 4.5:1), in both themes. Read from tokens.css, so a changed token fails here.
import { describe, expect, it } from 'vitest'
import raw from './tokens.css?raw'

const tokens = raw.replace(/\r\n/g, '\n')

/** The `--name: #rrggbb` declarations of the first block that opens with `selector`. */
const block = (selector: string): Record<string, string> => {
  const start = tokens.indexOf(selector)
  const body = tokens.slice(start, tokens.indexOf('\n}', start))
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6}|var\(--[a-z-]+\))/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]))
}
/** A theme with its `var(--other)` aliases followed to the colour. */
const resolve = (values: Record<string, string>) => {
  const colour = (value: string): string => (value.startsWith('var(') ? colour(values[value.slice(6, -1)]!) : value)
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, colour(value)]))
}
const LIGHT = block(':root,\n.light {')
const THEMES = { light: resolve(LIGHT), dark: resolve({ ...LIGHT, ...block('.dark {') }) } as const

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/** [what, drawn with, drawn on, least ratio] */
const PAIRS: Array<[string, string, string, number]> = [
  ['focus ring on the page', 'focus', 'page', 3],
  ['focus ring on a card', 'focus', 'panel', 3],
  ['focus ring on a surface', 'focus', 'surface', 3],
  ['focus ring on the chat bubble', 'focus', 'brand-soft', 3],
  ['the chosen reaction ring on the picker', 'brand-mark', 'panel', 3],
  ['the chosen reaction ring on its own fill', 'brand-mark', 'brand-soft', 3],
  ['the thought-cloud dots on the cloud', 'brand-text', 'brand-soft', 3],
  ['the text of the unread badge on its fill', 'brand-foreground', 'brand', 4.5],
  ['violet text on the chat bubble', 'brand-text', 'brand-soft', 4.5],
]

describe('token pairs for non-text marks', () => {
  for (const [theme, values] of Object.entries(THEMES)) {
    for (const [what, fg, bg, least] of PAIRS) {
      it(`${theme}: ${what} (--${fg} on --${bg}) is at least ${least}:1`, () => {
        expect(values[fg], `--${fg} is a hex colour in ${theme}`).toMatch(/^#[0-9a-f]{6}$/)
        expect(values[bg], `--${bg} is a hex colour in ${theme}`).toMatch(/^#[0-9a-f]{6}$/)
        expect(contrast(values[fg]!, values[bg]!)).toBeGreaterThanOrEqual(least)
      })
    }
  }
})
