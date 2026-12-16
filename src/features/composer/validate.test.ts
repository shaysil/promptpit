import { describe, expect, it } from 'vitest'
import type { ListingDraft } from '@shared/domain/types.ts'
import { EMPTY_LISTING, EMPTY_STATE, buildInput, effectiveType, fieldErrors, isBlank, issueError, readyImages, type ComposerImage, type ComposerState } from './validate'

const state = (type: ComposerState['type'], caption = '', fields: Record<string, string> = {}): ComposerState => ({ type, caption, fields, images: [] })

describe('text posts', () => {
  it('need words', () => {
    expect(fieldErrors(state('text', '  '))).toEqual({ caption: 'composer.error.captionRequired' })
    expect(buildInput(state('text', '  Hi  '))).toEqual({ type: 'text', caption: 'Hi' })
  })
})

describe('video posts', () => {
  it('need a YouTube or Vimeo link, and the caption is optional', () => {
    expect(fieldErrors(state('video', '', { video: 'https://example.com/v.mp4' }))).toEqual({ video: 'composer.error.video' })
    const url = 'https://vimeo.com/76979871/abc123'
    expect(buildInput(state('video', '', { video: url }))).toEqual({ type: 'video', video: { source: 'vimeo', id: '76979871', url } })
  })
})

describe('link posts', () => {
  it('keep a GitHub repository as a repo, with the live site the author added', () => {
    const fields = { url: 'https://github.com/a/b/tree/main', liveUrl: 'https://b.example' }
    expect(buildInput(state('link', 'Look', fields))).toEqual({
      type: 'link',
      caption: 'Look',
      url: 'https://github.com/a/b/tree/main',
      repo: { owner: 'a', name: 'b', url: 'https://github.com/a/b', liveUrl: 'https://b.example', liveUrlSource: 'author' },
    })
  })
  it('refuse a live site that is not a web address', () => {
    expect(fieldErrors(state('link', '', { url: 'https://github.com/a/b', liveUrl: 'nope' }))).toEqual({ liveUrl: 'composer.error.liveUrl' })
  })
})

describe('the link preview', () => {
  it('is never part of the request: the server reads the page itself (SPEC §6.6)', () => {
    expect(buildInput(state('link', '', { url: 'https://site.test/a?x=1' }))).toEqual({ type: 'link', url: 'https://site.test/a?x=1' })
  })
})

describe('the live site', () => {
  it('is only checked while the link names a repository', () => {
    // No repository in the Link field: the stale live site is not sent and does not block the post.
    expect(fieldErrors(state('link', '', { url: 'https://example.com', liveUrl: 'nope' }))).toEqual({})
    expect(buildInput(state('link', '', { url: 'https://example.com', liveUrl: 'nope' }))).toEqual({ type: 'link', url: 'https://example.com' })
    // Switching the type leaves it behind too: a prompt with no repository.
    expect(fieldErrors(state('prompt', '', { prompt: 'p', liveUrl: 'nope', url: 'https://github.com/a/b' }))).toEqual({})
    expect(buildInput(state('prompt', '', { prompt: 'p', liveUrl: 'nope' }))).toEqual({ type: 'prompt', prompt: 'p' })
    // With a repository it is checked.
    expect(fieldErrors(state('prompt', '', { prompt: 'p', repo: 'https://github.com/a/b', liveUrl: 'nope' }))).toEqual({ liveUrl: 'composer.error.liveUrl' })
    expect(buildInput(state('prompt', '', { prompt: 'p', repo: 'https://github.com/a/b', liveUrl: 'nope' }))).toBeNull()
  })

  it('is ignored while GitHub found a live site for the repository named now (fix round 1, I1)', () => {
    const typed = state('link', '', { url: 'https://github.com/mdn/dom-examples', liveUrl: 'nope' })
    const found = { liveDetectedFor: 'mdn/dom-examples' }
    expect(fieldErrors(typed, found)).toEqual({})
    expect(buildInput(typed, found)).toEqual({ type: 'link', url: 'https://github.com/mdn/dom-examples', repo: { owner: 'mdn', name: 'dom-examples', url: 'https://github.com/mdn/dom-examples' } })
    // Any letter case of the same repository.
    expect(buildInput(state('link', '', { url: 'https://github.com/MDN/Dom-Examples', liveUrl: 'https://x.example' }), found)).not.toHaveProperty('repo.liveUrl')
    // A site detected for another repository does not hide this one's.
    expect(fieldErrors(state('link', '', { url: 'https://github.com/a/b', liveUrl: 'nope' }), found)).toEqual({ liveUrl: 'composer.error.liveUrl' })
  })
})

