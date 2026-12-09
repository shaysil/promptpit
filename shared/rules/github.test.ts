import { describe, expect, it } from 'vitest'
import { parseGitHubRepoUrl, repoRefFromUrl } from './github.ts'

describe('parseGitHubRepoUrl', () => {
  const base = { owner: 'Maya-Rosen', repo: 'habit-heatmap' }
  it.each([
    'https://github.com/Maya-Rosen/habit-heatmap',
    'https://github.com/Maya-Rosen/habit-heatmap/tree/main/src',
    'https://github.com/Maya-Rosen/habit-heatmap.git',
    'https://github.com/Maya-Rosen/habit-heatmap?tab=readme',
    'https://github.com/Maya-Rosen/habit-heatmap#readme',
    'http://github.com/Maya-Rosen/habit-heatmap',
    'https://www.github.com/Maya-Rosen/habit-heatmap/',
    '  https://github.com/Maya-Rosen/habit-heatmap  ',
  ])('reads %s', (url) => expect(parseGitHubRepoUrl(url)).toEqual(base))

  it.each([
    'https://github.com/maya',
    'https://github.com/issues/3',
    'https://github.com/pull/1',
    'https://gist.github.com/a/b',
    'https://example.com/a/b',
    'github.com/a/b',
    'https://github.com/a b/c',
  ])('is null for %s', (url) => expect(parseGitHubRepoUrl(url)).toBeNull())
})

describe('repoRefFromUrl', () => {
  it('gives the canonical repo address', () => {
    expect(repoRefFromUrl('https://github.com/a/b/tree/main')).toEqual({ owner: 'a', name: 'b', url: 'https://github.com/a/b' })
    expect(repoRefFromUrl('https://github.com/a')).toBeNull()
  })
})
