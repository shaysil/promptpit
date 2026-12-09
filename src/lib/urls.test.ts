import { describe, expect, it } from 'vitest'
import { newPostInputSchema } from '@shared/domain/schemas.ts'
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

// One definition of a valid address: the composer must never accept what the schema rejects.
describe('the composer and the schema agree on an address', () => {
  const linkAccepted = (url: string) => newPostInputSchema.safeParse({ type: 'link', url }).success
  const videoAccepted = (url: string) => {
    const video = parseVideoUrl(url)
    return video !== null && newPostInputSchema.safeParse({ type: 'video', video: { source: video.source, id: video.id, url } }).success
  }

  it.each([
    'https://user:pw@a.example/x',
    'https://github.com@evil.example/x',
    'https://a.example/\u200Bx',
    'https://a.example/\u202Ex',
    'https://a.example/\u2066x',
    'https://a.example/\uFEFFx',
    'https://a.example/\u0000x',
    'https://a.example/\tx',
    'ftp://a.example',
  ])('isHttpUrl refuses %j', (url) => {
    expect(isHttpUrl(url)).toBe(false)
    expect(linkAccepted(url)).toBe(false)
  })

  it('is stricter than the schema about spaces: the composer asks for an address without them', () => {
    expect(isHttpUrl('https://a.example/a b')).toBe(false)
  })

  it.each(['https://a.example/x', ' https://a.example:8080/x ', 'http://a.example'])('isHttpUrl accepts %j like the schema', (url) => {
    expect(isHttpUrl(url)).toBe(true)
    expect(linkAccepted(url)).toBe(true)
  })

  const id = 'dQw4w9WgXcQ'
  it.each([
    'https://m.vimeo.com/76979871',
    'https://www.youtu.be/' + id,
    'https://youtu.be:8080/' + id,
    'https://www.youtube.com:444/watch?v=' + id,
    'https://vimeo.com:8080/76979871',
    'https://user:pw@youtu.be/' + id,
    'https://youtu.be/\u200B' + id,
    'https://m.youtube-nocookie.com/embed/' + id,
    'https://player.youtube.com/watch?v=' + id,
    'https://www.player.vimeo.com/video/76979871',
  ])('parseVideoUrl is null for %s', (url) => {
    expect(parseVideoUrl(url)).toBeNull()
  })

  it.each([
    'https://www.youtube.com/watch?v=' + id,
    'https://m.youtube.com/watch?v=' + id,
    'https://youtu.be/' + id,
    'https://youtube-nocookie.com/embed/' + id,
    'https://www.youtube-nocookie.com/embed/' + id,
    'https://vimeo.com/76979871',
    'https://www.vimeo.com/76979871/abc123',
    'https://player.vimeo.com/video/76979871?h=abc123',
  ])('parseVideoUrl reads %s and the schema takes it', (url) => {
    expect(videoAccepted(url)).toBe(true)
  })
})
