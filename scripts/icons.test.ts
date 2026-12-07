// The Ring P favicon set (SPEC §6.13, docs/design/icons/README.md) is linked from index.html and shipped in public/.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const html = readFileSync(root('index.html'), 'utf8')

describe('favicon and touch icon', () => {
  it.each([
    ['/favicon.svg', 'public/favicon.svg', /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/],
    ['/favicon.ico', 'public/favicon.ico', /<link rel="icon" href="\/favicon\.ico"/],
    ['/apple-touch-icon.png', 'public/apple-touch-icon.png', /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png"/],
  ])('index.html links %s and the file is in public/', (_href, file, link) => {
    expect(html).toMatch(link)
    expect(existsSync(root(file))).toBe(true)
    expect(statSync(root(file)).size).toBeGreaterThan(0)
  })

  it('ships the owner-supplied favicon drawing without its export metadata', () => {
    const shipped = readFileSync(root('public/favicon.svg'), 'utf8')
    const source = readFileSync(root('docs/design/icons/favicon.svg'), 'utf8')
    expect(shipped).not.toMatch(/<metadata|c2pa/)
    // Same drawing: every path and shape of the source is in the shipped file.
    for (const shape of source.match(/<(?:path|rect|circle)\b[^>]*>/g) ?? []) expect(shipped).toContain(shape)
    expect(shipped).not.toMatch(/<script|on[a-z]+=|javascript:/i)
  })
})