describe('what the schema refuses always has a visible message', () => {
  it('maps an address the client once accepted to the field that holds it', () => {
    const id = 'dQw4w9WgXcQ'
    expect(fieldErrors(state('link', '', { url: 'https://user:pw@a.example/x' }))).toEqual({ url: 'composer.error.url' })
    expect(fieldErrors(state('video', '', { video: `https://m.vimeo.com/76979871` }))).toEqual({ video: 'composer.error.video' })
    expect(fieldErrors(state('video', '', { video: `https://www.youtu.be/${id}` }))).toEqual({ video: 'composer.error.video' })
    expect(fieldErrors(state('prompt', '', { prompt: 'p', repo: 'https://github.com/a/b', liveUrl: 'https://a.example/\u200Bx' }))).toEqual({
      liveUrl: 'composer.error.liveUrl',
    })
  })

  it('says where a schema issue goes, with a general message when no field message fits', () => {
    expect(issueError('link', ['repo', 'url'])).toEqual(['url', 'composer.error.url'])
    expect(issueError('prompt', ['repo', 'url'])).toEqual(['repo', 'composer.error.repo'])
    expect(issueError('prompt', ['repo', 'liveUrl'])).toEqual(['liveUrl', 'composer.error.liveUrl'])
    expect(issueError('video', ['video', 'id'])).toEqual(['video', 'composer.error.video'])
    expect(issueError('prompt', ['model'])).toEqual(['model', 'composer.error.invalid'])
    expect(issueError('text', [])).toEqual(['caption', 'composer.error.invalid'])
    expect(issueError('link', [])).toEqual(['url', 'composer.error.invalid'])
  })
})

describe('prompt posts', () => {
  it('require the prompt text', () => {
    expect(fieldErrors(state('prompt', 'caption only'))).toEqual({ prompt: 'composer.error.promptRequired' })
    expect(buildInput(state('prompt', '', { prompt: '   ' }))).toBeNull()
  })
  it('send the prompt with model, output and repo', () => {
    expect(
      buildInput(state('prompt', '', { prompt: 'Do it\n', model: ' Custom X ', output: '# out', repo: 'https://github.com/a/b' })),
    ).toEqual({
      type: 'prompt',
      prompt: 'Do it',
      model: 'Custom X',
      output: '# out',
      repo: { owner: 'a', name: 'b', url: 'https://github.com/a/b' },
    })
  })
  it('refuse a model past 60 characters and a repo that is not a repository', () => {
    expect(fieldErrors(state('prompt', '', { prompt: 'p', model: 'x'.repeat(61), repo: 'https://github.com/a' }))).toEqual({
      model: 'composer.error.tooLong',
      repo: 'composer.error.repo',
    })
  })
})

describe('isBlank', () => {
  it('is true only with nothing typed anywhere', () => {
    expect(isBlank(EMPTY_STATE)).toBe(true)
    expect(isBlank(state('prompt', ' ', { prompt: '  ' }))).toBe(true)
    expect(isBlank(state('video', '', { video: 'x' }))).toBe(false)
  })
})

