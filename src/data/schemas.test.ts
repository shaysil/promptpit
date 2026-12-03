import { describe, expect, it } from 'vitest'
import { DataError } from './errors'
import { newId } from './ids'
import { ACCEPTED, LIMITS } from './limits'
import { commentBodySchema, newPostInputSchema, profilePatchSchema } from './schemas'
import type { Lang, MediaRef, NewPostInput, ProfilePatch } from './types'
import type { Lang as PrefsLang } from './ui-prefs'

const image = (n = 1): MediaRef => ({
  id: `img${n}`,
  kind: 'image',
  mime: 'image/png',
  width: 800,
  height: 600,
  src: `idb:img${n}`,
})
const images = (n: number) => Array.from({ length: n }, (_, i) => image(i))
const video: MediaRef = { id: 'v1', kind: 'video', mime: 'video/mp4', durationSec: 12, src: '/seed/clip.mp4' }

const ok = (input: unknown) => newPostInputSchema.safeParse(input).success
const x = (n: number) => 'x'.repeat(n)

describe('newPostInputSchema: a valid example of each type', () => {
  it('text', () => {
    expect(ok({ type: 'text', caption: 'Hello, pit' })).toBe(true)
  })
  it('image', () => {
    expect(ok({ type: 'image', images: [{ ...image(), alt: 'A chart' }] })).toBe(true)
  })
  it('video (upload, youtube, vimeo)', () => {
    expect(ok({ type: 'video', video: { source: 'upload', media: video } })).toBe(true)
    expect(ok({ type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } })).toBe(true)
    expect(ok({ type: 'video', video: { source: 'vimeo', id: '76979871', url: 'https://vimeo.com/76979871' } })).toBe(true)
  })
  it('link, with preview and repo', () => {
    expect(ok({ type: 'link', url: 'https://example.com/a?b=1' })).toBe(true)
    expect(
      ok({
        type: 'link',
        url: 'https://github.com/o/r',
        preview: { url: 'https://github.com/o/r', title: 'o/r', fetchedAt: '2026-01-01T00:00:00Z' },
        repo: {
          owner: 'o',
          name: 'r',
          url: 'https://github.com/o/r',
          liveUrl: 'https://o.github.io/r',
          liveUrlSource: 'pages',
          snapshot: { stars: 3, pushedAt: '2026-01-01T00:00:00Z', defaultBranch: 'main', fetchedAt: '2026-01-02T00:00:00Z' },
        },
      }),
    ).toBe(true)
  })
  it('prompt, minimal and full', () => {
    expect(ok({ type: 'prompt', prompt: 'Write a haiku' })).toBe(true)
    expect(
      ok({
        type: 'prompt',
        caption: 'Mixed שלום caption',
        prompt: 'Write a haiku',
        model: 'Claude Sonnet 5.5',
        output: '# Haiku\n\nsoft rain',
        outputImages: images(2),
        repo: { owner: 'o', name: 'r', url: 'https://github.com/o/r' },
      }),
    ).toBe(true)
  })
  it('keeps the parsed value for a valid input', () => {
    const input = { type: 'text', caption: '  hi  ' }
    expect(newPostInputSchema.parse(input)).toEqual(input)
  })
})

describe('newPostInputSchema: type-level', () => {
  it('the schema output is a NewPostInput', () => {
    const parsed: NewPostInput = newPostInputSchema.parse({ type: 'text', caption: 'a' })
    expect(parsed.type).toBe('text')
    // Narrowing on the discriminant must expose the per-type fields.
    const body = newPostInputSchema.parse({ type: 'prompt', prompt: 'p' })
    if (body.type === 'prompt') expect(body.prompt).toBe('p')
  })
  it('Lang is re-exported from ui-prefs', () => {
    const a: Lang = 'he'
    const b: PrefsLang = a
    expect(b).toBe('he')
  })
})

describe('newPostInputSchema: unknown type', () => {
  it('rejects an unknown or missing type', () => {
    expect(ok({ type: 'poll' })).toBe(false)
    expect(ok({ caption: 'x' })).toBe(false)
  })
})

describe('caption', () => {
  it('a text post needs a caption', () => {
    expect(ok({ type: 'text' })).toBe(false)
    expect(ok({ type: 'text', caption: '' })).toBe(false)
    expect(ok({ type: 'text', caption: '   \n\t ' })).toBe(false)
  })
  it('the text-caption failure has a stable code and path', () => {
    const r = newPostInputSchema.safeParse({ type: 'text', caption: '  ' })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error.issues[0]).toMatchObject({ path: ['caption'], message: 'caption_required' })
    }
  })
  it('5,000 accepted, 5,001 rejected (text)', () => {
    expect(ok({ type: 'text', caption: x(LIMITS.caption) })).toBe(true)
    expect(ok({ type: 'text', caption: x(LIMITS.caption + 1) })).toBe(false)
  })
  it('5,000 accepted, 5,001 rejected (other types)', () => {
    expect(ok({ type: 'link', url: 'https://a.co', caption: x(LIMITS.caption) })).toBe(true)
    expect(ok({ type: 'link', url: 'https://a.co', caption: x(LIMITS.caption + 1) })).toBe(false)
  })
  it('is optional on every other type, including empty', () => {
    expect(ok({ type: 'image', images: images(1), caption: '' })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p' })).toBe(true)
    expect(ok({ type: 'link', url: 'https://a.co', caption: '   ' })).toBe(true)
  })
})

