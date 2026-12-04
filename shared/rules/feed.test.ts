import { describe, expect, it } from 'vitest'
import type { FeedFilter, Post, RepoRef } from '../domain/types.ts'
import { decodeCursor, encodeCursor, hasRepo, matchesFilter } from './feed.ts'

const repo: RepoRef = { owner: 'o', name: 'r', url: 'https://github.com/o/r' }
const base = { id: 'p1', authorId: 'a', createdAt: '2026-01-01T00:00:00.000Z', likeCount: 0, commentCount: 0 }
const text: Post = { ...base, type: 'text', caption: 'hi' }
const video: Post = { ...base, type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } }
const link: Post = { ...base, type: 'link', url: 'https://a.co' }
const linkRepo: Post = { ...link, repo }
const prompt: Post = { ...base, type: 'prompt', prompt: 'p' }
const promptRepo: Post = { ...prompt, repo }

const matches = (post: Post): FeedFilter[] =>
  (['all', 'prompts', 'projects'] as const).filter((f) => matchesFilter(post, f))

describe('hasRepo', () => {
  it('is true only for link and prompt posts that carry a repo', () => {
    expect(hasRepo(linkRepo)).toBe(true)
    expect(hasRepo(promptRepo)).toBe(true)
    for (const p of [text, video, link, prompt]) expect(hasRepo(p), p.type).toBe(false)
  })
})

describe('matchesFilter', () => {
  it('a prompt post with a repo matches prompts and projects (and all)', () => {
    expect(matches(promptRepo)).toEqual(['all', 'prompts', 'projects'])
  })
  it('a link post with a repo matches projects (and all), not prompts', () => {
    expect(matches(linkRepo)).toEqual(['all', 'projects'])
  })
  it('a text post matches all only', () => {
    expect(matches(text)).toEqual(['all'])
  })
  it('a prompt without a repo matches prompts, not projects; a video or plain link matches all only', () => {
    expect(matches(prompt)).toEqual(['all', 'prompts'])
    expect(matches(video)).toEqual(['all'])
    expect(matches(link)).toEqual(['all'])
  })
})

describe('cursors', () => {
  const sample = { createdAt: '2026-03-04T05:06:07.890Z', id: '01JABCDEF0123456789ABCDEFG' }

  it('round-trips', () => {
    expect(decodeCursor(encodeCursor(sample))).toEqual(sample)
  })
  it('round-trips a seed id, microseconds and an offset', () => {
    for (const p of [
      { createdAt: '2026-03-04T05:06:07.890123Z', id: 'seed-post-01' },
      { createdAt: '2026-03-04T05:06:07+02:00', id: 'a.b:c_d-e' },
    ]) {
      expect(decodeCursor(encodeCursor(p))).toEqual(p)
    }
  })
  it('is url-safe and opaque', () => {
    const c = encodeCursor(sample)
    expect(c).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(c).not.toContain(sample.id)
  })
  it('ignores extra Post fields', () => {
    expect(decodeCursor(encodeCursor({ ...text, ...sample } as typeof sample))).toEqual(sample)
  })
  it('is null for anything malformed', () => {
    expect(decodeCursor('garbage')).toBeNull()
    expect(decodeCursor('')).toBeNull()
    expect(decodeCursor('not base64 !!')).toBeNull()
    expect(decodeCursor('a'.repeat(400))).toBeNull()
    expect(decodeCursor(`${encodeCursor(sample)}=`)).toBeNull()
  })
  it('is null for valid base64url that is not our payload', () => {
    const b64 = (s: string) => btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
    for (const payload of [
      '{}',
      '[]',
      '["2026-03-04T05:06:07.890Z"]',
      '["2026-03-04T05:06:07.890Z","x","y"]',
      '[1,2]',
      '["not a date","x"]',
      '["2026-13-45T25:61:61.000Z","x"]',
      '["2026-03-04","x"]',
      '["2026-03-04T05:06:07.890Z",""]',
      '["2026-03-04T05:06:07.890Z","a b"]',
      '["2026-03-04T05:06:07.890Z","a/b"]',
      'null',
      '"str"',
      '{"createdAt":"2026-03-04T05:06:07.890Z","id":"x"}',
    ]) {
      expect(decodeCursor(b64(payload)), payload).toBeNull()
    }
  })
  it('is null for a date that does not exist, so Postgres never sees it', () => {
    const b64 = (s: string) => btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
    for (const createdAt of [
      '2026-02-30T00:00:00Z', // V8's Date.parse rolls this over to March 2
      '2026-02-29T00:00:00Z', // 2026 is not a leap year
      '1900-02-29T00:00:00Z', // a century that is not a leap year
      '2026-04-31T00:00:00Z',
      '2026-06-31T00:00:00.5Z',
      '2026-00-10T00:00:00Z',
      '2026-13-10T00:00:00Z',
      '2026-01-00T00:00:00Z',
      '2026-01-32T00:00:00Z',
      '2026-03-04T24:00:00Z',
      '2026-03-04T23:60:00Z',
      '2026-03-04T23:59:60Z',
      '0000-03-04T00:00:00Z',
      '2026-03-04T05:06:07+24:00',
      '2026-03-04T05:06:07+02:60',
    ]) {
      expect(decodeCursor(b64(JSON.stringify([createdAt, 'x']))), createdAt).toBeNull()
    }
  })
  it('accepts real edge dates: leap days, the last second of a day, offsets', () => {
    for (const createdAt of [
      '2028-02-29T00:00:00Z',
      '2000-02-29T12:00:00.123456Z',
      '2026-12-31T23:59:59.999999Z',
      '2026-04-30T00:00:00Z',
      '2026-03-04T05:06:07-05:30',
      '2026-03-04T05:06:07+14:00',
    ]) {
      const cursor = { createdAt, id: 'x' }
      expect(decodeCursor(encodeCursor(cursor)), createdAt).toEqual(cursor)
    }
  })
  it('is null for bytes that are not UTF-8', () => {
    expect(decodeCursor(btoa('\xff\xfe\xfd').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', ''))).toBeNull()
  })
})
