import { describe, expect, it } from 'vitest'
import { avatarSources, avatarSrc, TINTS, tintFor } from './avatar.ts'

describe('avatarSrc', () => {
  it('is the GitHub avatar at 192 px', () => {
    expect(avatarSrc({ githubUsername: 'octocat' })).toBe('https://github.com/octocat.png?size=192')
    expect(avatarSrc({ githubUsername: 'maya-dev' })).toBe('https://github.com/maya-dev.png?size=192')
  })
  it('is undefined (initials) when unset or empty', () => {
    expect(avatarSrc({ githubUsername: '' })).toBeUndefined()
    expect(avatarSrc({ githubUsername: undefined })).toBeUndefined()
    expect(avatarSrc({})).toBeUndefined()
  })
  it('is undefined for a value that is not a valid login, so it never builds a different URL', () => {
    for (const u of ['a/../b', 'a?b=1', 'a b', '-a', 'a--b', 'x'.repeat(40), 'a.png#']) {
      expect(avatarSrc({ githubUsername: u }), u).toBeUndefined()
    }
  })
})

describe('avatarSrc order (IM.10)', () => {
  it('is the uploaded photo first, by media id', () => {
    expect(avatarSrc({ avatarMediaId: 'abc123', githubUsername: 'octocat' })).toBe('/api/data/media/abc123')
    expect(avatarSrc({ avatarMediaId: 'abc123' })).toBe('/api/data/media/abc123')
  })
  it('falls back to GitHub, then to nothing, when the photo is removed', () => {
    expect(avatarSrc({ githubUsername: 'octocat' })).toBe('https://github.com/octocat.png?size=192')
    expect(avatarSrc({})).toBeUndefined()
  })
  it('never builds a path from an unsafe id', () => {
    expect(avatarSrc({ avatarMediaId: '../x', githubUsername: 'octocat' })).toBe('https://github.com/octocat.png?size=192')
    expect(avatarSrc({ avatarMediaId: 'a/b' })).toBeUndefined()
    expect(avatarSrc({ avatarMediaId: '' })).toBeUndefined()
  })
})

describe('avatarSources (IM.18)', () => {
  it('gives the uploaded photo first and the GitHub avatar as the fallback', () => {
    expect(avatarSources({ avatarMediaId: 'abc123', githubUsername: 'octocat' })).toEqual({
      src: '/api/data/media/abc123',
      fallbackSrc: 'https://github.com/octocat.png?size=192',
    })
  })
  it('has no fallback without a photo or without a GitHub username', () => {
    expect(avatarSources({ githubUsername: 'octocat' })).toEqual({ src: 'https://github.com/octocat.png?size=192' })
    expect(avatarSources({ avatarMediaId: 'abc123' })).toEqual({ src: '/api/data/media/abc123' })
    expect(avatarSources({})).toEqual({})
  })
})

describe('tintFor', () => {
  it('is deterministic and returns one of the four tints', () => {
    for (const key of ['maya-rosen', 'focus-timer', 'x', '']) {
      expect(tintFor(key)).toBe(tintFor(key))
      expect(TINTS).toContain(tintFor(key))
    }
    expect([...TINTS].sort()).toEqual(['blush', 'butter', 'mint', 'sky'])
  })
  it('is case-insensitive and ignores surrounding whitespace', () => {
    expect(tintFor('Maya-Rosen')).toBe(tintFor('maya-rosen'))
    expect(tintFor('FOCUS-TIMER')).toBe(tintFor('focus-timer'))
    expect(tintFor('  dana-levi ')).toBe(tintFor('dana-levi'))
  })
  it('is pinned for a few known keys so a hash change is a deliberate decision', () => {
    expect(tintFor('maya-rosen')).toBe('butter')
    expect(tintFor('dana-levi')).toBe('blush')
    expect(tintFor('omar-haddad')).toBe('mint')
    expect(tintFor('yael-cohen')).toBe('sky')
    expect(tintFor('focus-timer')).toBe('butter')
  })
})