describe('images', () => {
  const image = (mediaId: string, extra: Partial<ComposerImage> = {}): ComposerImage => ({ key: mediaId, status: 'ready', progress: 1, mediaId, alt: '', ...extra })
  const withImages = (type: ComposerState['type'], images: ComposerImage[], caption = '', fields: Record<string, string> = {}): ComposerState => ({ type, caption, fields, images })

  it('sends an Image post with its caption and the uploaded images in order, descriptions trimmed and empty ones left out', () => {
    const state = withImages('image', [image('m1', { alt: '  A cat  ' }), image('m2', { alt: '   ' })], ' Hi ')
    expect(buildInput(state)).toEqual({ type: 'image', caption: 'Hi', images: [{ mediaId: 'm1', alt: 'A cat' }, { mediaId: 'm2' }] })
    expect(readyImages(state)).toEqual([{ mediaId: 'm1', alt: 'A cat' }, { mediaId: 'm2' }])
  })

  it('needs at least one image, and every image uploaded', () => {
    expect(fieldErrors(withImages('image', []))).toEqual({ images: 'composer.error.images' })
    expect(buildInput(withImages('image', []))).toBeNull()
    for (const status of ['processing', 'uploading', 'failed'] as const) {
      const state = withImages('image', [image('m1'), { key: 'k', status, progress: 0.4, alt: '' }])
      expect(fieldErrors(state)).toEqual({ images: 'composer.error.images' })
      expect(buildInput(state)).toBeNull()
    }
  })

  it('reads a text post with images as an Image post, so a caption is not required', () => {
    const state = withImages('text', [image('m1')])
    expect(effectiveType(state)).toBe('image')
    expect(buildInput(state)).toEqual({ type: 'image', images: [{ mediaId: 'm1' }] })
    expect(effectiveType(withImages('text', []))).toBe('text')
  })

  it('adds images to a Prompt and a Link post as they are, and none when there are none', () => {
    expect(buildInput(withImages('prompt', [image('m1')], '', { prompt: 'Do it' }))).toEqual({ type: 'prompt', prompt: 'Do it', images: [{ mediaId: 'm1' }] })
    expect(buildInput(withImages('link', [image('m1')], '', { url: 'https://a.example/x' }))).toEqual({ type: 'link', url: 'https://a.example/x', images: [{ mediaId: 'm1' }] })
    expect(buildInput(withImages('prompt', [], '', { prompt: 'Do it' }))).toEqual({ type: 'prompt', prompt: 'Do it' })
    // An image still on its way blocks a Prompt post as well.
    expect(fieldErrors(withImages('prompt', [{ key: 'k', status: 'uploading', progress: 0.1, alt: '' }], '', { prompt: 'Do it' }))).toEqual({ images: 'composer.error.images' })
  })

  it('keeps the images unsent on a Video post and does not let them block it', () => {
    const url = 'https://youtu.be/dQw4w9WgXcQ'
    const state = withImages('video', [image('m1'), { key: 'k', status: 'failed', progress: 0, alt: '' }], '', { video: url })
    expect(fieldErrors(state)).toEqual({})
    expect(buildInput(state)).toEqual({ type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url } })
  })

  it('counts an image as content, so there is a draft to discard', () => {
    expect(isBlank(EMPTY_STATE)).toBe(true)
    expect(isBlank(withImages('image', [image('m1')]))).toBe(false)
  })

  it('names the images field for a schema issue on them', () => {
    expect(issueError('image', ['images'])).toEqual(['images', 'composer.error.images'])
    expect(issueError('prompt', ['images', 0, 'alt'])).toEqual(['images', 'composer.error.images'])
  })
})

describe('code posts', () => {
  const code = (fields: Record<string, string>, caption = ''): ComposerState => state('code', caption, fields)

  it('need code that is not blank', () => {
    expect(fieldErrors(code({}))).toEqual({ code: 'composer.error.codeRequired' })
    expect(fieldErrors(code({ code: ' \n\t ' }))).toEqual({ code: 'composer.error.codeRequired' })
    expect(buildInput(code({ code: '  \n' }))).toBeNull()
  })
  it('send the code as typed: tabs, trailing spaces, CRLF, a leading blank line and the final newline', () => {
    const typed = '\n\tconst a = 1  \r\n\t// שלום ‏\n'
    expect(buildInput(code({ code: typed, language: ' TypeScript ', sourceUrl: ' https://gist.github.com/a/b ' }, ' Why '))).toEqual({
      type: 'code',
      caption: 'Why',
      code: typed,
      language: 'TypeScript',
      sourceUrl: 'https://gist.github.com/a/b',
    })
    expect(buildInput(code({ code: 'x', language: '  ', sourceUrl: '' }))).toEqual({ type: 'code', code: 'x' })
  })
  it('count the limit in code points: 20,000 emoji are fine, 20,001 are not', () => {
    expect(fieldErrors(code({ code: '😀'.repeat(20000) }))).toEqual({})
    expect(fieldErrors(code({ code: '😀'.repeat(20001) }))).toEqual({ code: 'composer.error.tooLong' })
  })
  it('refuse a NUL character with its own message', () => {
    expect(fieldErrors(code({ code: 'a\u0000b' }))).toEqual({ code: 'composer.error.invalidCode' })
  })
  it('refuse a language past 30 characters and a source that is not GitHub or a gist', () => {
    expect(fieldErrors(code({ code: 'x', language: 'a'.repeat(31) }))).toEqual({ language: 'composer.error.tooLong' })
    expect(fieldErrors(code({ code: 'x', sourceUrl: 'https://gitlab.com/a/b' }))).toEqual({ sourceUrl: 'composer.error.sourceUrl' })
    expect(fieldErrors(code({ code: 'x', sourceUrl: 'https://github.com/a/b/blob/main/x.ts' }))).toEqual({})
  })
  it('take images, kept as they are', () => {
    const image: ComposerImage = { key: 'k', status: 'ready', progress: 1, mediaId: 'm1', alt: '' }
    expect(buildInput({ ...code({ code: 'x' }), images: [image] })).toEqual({ type: 'code', code: 'x', images: [{ mediaId: 'm1' }] })
  })
  it('map the schema messages for the code to its field', () => {
    expect(issueError('code', ['code'], 'code_required')).toEqual(['code', 'composer.error.codeRequired'])
    expect(issueError('code', ['code'], 'invalid_code')).toEqual(['code', 'composer.error.invalidCode'])
    expect(issueError('code', ['language'])).toEqual(['language', 'composer.error.invalid'])
    expect(issueError('code', ['sourceUrl'])).toEqual(['sourceUrl', 'composer.error.sourceUrl'])
    expect(issueError('code', [])).toEqual(['code', 'composer.error.invalid'])
  })
})