describe('image posts', () => {
  it('needs 1 to 4 images', () => {
    expect(ok({ type: 'image', images: [] })).toBe(false)
    expect(ok({ type: 'image' })).toBe(false)
    expect(ok({ type: 'image', images: images(1) })).toBe(true)
    expect(ok({ type: 'image', images: images(LIMITS.images) })).toBe(true)
    expect(ok({ type: 'image', images: images(LIMITS.images + 1) })).toBe(false)
  })
  it('rejects a non-image media kind', () => {
    expect(ok({ type: 'image', images: [video] })).toBe(false)
  })
})

describe('media refs', () => {
  it('accepts /seed/ and idb: sources only', () => {
    expect(ok({ type: 'image', images: [{ ...image(), src: '/seed/a.png' }] })).toBe(true)
    expect(ok({ type: 'image', images: [{ ...image(), src: 'idb:01ABC' }] })).toBe(true)
    for (const src of ['https://evil.example/a.png', 'data:image/png;base64,AAA', 'blob:x', '/seed/', 'idb:', '']) {
      expect(ok({ type: 'image', images: [{ ...image(), src }] }), src).toBe(false)
    }
  })
})

describe('video posts', () => {
  it('an upload needs a video MediaRef', () => {
    expect(ok({ type: 'video', video: { source: 'upload', media: image() } })).toBe(false)
    expect(ok({ type: 'video', video: { source: 'upload' } })).toBe(false)
  })
  it('youtube and vimeo need an id and an http(s) url', () => {
    expect(ok({ type: 'video', video: { source: 'youtube', id: '', url: 'https://youtu.be/x' } })).toBe(false)
    expect(ok({ type: 'video', video: { source: 'youtube', id: 'x' } })).toBe(false)
    expect(ok({ type: 'video', video: { source: 'vimeo', id: '1', url: 'ftp://vimeo.com/1' } })).toBe(false)
    expect(ok({ type: 'video', video: { source: 'twitch', id: '1', url: 'https://twitch.tv/1' } })).toBe(false)
  })
})

describe('link posts', () => {
  it('the url is required', () => {
    expect(ok({ type: 'link' })).toBe(false)
    expect(ok({ type: 'link', url: '' })).toBe(false)
  })
  it('http and https only', () => {
    expect(ok({ type: 'link', url: 'http://x.co' })).toBe(true)
    expect(ok({ type: 'link', url: 'https://x.co' })).toBe(true)
    for (const url of ['ftp://x', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'not a url', 'x.co']) {
      expect(ok({ type: 'link', url }), url).toBe(false)
    }
  })
  it('the failure carries the stable invalid_url code', () => {
    const r = newPostInputSchema.safeParse({ type: 'link', url: 'ftp://x' })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ['url'], message: 'invalid_url' })
  })
  it('a repo with a non-http live url is rejected', () => {
    const repo = { owner: 'o', name: 'r', url: 'https://github.com/o/r', liveUrl: 'javascript:1' }
    expect(ok({ type: 'link', url: 'https://github.com/o/r', repo })).toBe(false)
  })
})

describe('prompt posts', () => {
  it('prompt: 1 to 20,000 characters', () => {
    expect(ok({ type: 'prompt', prompt: '' })).toBe(false)
    expect(ok({ type: 'prompt', prompt: '   \n ' })).toBe(false)
    expect(ok({ type: 'prompt' })).toBe(false)
    expect(ok({ type: 'prompt', prompt: 'p' })).toBe(true)
    expect(ok({ type: 'prompt', prompt: x(LIMITS.prompt) })).toBe(true)
    expect(ok({ type: 'prompt', prompt: x(LIMITS.prompt + 1) })).toBe(false)
  })
  it('model: up to 60 characters', () => {
    expect(ok({ type: 'prompt', prompt: 'p', model: x(LIMITS.model) })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', model: x(LIMITS.model + 1) })).toBe(false)
  })
  it('output: up to 20,000 characters', () => {
    expect(ok({ type: 'prompt', prompt: 'p', output: x(LIMITS.output) })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', output: x(LIMITS.output + 1) })).toBe(false)
  })
  it('output screenshots: up to 4', () => {
    expect(ok({ type: 'prompt', prompt: 'p', outputImages: [] })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', outputImages: images(LIMITS.outputImages) })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', outputImages: images(LIMITS.outputImages + 1) })).toBe(false)
  })
})

