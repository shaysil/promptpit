import { describe, expect, it } from 'vitest'
import { EMPTY_STATE, buildInput, fieldErrors, isBlank, repoRefFromUrl, type ComposerState } from './validate'

const state = (type: ComposerState['type'], caption = '', fields: Record<string, string> = {}): ComposerState => ({ type, caption, fields })

describe('repoRefFromUrl', () => {
  it('gives the canonical repo address', () => {
    expect(repoRefFromUrl('https://github.com/a/b/tree/main')).toEqual({ owner: 'a', name: 'b', url: 'https://github.com/a/b' })
    expect(repoRefFromUrl('https://github.com/a')).toBeNull()
  })
})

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
