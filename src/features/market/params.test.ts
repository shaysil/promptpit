import { describe, expect, it } from 'vitest'
import { marketHref, parseMarketParams } from './params'

describe('parseMarketParams', () => {
  it('gives the defaults for an empty address: the All tab, no filter, no sort', () => {
    expect(parseMarketParams('')).toEqual({ tab: 'all' })
    expect(parseMarketParams(new URLSearchParams())).toEqual({ tab: 'all' })
  })

  it('reads every parameter', () => {
    expect(parseMarketParams('?q=review&category=prompts&tag=react&sort=rated&tab=saved')).toEqual({
      q: 'review',
      category: 'prompts',
      tag: 'react',
      sort: 'rated',
      tab: 'saved',
    })
  })

  it('trims q, and a blank q is no search', () => {
    expect(parseMarketParams('?q=%20%20hello%20').q).toBe('hello')
    expect(parseMarketParams('?q=%20%20').q).toBeUndefined()
    expect(parseMarketParams('?q=').q).toBeUndefined()
  })

  it('cuts q to 100 code points and drops control characters', () => {
    const long = '😀'.repeat(120)
    expect(Array.from(parseMarketParams(`?q=${encodeURIComponent(long)}`).q!)).toHaveLength(100)
    expect(parseMarketParams('?q=a%00b').q).toBe('ab')
  })

  it('ignores a category, sort or tab that does not exist', () => {
    expect(parseMarketParams('?category=food&sort=best&tab=everyone')).toEqual({ tab: 'all' })
  })

  it('normalises the tag (React is react) and drops one that is not a tag', () => {
    expect(parseMarketParams('?tag=React').tag).toBe('react')
    expect(parseMarketParams('?tag=a%20b').tag).toBe('a-b')
    expect(parseMarketParams('?tag=C%23').tag).toBeUndefined()
    expect(parseMarketParams('?tag=').tag).toBeUndefined()
  })
})

describe('marketHref', () => {
  it('is /market for the defaults', () => {
    expect(marketHref({ tab: 'all' })).toBe('/market')
    expect(marketHref({})).toBe('/market')
  })

  it('leaves out the All tab and a missing sort, keeps the rest in a fixed order', () => {
    expect(marketHref({ tab: 'mine', sort: 'saved', tag: 'react', category: 'prompts', q: 'a b' })).toBe(
      '/market?q=a+b&category=prompts&tag=react&sort=saved&tab=mine',
    )
  })

  it('round trips', () => {
    const p = { q: 'שלום & more', category: 'scripts_tools', tag: 'שלום', sort: 'used', tab: 'saved' } as const
    expect(parseMarketParams(marketHref(p).slice('/market'.length))).toEqual(p)
  })
})
