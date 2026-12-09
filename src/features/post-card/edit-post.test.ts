import { describe, expect, it } from 'vitest'
import type { Post } from '@/data/types'
import { buildPatch, editErrors, editState } from './edit-post'

const base = { id: 'p1', authorId: 'me', createdAt: '2026-01-02T00:00:00.000Z', likeCount: 0, commentCount: 0 }
const text: Post = { ...base, type: 'text', caption: 'Hello' }
const prompt: Post = { ...base, type: 'prompt', prompt: 'Do it\n', model: 'Claude', output: 'Done' }
const link: Post = { ...base, type: 'link', url: 'https://example.com/a' }
const video: Post = { ...base, type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } }

const typed = (post: Post, changes: { caption?: string; fields?: Record<string, string> }) => {
  const state = editState(post)
  return { ...state, caption: changes.caption ?? state.caption, fields: { ...state.fields, ...changes.fields } }
}

describe('editState', () => {
  it('holds only what the post type lets its author change', () => {
    expect(editState(text)).toEqual({ type: 'text', caption: 'Hello', fields: {} })
    expect(editState(prompt)).toEqual({ type: 'prompt', caption: '', fields: { prompt: 'Do it\n', model: 'Claude', output: 'Done' } })
    expect(editState(link)).toEqual({ type: 'link', caption: '', fields: { url: 'https://example.com/a' } })
    expect(editState(video)).toEqual({ type: 'video', caption: '', fields: {} })
  })
})

describe('editErrors', () => {
  it('has none for a post as it is, a video post included (its link is not edited)', () => {
    for (const post of [text, prompt, link, video]) expect(editErrors(editState(post))).toEqual({})
  })

  it('asks for the caption of a text post, the prompt and a web address', () => {
    expect(editErrors(typed(text, { caption: '  ' }))).toEqual({ caption: 'composer.error.captionRequired' })
    expect(editErrors(typed(prompt, { fields: { prompt: ' ' } }))).toEqual({ prompt: 'composer.error.promptRequired' })
    expect(editErrors(typed(link, { fields: { url: 'example' } }))).toEqual({ url: 'composer.error.url' })
    expect(editErrors(typed(video, { caption: 'x'.repeat(5001) }))).toEqual({ caption: 'composer.error.tooLong' })
  })
})

describe('buildPatch', () => {
  it('is empty when nothing was changed, whatever the stored text looks like', () => {
    for (const post of [text, prompt, link, video]) expect(buildPatch(post, editState(post))).toEqual({})
  })

  it('sends only the changed fields, tidied like a new post', () => {
    expect(buildPatch(text, typed(text, { caption: '  Hi  ' }))).toEqual({ caption: 'Hi' })
    expect(buildPatch(prompt, typed(prompt, { fields: { prompt: 'Do more\n\n', model: ' Opus ' } }))).toEqual({ prompt: 'Do more', model: 'Opus' })
    expect(buildPatch(link, typed(link, { fields: { url: ' https://example.com/b ' } }))).toEqual({ url: 'https://example.com/b' })
  })

  it('sends an empty string to clear an optional field', () => {
    expect(buildPatch(prompt, typed(prompt, { fields: { model: ' ', output: '\n' } }))).toEqual({ model: '', output: '' })
    expect(buildPatch({ ...video, caption: 'c' }, typed({ ...video, caption: 'c' }, { caption: '' }))).toEqual({ caption: '' })
  })

  it('ignores a change that only adds space around the text', () => {
    expect(buildPatch(text, typed(text, { caption: 'Hello ' }))).toEqual({})
    expect(buildPatch(prompt, typed(prompt, { fields: { prompt: 'Do it' } }))).toEqual({})
  })
})
