import { describe, expect, it } from 'vitest'
import { EMPTY_STATE, buildInput, fieldErrors, isBlank, issueError, type ComposerState } from './validate'

const state = (type: ComposerState['type'], caption = '', fields: Record<string, string> = {}): ComposerState => ({ type, caption, fields })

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
