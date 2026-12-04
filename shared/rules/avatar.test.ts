import { describe, expect, it } from 'vitest'
import { avatarSrc } from './avatar.ts'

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
