import { describe, expect, it } from 'vitest'
import { DataError } from './errors.ts'
import { newId } from './ids.ts'
import { LIMITS, RESERVED_HANDLES, charCount } from './limits.ts'
import {
  commentBodySchema,
  feedQuerySchema,
  handleSchema,
  linkPreviewSchema,
  newPostInputSchema,
  postImagesSchema,
  postPatchSchema,
  reactionSchema,
  profilePatchSchema,
} from './schemas.ts'
import type { Lang } from './lang.ts'
import type { FeedQuery, NewPostInput, PostPatch, ProfilePatch } from './types.ts'

const ok = (input: unknown) => newPostInputSchema.safeParse(input).success
const x = (n: number) => 'x'.repeat(n)
const he = (n: number) => 'א'.repeat(n)
const emoji = (n: number) => '😀'.repeat(n) // one code point, two UTF-16 units
const yt = (id: string, url = 'https://youtu.be/dQw4w9WgXcQ') => ({ type: 'video', video: { source: 'youtube', id, url } })
const vm = (id: string, url = 'https://vimeo.com/76979871') => ({ type: 'video', video: { source: 'vimeo', id, url } })

describe('newPostInputSchema: a valid example of each type', () => {
  it('text', () => {
    expect(ok({ type: 'text', caption: 'Hello, pit' })).toBe(true)
  })
  it('video (youtube, vimeo)', () => {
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
  it('Lang lives in shared/domain/lang.ts', () => {
    const a: Lang = 'he'
    expect(a).toBe('he')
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
    expect(ok({ ...yt('dQw4w9WgXcQ'), caption: '' })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p' })).toBe(true)
    expect(ok({ type: 'link', url: 'https://a.co', caption: '   ' })).toBe(true)
  })
})

describe('character counting (code points)', () => {
  it('charCount counts code points', () => {
    expect(charCount('😀')).toBe(1)
    expect(charCount('😀'.length === 2 ? 'a😀א' : '')).toBe(3)
    expect(charCount('')).toBe(0)
  })
  it('caption: 5,000 Hebrew accepted, 5,001 rejected', () => {
    expect(ok({ type: 'text', caption: he(LIMITS.caption) })).toBe(true)
    expect(ok({ type: 'text', caption: he(LIMITS.caption + 1) })).toBe(false)
  })
  it('caption: 5,000 emoji accepted, 5,001 rejected', () => {
    expect(ok({ type: 'text', caption: emoji(LIMITS.caption) })).toBe(true)
    expect(ok({ type: 'text', caption: emoji(LIMITS.caption + 1) })).toBe(false)
  })
  it('the over-limit failure keeps zod too_big and its path', () => {
    const r = newPostInputSchema.safeParse({ type: 'text', caption: emoji(LIMITS.caption + 1) })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]).toMatchObject({ code: 'too_big', path: ['caption'] })
  })
  it('prompt, output and model use code points', () => {
    expect(ok({ type: 'prompt', prompt: emoji(LIMITS.prompt) })).toBe(true)
    expect(ok({ type: 'prompt', prompt: emoji(LIMITS.prompt + 1) })).toBe(false)
    expect(ok({ type: 'prompt', prompt: 'p', output: emoji(LIMITS.output) })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', output: emoji(LIMITS.output + 1) })).toBe(false)
    expect(ok({ type: 'prompt', prompt: 'p', model: emoji(LIMITS.model) })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', model: emoji(LIMITS.model + 1) })).toBe(false)
  })
  it('comment: 2,000 emoji accepted, 2,001 rejected', () => {
    expect(commentBodySchema.safeParse(emoji(LIMITS.comment)).success).toBe(true)
    expect(commentBodySchema.safeParse(emoji(LIMITS.comment + 1)).success).toBe(false)
  })
  it('bio and displayName use code points', () => {
    const okp = (p: unknown) => profilePatchSchema.safeParse(p).success
    expect(okp({ bio: emoji(LIMITS.bio) })).toBe(true)
    expect(okp({ bio: emoji(LIMITS.bio + 1) })).toBe(false)
    expect(okp({ displayName: emoji(60) })).toBe(true)
    expect(okp({ displayName: emoji(61) })).toBe(false)
  })
})

describe('caption max on every post type', () => {
  it('video and prompt posts', () => {
    const over = x(LIMITS.caption + 1)
    const at = x(LIMITS.caption)
    expect(ok({ ...yt('dQw4w9WgXcQ'), caption: at })).toBe(true)
    expect(ok({ ...yt('dQw4w9WgXcQ'), caption: over })).toBe(false)
    expect(ok({ type: 'prompt', prompt: 'p', caption: at })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', caption: over })).toBe(false)
  })
})

describe('removed upload media', () => {
  it('rejects an image post with the old embedded image shape, or with no image', () => {
    const img = { id: 'i1', kind: 'image', mime: 'image/png', src: '/seed/a.png' }
    expect(ok({ type: 'image', images: [img] })).toBe(false)
    expect(ok({ type: 'image', images: [] })).toBe(false)
  })
  it('rejects an uploaded video', () => {
    const media = { id: 'v1', kind: 'video', mime: 'video/mp4', src: '/seed/clip.mp4' }
    expect(ok({ type: 'video', video: { source: 'upload', media } })).toBe(false)
  })
  it('rejects outputImages on a prompt, and any other unknown key, on every type', () => {
    const img = { id: 'i1', kind: 'image', mime: 'image/png', src: '/seed/a.png' }
    expect(ok({ type: 'prompt', prompt: 'p', outputImages: [img] })).toBe(false)
    expect(ok({ type: 'prompt', prompt: 'p', extra: 1 })).toBe(false)
    expect(ok({ type: 'text', caption: 'a', images: [] })).toBe(false)
    expect(ok({ type: 'text', caption: 'a', images: [{ mediaId: 'a' }] })).toBe(false)
    expect(ok({ ...yt('dQw4w9WgXcQ'), images: [{ mediaId: 'a' }] })).toBe(false)
    expect(ok({ type: 'link', url: 'https://a.co', extra: 1 })).toBe(false)
    expect(ok({ ...yt('dQw4w9WgXcQ'), extra: 1 })).toBe(false)
  })
  it('profile and post patches reject avatar and removeMediaIds', () => {
    expect(profilePatchSchema.safeParse({ avatar: { id: 'a' } }).success).toBe(false)
    expect(postPatchSchema.safeParse({ removeMediaIds: ['a'] }).success).toBe(false)
  })
})

describe('video posts', () => {
  it('youtube and vimeo need an id and an http(s) url', () => {
    expect(ok({ type: 'video', video: { source: 'youtube', id: '', url: 'https://youtu.be/x' } })).toBe(false)
    expect(ok({ type: 'video', video: { source: 'youtube', id: 'x' } })).toBe(false)
    expect(ok({ type: 'video', video: { source: 'vimeo', id: '1', url: 'ftp://vimeo.com/1' } })).toBe(false)
    expect(ok({ type: 'video', video: { source: 'twitch', id: '1', url: 'https://twitch.tv/1' } })).toBe(false)
  })
})

describe('embed ids and hosts', () => {
  it('youtube id is exactly 11 of [A-Za-z0-9_-]', () => {
    expect(ok(yt('dQw4w9WgXcQ'))).toBe(true)
    expect(ok(yt('a_b-c1D2e3F'))).toBe(true)
    for (const id of ['x/../../foo?autoplay=1', 'dQw4w9WgXc', 'dQw4w9WgXcQQ', 'dQw4w9Wg?cQ', '']) {
      expect(ok(yt(id)), id).toBe(false)
    }
  })
  it('vimeo id is digits only', () => {
    expect(ok(vm('76979871'))).toBe(true)
    for (const id of ['1#x', '12a', 'x/../../foo?autoplay=1', '']) expect(ok(vm(id)), id).toBe(false)
  })
  it('the url host must belong to the provider', () => {
    for (const url of [
      'https://youtu.be/dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube-nocookie.com/embed/dQw4w9WgXcQ',
    ]) {
      expect(ok(yt('dQw4w9WgXcQ', url)), url).toBe(true)
    }
    for (const url of [
      'https://evil.example/dQw4w9WgXcQ',
      'https://vimeo.com/76979871',
      'https://youtube.com.evil.example/x',
      'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ',
      'https://evilyoutube.com/watch?v=dQw4w9WgXcQ',
      'https://you\ttube.com/watch?v=dQw4w9WgXcQ',
    ]) {
      expect(ok(yt('dQw4w9WgXcQ', url)), url).toBe(false)
    }
    for (const url of ['https://youtu.be:8080/dQw4w9WgXcQ', 'https://www.youtube.com:444/watch?v=dQw4w9WgXcQ']) {
      expect(ok(yt('dQw4w9WgXcQ', url)), url).toBe(false)
    }
    expect(ok(vm('76979871', 'https://vimeo.com:8080/76979871'))).toBe(false)
    expect(ok(yt('dQw4w9WgXcQ', 'https://youtu.be:443/dQw4w9WgXcQ'))).toBe(true) // the default port is dropped by the parser
    for (const url of ['https://vimeo.com/76979871', 'https://www.vimeo.com/1', 'https://player.vimeo.com/video/76979871']) {
      expect(ok(vm('76979871', url)), url).toBe(true)
    }
    for (const url of ['https://evil.example/76979871', 'https://youtu.be/dQw4w9WgXcQ', 'https://vimeo.com.evil.example/1', 'https://notvimeo.com/1']) {
      expect(ok(vm('76979871', url)), url).toBe(false)
    }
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
  it('accepts an uppercase scheme and host', () => {
    expect(ok({ type: 'link', url: 'HTTP://X.CO' })).toBe(true)
  })
  it('rejects credentials in the url', () => {
    for (const url of ['https://user:pass@x.co', 'https://github.com@evil.example', 'http://user@x.co']) {
      expect(ok({ type: 'link', url }), url).toBe(false)
    }
  })
  it('rejects control characters anywhere in the url', () => {
    for (const url of ['\u0001https://x.co', 'https://x.co\u0000', 'https://x.co/a\nb', 'https://x\u007F.co', 'https://x.co/\u0085']) {
      expect(ok({ type: 'link', url }), JSON.stringify(url)).toBe(false)
    }
    expect(ok({ type: 'link', url: '\thttps://x.co\n' })).toBe(true) // outer whitespace is trimmed
  })
  it('rejects zero-width and bidi-control characters in the url', () => {
    for (const ch of ['\u061C', '\u200B', '\u200E', '\u202E', '\u2066', '\u2060', '\uFEFF']) {
      expect(ok({ type: 'link', url: `https://x.co/a${ch}b` }), JSON.stringify(ch)).toBe(false)
      expect(ok({ type: 'link', url: `https://x${ch}.co` }), JSON.stringify(ch)).toBe(false)
    }
    expect(profilePatchSchema.safeParse({ website: 'https://x.co/\u202Eevil' }).success).toBe(false)
  })
  it('trims the url and stores the trimmed value', () => {
    const r = newPostInputSchema.parse({ type: 'link', url: '  https://x.co/a  ' })
    expect(r.type === 'link' && r.url).toBe('https://x.co/a')
  })
  it('preview image and favicon are https only', () => {
    const preview = (extra: object) => ({ url: 'https://a.co', fetchedAt: '2026-01-01T00:00:00Z', ...extra })
    const link = (extra: object) => linkPreviewSchema.safeParse(preview(extra)).success
    expect(link({ image: 'https://a.co/i.png', favicon: 'https://a.co/f.ico' })).toBe(true)
    for (const bad of ['http://a.co/f.ico', 'javascript:alert(1)', 'data:image/png;base64,AAA', '/relative.png']) {
      expect(link({ image: bad }), bad).toBe(false)
      expect(link({ favicon: bad }), bad).toBe(false)
    }
  })
  it('accepts a preview from an older client as it is, whatever it holds, and drops it', () => {
    for (const preview of [{ url: 'https://a.co', favicon: 'http://a.co/f.ico', fetchedAt: 'yesterday' }, 'nonsense', 5, null]) {
      const parsed = newPostInputSchema.safeParse({ type: 'link', url: 'https://a.co', preview })
      expect(parsed.success, JSON.stringify(preview)).toBe(true)
      expect(parsed.data).toEqual({ type: 'link', url: 'https://a.co' })
    }
  })
  it('bounds the address as the server writes it, so percent-encoding counts (the preview route counts the same)', () => {
    const path = (n: number) => `https://a.co/${'א'.repeat(n)}` // each letter becomes 6 characters
    expect(ok({ type: 'link', url: path(50) })).toBe(true)
    const fits = Math.floor((LIMITS.linkUrl - 'https://a.co/'.length) / 6) // 'א' is two bytes: %D7%90
    expect(new URL(path(fits)).href.length).toBeLessThanOrEqual(LIMITS.linkUrl)
    expect(ok({ type: 'link', url: path(fits) })).toBe(true)
    expect(path(fits + 1).length).toBeLessThan(LIMITS.linkUrl) // short as typed ...
    expect(new URL(path(fits + 1)).href.length).toBeGreaterThan(LIMITS.linkUrl) // ... long once written
    expect(ok({ type: 'link', url: path(fits + 1) })).toBe(false)
    expect(postPatchSchema.safeParse({ url: path(fits + 1) }).success).toBe(false)
  })
  it('bounds every preview text and address, in code points, and wants an ISO fetchedAt', () => {
    const preview = (extra: object) => ({ url: 'https://a.co', fetchedAt: '2026-01-01T00:00:00Z', ...extra })
    const link = (extra: object) => linkPreviewSchema.safeParse(preview(extra)).success
    const long = (n: number) => `https://a.co/${x(n - 'https://a.co/'.length)}`
    expect(link({ title: emoji(LIMITS.linkTitle), description: he(LIMITS.linkDescription), siteName: x(LIMITS.linkSiteName) })).toBe(true)
    expect(link({ title: emoji(LIMITS.linkTitle + 1) })).toBe(false)
    expect(link({ description: x(LIMITS.linkDescription + 1) })).toBe(false)
    expect(link({ siteName: x(LIMITS.linkSiteName + 1) })).toBe(false)
    expect(link({ image: long(LIMITS.linkUrl), favicon: long(LIMITS.linkUrl) })).toBe(true)
    expect(link({ image: long(LIMITS.linkUrl + 1) })).toBe(false)
    expect(link({ favicon: long(LIMITS.linkUrl + 1) })).toBe(false)
    expect(linkPreviewSchema.safeParse({ url: long(LIMITS.linkUrl + 1), fetchedAt: '2026-01-01T00:00:00Z' }).success).toBe(false)
    expect(link({ fetchedAt: 'yesterday' })).toBe(false)
  })
  it('repo owner and name are restricted', () => {
    const link = (owner: string, name: string) =>
      ok({ type: 'link', url: 'https://github.com/o/r', repo: { owner, name, url: `https://github.com/${owner}/${name}` } })
    expect(link('octo-cat', 'my.repo_name-2')).toBe(true)
    expect(link(x(39), x(100))).toBe(true)
    expect(link(x(40), 'r')).toBe(false)
    expect(link('o', x(101))).toBe(false)
    for (const owner of ['', 'a/b', 'a b', 'a_b', '../x']) expect(link(owner, 'r'), owner).toBe(false)
    for (const name of ['', 'a/b', 'a b', 'a?b', 'r#x', '.', '..']) expect(link('o', name), name).toBe(false)
    expect(link('o', '.github')).toBe(true)
    expect(link('o', '...')).toBe(true)
  })
  it('repo url must be https on github.com', () => {
    const link = (url: string) => ok({ type: 'link', url: 'https://github.com/o/r', repo: { owner: 'o', name: 'r', url } })
    expect(link('https://github.com/o/r')).toBe(true)
    expect(link('https://www.github.com/o/r')).toBe(true)
    for (const url of ['https://gitlab.com/o/r', 'https://github.com.evil.example/o/r', 'http://github.com/o/r', 'https://evilgithub.com/o/r']) {
      expect(link(url), url).toBe(false)
    }
  })
  describe('repo url is stored in the canonical form (SPEC §8.4)', () => {
    // The owner and name fields come from GitHub's own responses, so they decide the letter case of the stored url.
    const stored = (repo: object) => {
      const r = newPostInputSchema.parse({ type: 'link', url: 'https://github.com/o/r', repo })
      return r.type === 'link' ? r.repo?.url : undefined
    }
    it.each([
      'https://github.com/o/r',
      'https://www.github.com/o/r',
      'https://GitHub.com/o/r/',
      'https://WWW.GITHUB.COM/O/R',
      '  https://github.com/o/r  ',
    ])('%s is stored as https://github.com/o/r', (url) => {
      expect(stored({ owner: 'o', name: 'r', url })).toBe('https://github.com/o/r')
    })
    it('takes the letter case from the owner and name fields, not from what was typed', () => {
      expect(stored({ owner: 'Octo-Cat', name: 'My.Repo', url: 'https://github.com/octo-cat/my.repo' })).toBe('https://github.com/Octo-Cat/My.Repo')
      expect(stored({ owner: 'octo-cat', name: 'my.repo', url: 'https://www.github.com/OCTO-CAT/MY.REPO/' })).toBe('https://github.com/octo-cat/my.repo')
    })
    it('a prompt post repo is canonicalised too, and the other repo fields are kept', () => {
      const r = newPostInputSchema.parse({
        type: 'prompt',
        prompt: 'p',
        repo: { owner: 'o', name: 'r', url: 'https://www.github.com/o/r/', liveUrl: 'https://o.github.io/r', liveUrlSource: 'pages' },
      })
      expect(r.type === 'prompt' && r.repo).toEqual({
        owner: 'o',
        name: 'r',
        url: 'https://github.com/o/r',
        liveUrl: 'https://o.github.io/r',
        liveUrlSource: 'pages',
      })
    })
  })
  describe('repo, snapshot and link preview are strict objects', () => {
    const repo = { owner: 'o', name: 'r', url: 'https://github.com/o/r' }
    const snapshot = { stars: 3, pushedAt: '2026-01-01T00:00:00Z', defaultBranch: 'main', fetchedAt: '2026-01-02T00:00:00Z' }
    const preview = { url: 'https://github.com/o/r', fetchedAt: '2026-01-01T00:00:00Z' }
    const link = (extra: object) => ({ type: 'link', url: 'https://github.com/o/r', ...extra })
    it('accepts them without extra keys', () => {
      expect(ok(link({ repo: { ...repo, snapshot }, preview }))).toBe(true)
    })
    it.each([
      ['repo', link({ repo: { ...repo, forks: 2 } }), ['repo']],
      ['repo.snapshot', link({ repo: { ...repo, snapshot: { ...snapshot, forks: 2 } } }), ['repo', 'snapshot']],
    ])('rejects an unknown key in %s', (_label, input, path) => {
      const r = newPostInputSchema.safeParse(input)
      expect(r.success).toBe(false)
      if (!r.success) expect(r.error.issues).toEqual([expect.objectContaining({ code: 'unrecognized_keys', path })])
    })
    it('rejects an unknown key in a link preview (the stored and returned shape)', () => {
      const r = linkPreviewSchema.safeParse({ ...preview, author: 'x' })
      expect(r.success).toBe(false)
      if (!r.success) expect(r.error.issues).toEqual([expect.objectContaining({ code: 'unrecognized_keys' })])
    })
    it('rejects an unknown key in a prompt post repo', () => {
      expect(ok({ type: 'prompt', prompt: 'p', repo: { ...repo, stars: 3 } })).toBe(false)
    })
  })
  describe('repo snapshot limits and dates', () => {
    const repo = { owner: 'o', name: 'r', url: 'https://github.com/o/r' }
    const base = { stars: 3, pushedAt: '2026-01-01T00:00:00Z', defaultBranch: 'main', fetchedAt: '2026-01-02T00:00:00.000Z' }
    const withSnapshot = (extra: object) => ok({ type: 'link', url: 'https://github.com/o/r', repo: { ...repo, snapshot: { ...base, ...extra } } })
    it.each([
      ['description', 500],
      ['language', 60],
      ['defaultBranch', 255],
    ])('%s holds at most %i code points', (key, max) => {
      expect(withSnapshot({ [key]: '\u{1F600}'.repeat(max) })).toBe(true)
      expect(withSnapshot({ [key]: 'x'.repeat(max + 1) })).toBe(false)
    })
    it.each(['pushedAt', 'fetchedAt'])('%s is an ISO datetime', (key) => {
      expect(withSnapshot({ [key]: '2026-12-07T15:20:00Z' })).toBe(true)
      for (const bad of ['', 'yesterday', '2026-12-07', '2026-02-30T00:00:00Z', 'x'.repeat(10_000)]) {
        expect(withSnapshot({ [key]: bad }), bad.slice(0, 20)).toBe(false)
      }
    })
  })
  describe('repo url must equal https://github.com/<owner>/<name>', () => {
    const repoOk = (repo: object) => ok({ type: 'link', url: 'https://github.com/o/r', repo })
    const withUrl = (url: string, owner = 'o', name = 'r') => repoOk({ owner, name, url })
    it('a different owner or name is rejected', () => {
      expect(withUrl('https://github.com/other/r')).toBe(false)
      expect(withUrl('https://github.com/o/other')).toBe(false)
      expect(withUrl('https://github.com/o/r/extra')).toBe(false)
      expect(withUrl('https://github.com/o')).toBe(false)
      expect(withUrl('https://github.com/')).toBe(false)
      expect(withUrl('https://github.com/o/r.git')).toBe(false)
    })
    it('a port, query or hash is rejected, even an empty one', () => {
      for (const url of ['https://github.com:8443/o/r', 'https://github.com/o/r?tab=readme', 'https://github.com/o/r#readme', 'https://github.com/o/r?', 'https://github.com/o/r#']) {
        expect(withUrl(url), url).toBe(false)
      }
    })
    it('a different letter case and a trailing slash are accepted', () => {
      expect(withUrl('https://github.com/O/R')).toBe(true)
      expect(withUrl('https://GitHub.com/o/r/')).toBe(true)
      expect(withUrl('https://github.com/Octo-Cat/My.Repo', 'octo-cat', 'my.repo')).toBe(true)
    })
    it('the failure is invalid_url on [repo, url]', () => {
      const r = newPostInputSchema.safeParse({
        type: 'link',
        url: 'https://github.com/o/r',
        repo: { owner: 'o', name: 'r', url: 'https://github.com/x/y' },
      })
      expect(r.success).toBe(false)
      if (!r.success) expect(r.error.issues).toEqual([expect.objectContaining({ path: ['repo', 'url'], message: 'invalid_url' })])
    })
    it('the same rule applies to a prompt post repo', () => {
      const prompt = (url: string) => ok({ type: 'prompt', prompt: 'p', repo: { owner: 'o', name: 'r', url } })
      expect(prompt('https://github.com/o/r')).toBe(true)
      expect(prompt('https://github.com/x/y')).toBe(false)
    })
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
  it('a blank prompt has the stable prompt_required code on the prompt path', () => {
    for (const prompt of ['', '   \n \t']) {
      const r = newPostInputSchema.safeParse({ type: 'prompt', prompt })
      expect(r.success).toBe(false)
      if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ['prompt'], message: 'prompt_required' })
    }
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
      locale: 'he',
    }
    expect(okp(patch)).toBe(true)
  })
  it('bio: 160 accepted, 161 rejected', () => {
    expect(okp({ bio: x(LIMITS.bio) })).toBe(true)
    expect(okp({ bio: x(LIMITS.bio + 1) })).toBe(false)
    expect(okp({ bio: '' })).toBe(true)
  })
  it('bio is trimmed: whitespace-only clears it', () => {
    expect(profilePatchSchema.parse({ bio: '  ' })).toEqual({ bio: '' })
    expect(profilePatchSchema.parse({ bio: ' hi ' })).toEqual({ bio: 'hi' })
    expect(okp({ bio: ` ${x(LIMITS.bio)} ` })).toBe(true) // the limit applies after trimming
  })
  it('website: http(s) or empty', () => {
    expect(okp({ website: '' })).toBe(true)
    expect(okp({ website: 'http://a.co' })).toBe(true)
    expect(okp({ website: 'ftp://a.co' })).toBe(false)
    expect(okp({ website: 'maya.dev' })).toBe(false)
  })
  it('website: whitespace-only clears to an empty string, a url is trimmed', () => {
    expect(profilePatchSchema.parse({ website: '   \n ' })).toEqual({ website: '' })
    expect(profilePatchSchema.parse({ website: '  https://a.co  ' })).toEqual({ website: 'https://a.co' })
    expect(okp({ website: 'https://a.co/\u0001' })).toBe(false)
  })
  it('githubUsername: trimmed, no leading, trailing or double hyphens', () => {
    expect(profilePatchSchema.parse({ githubUsername: '  maya-dev  ' })).toEqual({ githubUsername: 'maya-dev' })
    expect(profilePatchSchema.parse({ githubUsername: '   ' })).toEqual({ githubUsername: '' })
    for (const u of ['-a', 'a-', 'a--b', '-', '--']) expect(okp({ githubUsername: u }), u).toBe(false)
    expect(okp({ githubUsername: 'a-b-c' })).toBe(true)
  })
  it('a bad githubUsername and a bad website carry stable codes on their paths', () => {
    const gh = profilePatchSchema.safeParse({ githubUsername: 'a--b' })
    expect(gh.success).toBe(false)
    if (!gh.success) expect(gh.error.issues[0]).toMatchObject({ path: ['githubUsername'], message: 'invalid_github_username' })
    const site = profilePatchSchema.safeParse({ website: 'ftp://a.co' })
    expect(site.success).toBe(false)
    if (!site.success) expect(site.error.issues[0]).toMatchObject({ path: ['website'], message: 'invalid_url' })
  })
  it('githubUsername: 1 to 39 of letters, digits, hyphen', () => {
    expect(okp({ githubUsername: 'a' })).toBe(true)
    expect(okp({ githubUsername: x(39) })).toBe(true)
    expect(okp({ githubUsername: x(40) })).toBe(false)
    expect(okp({ githubUsername: '' })).toBe(true) // '' clears it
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
  it('handle: normalized and validated by handleSchema', () => {
    expect(profilePatchSchema.parse({ handle: ' Maya ' })).toEqual({ handle: 'maya' })
    expect(okp({ handle: 'me' })).toBe(false)
    expect(okp({ handle: 'ab' })).toBe(false)
  })
  it('rejects unknown keys such as avatar', () => {
    expect(okp({ avatar: 'x', displayName: 'Maya' })).toBe(false)
  })
  it('locale is en or he', () => {
    expect(okp({ locale: 'en' })).toBe(true)
    expect(okp({ locale: 'fr' })).toBe(false)
  })
})

describe('LIMITS', () => {
  it('match the spec values, with no upload limits left', () => {
    expect(LIMITS).toEqual({
      caption: 5000,
      prompt: 20000,
      output: 20000,
      code: 20000,
      language: 30,
      model: 60,
      comment: 2000,
      bio: 160,
      displayName: 60,
      handleMin: 3,
      handleMax: 30,
      passwordMin: 8,
      feedPageMax: 50,
      cursorMax: 300,
      repoDescription: 500,
      repoLanguage: 60,
      repoBranch: 255,
      linkTitle: 300,
      linkDescription: 500,
      linkSiteName: 100,
      linkUrl: 2048,
    })
    expect(RESERVED_HANDLES).toEqual(['me', 'admin', 'api', 'settings', 'welcome', 'onboarding'])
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
    for (const code of ['not_found', 'forbidden', 'invalid', 'conflict', 'quota', 'unauthenticated', 'rate_limited', 'offline', 'server'] as const) {
      expect(new DataError(code).code).toBe(code)
    }
  })
  it('carries an optional reason', () => {
    const e = new DataError('conflict', 'taken', 'handle_taken')
    expect(e.reason).toBe('handle_taken')
    expect(e.message).toBe('taken')
    expect(new DataError('invalid').reason).toBeUndefined()
    expect(new DataError('server', undefined, 'timeout').message).toBe('server')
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

describe('handleSchema', () => {
  const okh = (h: unknown) => handleSchema.safeParse(h).success
  it('trims and lowercases', () => {
    expect(handleSchema.parse('Maya')).toBe('maya')
    expect(handleSchema.parse('  MAYA-Rosen-2 ')).toBe('maya-rosen-2')
  })
  it('accepts 3 to 30 lowercase letters, digits and single hyphens', () => {
    expect(okh('maya-rosen-2')).toBe(true)
    expect(okh('abc')).toBe(true)
    expect(okh('a'.repeat(30))).toBe(true)
  })
  it('rejects too short and too long', () => {
    expect(okh('ab')).toBe(false)
    expect(okh('a'.repeat(31))).toBe(false)
    expect(okh('')).toBe(false)
  })
  it('rejects leading, trailing and double hyphens and other characters', () => {
    for (const h of ['-maya', 'maya-', 'ma--ya', 'maya_r', 'ma ya', 'maya.r', 'מאיה', 'maya/x', 'mayа']) {
      expect(okh(h), h).toBe(false)
    }
  })
  it('rejects every reserved handle, in any case', () => {
    for (const h of RESERVED_HANDLES) {
      expect(okh(h), h).toBe(false)
      expect(okh(h.toUpperCase()), h.toUpperCase()).toBe(false)
    }
    expect(okh('me')).toBe(false)
    expect(okh('mee')).toBe(true)
  })
  it('failures carry stable codes', () => {
    const bad = handleSchema.safeParse('ma--ya')
    expect(bad.success).toBe(false)
    if (!bad.success) expect(bad.error.issues[0]).toMatchObject({ message: 'invalid_handle' })
    const reserved = handleSchema.safeParse('admin')
    expect(reserved.success).toBe(false)
    if (!reserved.success) expect(reserved.error.issues[0]).toMatchObject({ message: 'reserved_handle' })
  })
})

describe('postPatchSchema', () => {
  const okp = (p: unknown) => postPatchSchema.safeParse(p).success
  it('accepts an empty patch and each editable field', () => {
    const patch: PostPatch = { caption: 'c', prompt: 'p', model: 'm', output: 'o', url: 'https://a.co' }
    expect(okp({})).toBe(true)
    expect(okp(patch)).toBe(true)
    expect(okp({ caption: '' })).toBe(true)
  })
  it('applies the post limits in code points', () => {
    expect(okp({ caption: emoji(LIMITS.caption) })).toBe(true)
    expect(okp({ caption: emoji(LIMITS.caption + 1) })).toBe(false)
    expect(okp({ prompt: x(LIMITS.prompt) })).toBe(true)
    expect(okp({ prompt: x(LIMITS.prompt + 1) })).toBe(false)
    expect(okp({ model: emoji(LIMITS.model + 1) })).toBe(false)
    expect(okp({ output: x(LIMITS.output + 1) })).toBe(false)
  })
  it('a blank prompt is rejected with prompt_required', () => {
    const r = postPatchSchema.safeParse({ prompt: '  ' })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ['prompt'], message: 'prompt_required' })
  })
  it('url is a clean http(s) url, trimmed', () => {
    expect(postPatchSchema.parse({ url: '  https://a.co/x ' })).toEqual({ url: 'https://a.co/x' })
    for (const url of ['ftp://a.co', 'javascript:1', 'a.co', 'https://a.co/\u0001', '']) expect(okp({ url }), url).toBe(false)
  })
  it('rejects unknown keys', () => {
    expect(okp({ type: 'text' })).toBe(false)
    expect(okp({ removeMediaIds: [] })).toBe(false)
  })
})

describe('feedQuerySchema', () => {
  const base = { tab: 'everyone', filter: 'all' } as const
  it('defaults limit to 10 and keeps a cursor', () => {
    const q: FeedQuery = feedQuerySchema.parse(base)
    expect(q).toEqual({ tab: 'everyone', filter: 'all', limit: 10 })
    expect(feedQuerySchema.parse({ ...base, limit: 25, before: 'abc' })).toEqual({ ...base, limit: 25, before: 'abc' })
  })
  it('limit is an integer from 1 to 50', () => {
    for (const limit of [1, 50]) expect(feedQuerySchema.safeParse({ ...base, limit }).success, String(limit)).toBe(true)
    for (const limit of [0, 51, -1, 1.5, '10', NaN]) expect(feedQuerySchema.safeParse({ ...base, limit }).success, String(limit)).toBe(false)
  })
  it('tab and filter are enums', () => {
    expect(feedQuerySchema.safeParse({ tab: 'friends', filter: 'projects' }).success).toBe(true)
    expect(feedQuerySchema.safeParse({ tab: 'all', filter: 'all' }).success).toBe(false)
    expect(feedQuerySchema.safeParse({ tab: 'everyone', filter: 'videos' }).success).toBe(false)
    expect(feedQuerySchema.safeParse({}).success).toBe(false)
  })
  it('`before` is capped by LIMITS.cursorMax, the same cap decodeCursor uses', () => {
    expect(feedQuerySchema.safeParse({ ...base, before: 'a'.repeat(LIMITS.cursorMax) }).success).toBe(true)
    expect(feedQuerySchema.safeParse({ ...base, before: 'a'.repeat(LIMITS.cursorMax + 1) }).success).toBe(false)
  })
  it('before is a non-empty string, and unknown keys are rejected', () => {
    expect(feedQuerySchema.safeParse({ ...base, before: '' }).success).toBe(false)
    expect(feedQuerySchema.safeParse({ ...base, before: 'a'.repeat(301) }).success).toBe(false)
    expect(feedQuerySchema.safeParse({ ...base, page: 2 }).success).toBe(false)
  })
})

describe('postImagesSchema (IM.8)', () => {
  const imgs = (n: number) => Array.from({ length: n }, (_, i) => ({ mediaId: `m${i}` }))

  it('accepts 1 to 4 images in order and keeps an alt text trimmed', () => {
    for (const n of [1, 2, 3, 4]) expect(postImagesSchema.safeParse(imgs(n)).success).toBe(true)
    expect(postImagesSchema.parse([{ mediaId: 'a', alt: '  A chart  ' }, { mediaId: 'b' }])).toEqual([{ mediaId: 'a', alt: 'A chart' }, { mediaId: 'b' }])
  })

  it('drops an empty alt, and refuses none, five, a repeated id, an unknown key or a missing id', () => {
    expect(postImagesSchema.parse([{ mediaId: 'a', alt: '   ' }])).toEqual([{ mediaId: 'a' }])
    expect(postImagesSchema.safeParse([]).success).toBe(false)
    expect(postImagesSchema.safeParse(imgs(5)).success).toBe(false)
    expect(postImagesSchema.safeParse([{ mediaId: 'a' }, { mediaId: 'a' }]).success).toBe(false)
    expect(postImagesSchema.safeParse([{ mediaId: 'a', url: 'https://x.test/a.png' }]).success).toBe(false)
    expect(postImagesSchema.safeParse([{ alt: 'x' }]).success).toBe(false)
  })

  it('counts the alt in code points: 500 emoji pass, 501 fail', () => {
    expect(postImagesSchema.safeParse([{ mediaId: 'a', alt: emoji(500) }]).success).toBe(true)
    expect(postImagesSchema.safeParse([{ mediaId: 'a', alt: emoji(501) }]).success).toBe(false)
  })

  it('a new post takes images (IM.10): 1 to 4 on an image post, 0 to 4 on a prompt or link post, none on text or video', () => {
    expect(ok({ type: 'image', images: [{ mediaId: 'a' }] })).toBe(true)
    expect(ok({ type: 'image', caption: 'x', images: imgs(4) })).toBe(true)
    expect(ok({ type: 'image' })).toBe(false)
    expect(ok({ type: 'image', images: [] })).toBe(false)
    expect(ok({ type: 'image', images: imgs(5) })).toBe(false)
    expect(ok({ type: 'prompt', prompt: 'p', images: [{ mediaId: 'a' }] })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', images: [] })).toBe(true)
    expect(ok({ type: 'prompt', prompt: 'p', images: imgs(5) })).toBe(false)
    expect(ok({ type: 'link', url: 'https://a.co', images: imgs(4) })).toBe(true)
    expect(ok({ type: 'link', url: 'https://a.co', images: imgs(5) })).toBe(false)
    expect(ok({ type: 'text', caption: 'a', images: imgs(1) })).toBe(false)
  })

  it('an edit takes a whole image list of 0 to 4, and a profile patch takes an avatar id or null', () => {
    expect(postPatchSchema.safeParse({ images: [] }).success).toBe(true)
    expect(postPatchSchema.safeParse({ images: imgs(4) }).success).toBe(true)
    expect(postPatchSchema.safeParse({ images: imgs(5) }).success).toBe(false)
    expect(postPatchSchema.safeParse({ images: [{ mediaId: 'a' }, { mediaId: 'a' }] }).success).toBe(false)
    expect(profilePatchSchema.safeParse({ avatarMediaId: 'abc' }).success).toBe(true)
    expect(profilePatchSchema.safeParse({ avatarMediaId: null }).success).toBe(true)
    expect(profilePatchSchema.safeParse({ avatarMediaId: '' }).success).toBe(false)
    expect(profilePatchSchema.safeParse({ avatarMediaId: 5 }).success).toBe(false)
  })
})

describe('mention tokens in captions and comments (IM-spec §4)', () => {
  const token = '<@01ARZ3NDEKTSV4RRFFQ69G5FAV>' // 29 characters stored, at least 4 shown
  it('counts a token as its shortest display, so a long stored token does not use up the limit', () => {
    expect(ok({ type: 'text', caption: x(4996) + token })).toBe(true) // 5,000 at the shortest
    expect(ok({ type: 'text', caption: x(4997) + token })).toBe(false)
    expect(commentBodySchema.safeParse(x(1996) + token).success).toBe(true)
    expect(commentBodySchema.safeParse(x(1997) + token).success).toBe(false)
    expect(postPatchSchema.safeParse({ caption: x(4996) + token }).success).toBe(true)
  })
  it('still counts a hand-typed token that is not a token as plain text', () => {
    expect(ok({ type: 'text', caption: x(4980) + '<@bogus>' + x(13) })).toBe(false)
  })
})

describe('code posts (MK-spec §1)', () => {
  const code = (over: Record<string, unknown> = {}) => ({ type: 'code', code: 'const a = 1', ...over })

  it('accepts the minimum and the full post', () => {
    expect(ok(code())).toBe(true)
    expect(
      ok(
        code({
          caption: 'A tiny helper',
          language: 'TypeScript',
          sourceUrl: 'https://github.com/o/r/blob/main/a.ts',
          images: [{ mediaId: 'm1', alt: 'screenshot' }],
        }),
      ),
    ).toBe(true)
  })

  it('keeps the code byte for byte: tabs, trailing spaces, CRLF, blank lines, a trailing newline and an RLM', () => {
    const text = '\n\tif (a) {  \r\n\t\treturn 1\u200F // שלום\r\n\t}\n'
    const parsed = newPostInputSchema.parse(code({ code: text }))
    expect(parsed.type === 'code' && parsed.code).toBe(text)
  })

  it('refuses code that is empty or only whitespace with code_required', () => {
    for (const c of ['', '   ', '\n\t\r\n']) {
      const r = newPostInputSchema.safeParse(code({ code: c }))
      expect(r.success).toBe(false)
      expect(r.error?.issues[0].message).toBe('code_required')
    }
    expect(ok({ type: 'code' })).toBe(false)
  })

  it('counts code points: 20,000 with emoji pass, 20,001 are refused', () => {
    expect(LIMITS.code).toBe(20000)
    expect(ok(code({ code: emoji(20000) }))).toBe(true)
    expect(ok(code({ code: emoji(20001) }))).toBe(false)
  })

  it('refuses a U+0000 in the code (jsonb cannot hold it)', () => {
    const r = newPostInputSchema.safeParse(code({ code: 'a\u0000b' }))
    expect(r.success).toBe(false)
    expect(r.error?.issues[0].message).toBe('invalid_code')
    expect(postPatchSchema.safeParse({ code: 'a\u0000b' }).success).toBe(false)
  })

  it('trims the language, refuses 31 characters, and drops an empty one', () => {
    expect(LIMITS.language).toBe(30)
    expect(ok(code({ language: x(30) }))).toBe(true)
    expect(ok(code({ language: x(31) }))).toBe(false)
    const parsed = newPostInputSchema.parse(code({ language: '  Rust  ' }))
    expect(parsed.type === 'code' && parsed.language).toBe('Rust')
    const empty = newPostInputSchema.parse(code({ language: '  ', sourceUrl: '' }))
    expect(empty).toEqual({ type: 'code', code: 'const a = 1' })
    expect(ok(code({ language: 'a\nb' }))).toBe(false)
  })

  it('takes a github.com or gist.github.com source address only', () => {
    expect(ok(code({ sourceUrl: 'https://github.com/o/r' }))).toBe(true)
    expect(ok(code({ sourceUrl: 'https://www.github.com/o/r/blob/main/a.ts#L3' }))).toBe(true)
    expect(ok(code({ sourceUrl: 'https://gist.github.com/maya/abc123' }))).toBe(true)
    expect(ok(code({ sourceUrl: 'https://gitlab.com/o/r' }))).toBe(false)
    expect(ok(code({ sourceUrl: 'http://github.com/o/r' }))).toBe(false)
    expect(ok(code({ sourceUrl: 'https://github.com.evil.example/o/r' }))).toBe(false)
    expect(ok(code({ sourceUrl: 'https://user@github.com/o/r' }))).toBe(false)
    expect(ok(code({ sourceUrl: 'https://github.com:8443/o/r' }))).toBe(false)
    expect(ok(code({ sourceUrl: 'https://github.com/' }))).toBe(false)
    expect(ok(code({ sourceUrl: 'not a url' }))).toBe(false)
    expect(ok(code({ sourceUrl: 'https://gist.github.com/\u200Bmaya' }))).toBe(false)
  })

  it('takes 0 to 4 images and refuses a duplicate or a fifth', () => {
    expect(ok(code({ images: [] }))).toBe(true)
    expect(ok(code({ images: [1, 2, 3, 4].map((n) => ({ mediaId: `m${n}` })) }))).toBe(true)
    expect(ok(code({ images: [1, 2, 3, 4, 5].map((n) => ({ mediaId: `m${n}` })) }))).toBe(false)
    expect(ok(code({ images: [{ mediaId: 'm' }, { mediaId: 'm' }] }))).toBe(false)
  })

  it('refuses keys of other types', () => {
    expect(ok(code({ prompt: 'p' }))).toBe(false)
    expect(ok(code({ repo: { owner: 'o', name: 'r', url: 'https://github.com/o/r' } }))).toBe(false)
  })
})

describe('listing in a new post (MK-spec §2)', () => {
  const listing = { title: 'Debounce', category: 'code_snippets', tags: ['React', 'react'] }

  it('is accepted on prompt, code and link posts, with the tags normalised', () => {
    for (const body of [
      { type: 'prompt', prompt: 'p' },
      { type: 'code', code: 'a' },
      { type: 'link', url: 'https://github.com/o/r', repo: { owner: 'o', name: 'r', url: 'https://github.com/o/r' } },
    ]) {
      const parsed = newPostInputSchema.parse({ ...body, listing })
      expect(parsed.listing).toEqual({ title: 'Debounce', category: 'code_snippets', tags: ['react'] })
    }
  })

  it('is refused on text, video and image posts', () => {
    expect(ok({ type: 'text', caption: 'a', listing })).toBe(false)
    expect(ok({ ...yt('dQw4w9WgXcQ'), listing })).toBe(false)
    expect(ok({ type: 'image', images: [{ mediaId: 'm' }], listing })).toBe(false)
  })

  it('is validated: an invalid listing refuses the post', () => {
    expect(ok({ type: 'code', code: 'a', listing: { ...listing, title: '' } })).toBe(false)
    expect(ok({ type: 'code', code: 'a', listing: { ...listing, tags: ['a', 'b', 'c', 'd', 'e', 'f'] } })).toBe(false)
  })
})

describe('postPatchSchema: code fields', () => {
  it('takes code, language and sourceUrl', () => {
    expect(postPatchSchema.safeParse({ code: 'a', language: 'Go', sourceUrl: 'https://gist.github.com/m/1' }).success).toBe(true)
  })

  it('keeps the whitespace of code and refuses empty code', () => {
    expect(postPatchSchema.parse({ code: '\tx  \r\n' }).code).toBe('\tx  \r\n')
    expect(postPatchSchema.safeParse({ code: '  ' }).success).toBe(false)
  })

  it('refuses a 20,001 code points text, a 31 characters language and a gitlab address', () => {
    expect(postPatchSchema.safeParse({ code: emoji(20001) }).success).toBe(false)
    expect(postPatchSchema.safeParse({ language: x(31) }).success).toBe(false)
    expect(postPatchSchema.safeParse({ sourceUrl: 'https://gitlab.com/o/r' }).success).toBe(false)
  })

  it('lets an empty language or source address clear the field', () => {
    expect(postPatchSchema.parse({ language: '', sourceUrl: '' })).toEqual({ language: '', sourceUrl: '' })
  })
})

describe('reactionSchema (UX-spec §9.1)', () => {
  it('accepts the six ids and nothing else', () => {
    for (const r of ['like', 'laugh', 'wow', 'fire', 'celebrate', 'insight']) expect(reactionSchema.safeParse(r).success).toBe(true)
    for (const bad of ['love', '', 'Like', 1, null]) expect(reactionSchema.safeParse(bad).success).toBe(false)
  })
})
