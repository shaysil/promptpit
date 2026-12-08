import { describe, expect, it } from 'vitest'
import { safeNext, withNext } from './safe-next'

describe('safeNext', () => {
  it.each(['/', '/people?x=1', '/p/abc', '/?tab=friends&filter=all'])('keeps %s', (path) => {
    expect(safeNext(path)).toBe(path)
  })

  it.each(['//evil.com', 'https://evil.com', '/\\evil.com', '/\t/evil.com', '/\n/evil.com', 'people', '', null])(
    'turns %j into /',
    (next) => {
      expect(safeNext(next)).toBe('/')
    },
  )

  it('adds next only when it is not the feed', () => {
    expect(withNext('/welcome', '/')).toBe('/welcome')
    expect(withNext('/welcome', '/people?x=1')).toBe('/welcome?next=%2Fpeople%3Fx%3D1')
  })
})