describe('the listing of a post', () => {
  const listing = (extra: Partial<ListingDraft> = {}): ListingDraft => ({ ...EMPTY_LISTING, on: true, title: ' My helper ', category: 'code_snippets', tags: ['react'], notes: ' how to use ', ...extra })
  const withListing = (type: ComposerState['type'], fields: Record<string, string>, draft: ListingDraft): ComposerState => ({ ...state(type, '', fields), listing: draft })

  it('is sent with a prompt, a code post and a link to a repository, trimmed', () => {
    const sent = { title: 'My helper', category: 'code_snippets', tags: ['react'], notes: 'how to use' }
    expect(buildInput(withListing('code', { code: 'x' }, listing()))).toEqual({ type: 'code', code: 'x', listing: sent })
    expect(buildInput(withListing('prompt', { prompt: 'p' }, listing()))).toMatchObject({ type: 'prompt', listing: sent })
    expect(buildInput(withListing('link', { url: 'https://github.com/a/b' }, listing()))).toMatchObject({ type: 'link', listing: sent })
  })
  it('is left out without notes, while the switch is off, and for a post that cannot be listed', () => {
    expect(buildInput(withListing('code', { code: 'x' }, listing({ notes: ' ' })))).toEqual({
      type: 'code',
      code: 'x',
      listing: { title: 'My helper', category: 'code_snippets', tags: ['react'] },
    })
    expect(buildInput(withListing('code', { code: 'x' }, listing({ on: false })))).toEqual({ type: 'code', code: 'x' })
    expect(buildInput({ ...withListing('text', {}, listing()), caption: 'hi' })).toEqual({ type: 'text', caption: 'hi' })
    // A link without a repository has nothing to list, and is not blocked by listing fields it does not show.
    expect(buildInput(withListing('link', { url: 'https://example.com' }, listing({ title: '' })))).toEqual({ type: 'link', url: 'https://example.com' })
  })
  it('blocks Post until the title and category are there, and Templates needs a template repository', () => {
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ title: '  ' })))).toEqual({ listingTitle: 'composer.error.listingTitle' })
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ category: '' })))).toEqual({ listingCategory: 'composer.error.listingCategory' })
    expect(buildInput(withListing('code', { code: 'x' }, listing({ title: '' })))).toBeNull()
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ category: 'templates' })))).toEqual({ listingCategory: 'composer.error.listingCategory' })
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ category: 'templates' })), { isTemplate: true })).toEqual({})
  })
  it('limits the title to 80 characters and the notes to 2,000, in code points', () => {
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ title: '😀'.repeat(80) })))).toEqual({})
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ title: '😀'.repeat(81) })))).toEqual({ listingTitle: 'composer.error.tooLong' })
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ notes: 'a'.repeat(2001) })))).toEqual({ listingNotes: 'composer.error.tooLong' })
  })
  it('refuses a tag that is not a tag, and a sixth tag', () => {
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ tags: ['C#'] })))).toEqual({ listingTags: 'composer.error.tagInvalid' })
    expect(fieldErrors(withListing('code', { code: 'x' }, listing({ tags: ['a', 'b', 'c', 'd', 'e', 'f'] })))).toEqual({ listingTags: 'composer.error.invalid' })
  })
  it('maps the schema issues of the listing to its fields', () => {
    expect(issueError('code', ['listing', 'title'])).toEqual(['listingTitle', 'composer.error.listingTitle'])
    expect(issueError('code', ['listing', 'category'])).toEqual(['listingCategory', 'composer.error.listingCategory'])
    expect(issueError('code', ['listing', 'tags'], 'invalid_tag')).toEqual(['listingTags', 'composer.error.tagInvalid'])
    expect(issueError('code', ['listing', 'notes'])).toEqual(['listingNotes', 'composer.error.invalid'])
  })
  it('counts as content, so a form with only the switch on has a draft to discard', () => {
    expect(isBlank({ ...EMPTY_STATE, listing: EMPTY_LISTING })).toBe(true)
    expect(isBlank({ ...EMPTY_STATE, listing: { ...EMPTY_LISTING, on: true } })).toBe(false)
    expect(isBlank({ ...EMPTY_STATE, listing: { ...EMPTY_LISTING, tags: ['x'] } })).toBe(false)
  })
})