describe('commentBodySchema', () => {
  it('rejects empty and whitespace-only', () => {
    expect(commentBodySchema.safeParse('').success).toBe(false)
    expect(commentBodySchema.safeParse('   ').success).toBe(false)
  })
  it('trims the body', () => {
    expect(commentBodySchema.parse('  hi  ')).toBe('hi')
  })
  it('2,000 accepted, 2,001 rejected', () => {
    expect(commentBodySchema.safeParse(x(LIMITS.comment)).success).toBe(true)
    expect(commentBodySchema.safeParse(x(LIMITS.comment + 1)).success).toBe(false)
  })
})

describe('profilePatchSchema', () => {
  const okp = (p: unknown) => profilePatchSchema.safeParse(p).success

  it('accepts an empty patch and a full patch', () => {
    expect(okp({})).toBe(true)
    const patch: ProfilePatch = {
      displayName: 'Maya',
      bio: 'Builds things',
      githubUsername: 'maya-dev',
      website: 'https://maya.dev',
      avatar: { ...image(), src: 'idb:avatar' },
      locale: 'he',
    }
    expect(okp(patch)).toBe(true)
  })
  it('bio: 160 accepted, 161 rejected', () => {
    expect(okp({ bio: x(LIMITS.bio) })).toBe(true)
    expect(okp({ bio: x(LIMITS.bio + 1) })).toBe(false)
    expect(okp({ bio: '' })).toBe(true)
  })
  it('website: http(s) or empty', () => {
    expect(okp({ website: '' })).toBe(true)
    expect(okp({ website: 'http://a.co' })).toBe(true)
    expect(okp({ website: 'ftp://a.co' })).toBe(false)
    expect(okp({ website: 'maya.dev' })).toBe(false)
  })
  it('githubUsername: 1 to 39 of letters, digits, hyphen', () => {
    expect(okp({ githubUsername: 'a' })).toBe(true)
    expect(okp({ githubUsername: x(39) })).toBe(true)
    expect(okp({ githubUsername: x(40) })).toBe(false)
    expect(okp({ githubUsername: '' })).toBe(false)
    expect(okp({ githubUsername: 'has space' })).toBe(false)
    expect(okp({ githubUsername: 'under_score' })).toBe(false)
    expect(okp({ githubUsername: 'a/b' })).toBe(false)
  })
  it('displayName: non-blank, up to 60', () => {
    expect(okp({ displayName: '' })).toBe(false)
    expect(okp({ displayName: '   ' })).toBe(false)
    expect(okp({ displayName: x(60) })).toBe(true)
    expect(okp({ displayName: x(61) })).toBe(false)
  })
  it('locale is en or he', () => {
    expect(okp({ locale: 'en' })).toBe(true)
    expect(okp({ locale: 'fr' })).toBe(false)
  })
})

describe('LIMITS and ACCEPTED', () => {
  it('match the spec values', () => {
    expect(LIMITS).toEqual({
      caption: 5000,
      prompt: 20000,
      output: 20000,
      model: 60,
      comment: 2000,
      bio: 160,
      images: 4,
      outputImages: 4,
      imageBytes: 10 * 1024 * 1024,
      videoBytes: 50 * 1024 * 1024,
      imageMaxEdge: 2048,
      avatarSize: 512,
    })
    expect(ACCEPTED.image).toEqual(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
    expect(ACCEPTED.video).toEqual(['video/mp4', 'video/webm', 'video/quicktime'])
  })
})

describe('DataError', () => {
  it('is an Error and a DataError, with a code and name', () => {
    const e = new DataError('quota', 'full')
    expect(e).toBeInstanceOf(Error)
    expect(e).toBeInstanceOf(DataError)
    expect(e.code).toBe('quota')
    expect(e.name).toBe('DataError')
    expect(e.message).toBe('full')
  })
  it('message is optional', () => {
    expect(new DataError('not_found').message).toBe('not_found')
  })
  it('carries each code', () => {
    for (const code of ['not_found', 'forbidden', 'invalid', 'quota', 'conflict'] as const) {
      expect(new DataError(code).code).toBe(code)
    }
  })
})

describe('newId', () => {
  it('two consecutive ids are ordered a < b', () => {
    const a = newId()
    const b = newId()
    expect(a < b).toBe(true)
  })
  it('stays ordered and unique across a burst in one millisecond', () => {
    const ids = Array.from({ length: 1000 }, () => newId())
    expect([...ids].sort()).toEqual(ids)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('is a 26-character ULID', () => {
    expect(newId()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })
})
