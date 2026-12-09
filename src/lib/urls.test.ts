import { describe, expect, it } from 'vitest'
import { hostOf, isHttpUrl, linkify, parseGitHubRepoUrl, parseVideoUrl, vimeoEmbedUrl, youtubeEmbedUrl } from './urls'

describe('parseVideoUrl', () => {
  const id = 'dQw4w9WgXcQ'
  it.each([
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}`,
    `https://youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ])('reads %s', (url) => expect(parseVideoUrl(url)).toEqual({ source: 'youtube', id }))

  it('reads Vimeo, with the hash of an unlisted video', () => {
    expect(parseVideoUrl('https://vimeo.com/76979871')).toEqual({ source: 'vimeo', id: '76979871' })
    expect(parseVideoUrl('https://vimeo.com/76979871/abc123')).toEqual({ source: 'vimeo', id: '76979871', hash: 'abc123' })
    expect(parseVideoUrl('https://player.vimeo.com/video/76979871?h=abc123')).toEqual({ source: 'vimeo', id: '76979871', hash: 'abc123' })
  })

  it.each(['https://example.com/v.mp4', 'https://youtube.com/@someone', 'https://vimeo.com/about', 'not a url'])(
    'is null for %s',
    (url) => expect(parseVideoUrl(url)).toBeNull(),
  )
})

describe('embed URLs', () => {
  it('are the privacy-friendly players', () => {
    expect(youtubeEmbedUrl('abc')).toBe('https://www.youtube-nocookie.com/embed/abc')
    expect(vimeoEmbedUrl('1', 'h')).toBe('https://player.vimeo.com/video/1?dnt=1&h=h')
    expect(vimeoEmbedUrl('1')).toBe('https://player.vimeo.com/video/1?dnt=1')
  })
})

describe('linkify', () => {
  it('splits out links and leaves punctuation behind', () => {
    expect(linkify('see https://a.com/x, ok')).toEqual([
      { type: 'text', value: 'see ' },
      { type: 'link', value: 'https://a.com/x' },
      { type: 'text', value: ', ok' },
    ])
  })
  it('keeps a bracket the URL itself opened, and only links http(s)', () => {
    expect(linkify('(https://en.wikipedia.org/wiki/Foo_(bar))')[1]).toEqual({ type: 'link', value: 'https://en.wikipedia.org/wiki/Foo_(bar)' })
    expect(linkify('javascript:alert(1)')).toEqual([{ type: 'text', value: 'javascript:alert(1)' }])
  })
})

describe('hostOf', () => {
  it('drops www and survives junk', () => {
    expect(hostOf('https://www.example.com/a')).toBe('example.com')
    expect(hostOf('junk')).toBe('junk')
  })
})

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

describe('isHttpUrl', () => {
  it('accepts http and https only', () => {
    expect(isHttpUrl('https://a.example/x')).toBe(true)
    expect(isHttpUrl('http://a.example')).toBe(true)
    expect(isHttpUrl('ftp://a.example')).toBe(false)
    expect(isHttpUrl('javascript:alert(1)')).toBe(false)
    expect(isHttpUrl('a.example')).toBe(false)
    expect(isHttpUrl('https://a.example/a b')).toBe(false)
  })
})
