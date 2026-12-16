import { describe, expect, it } from 'vitest'
import type { Post } from '@/data/types'
import type { ComposerImage } from '@/features/composer/validate'
import { buildPatch, editErrors, editState, editsImages } from './edit-post'

const base = { id: 'p1', authorId: 'me', createdAt: '2026-01-02T00:00:00.000Z', likeCount: 0, commentCount: 0 }
const text: Post = { ...base, type: 'text', caption: 'Hello' }
const prompt: Post = { ...base, type: 'prompt', prompt: 'Do it\n', model: 'Claude', output: 'Done' }
const link: Post = { ...base, type: 'link', url: 'https://example.com/a' }
const code: Post = { ...base, type: 'code', code: '\tfoo()  \r\n', language: 'TypeScript', sourceUrl: 'https://github.com/a/b' }
const video: Post = { ...base, type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } }

const typed = (post: Post, changes: { caption?: string; fields?: Record<string, string> }) => {
  const state = editState(post)
  return { ...state, caption: changes.caption ?? state.caption, fields: { ...state.fields, ...changes.fields } }
}

describe('editState', () => {
  it('holds only what the post type lets its author change', () => {
    expect(editState(text)).toEqual({ type: 'text', caption: 'Hello', fields: {}, images: [] })
    expect(editState(prompt)).toEqual({ type: 'prompt', caption: '', fields: { prompt: 'Do it\n', model: 'Claude', output: 'Done' }, images: [] })
    expect(editState(link)).toEqual({ type: 'link', caption: '', fields: { url: 'https://example.com/a' }, images: [] })
    expect(editState(video)).toEqual({ type: 'video', caption: '', fields: {}, images: [] })
    expect(editState(code)).toEqual({
      type: 'code',
      caption: '',
      fields: { code: '\tfoo()  \r\n', language: 'TypeScript', sourceUrl: 'https://github.com/a/b' },
      images: [],
    })
  })
})

describe('a code post', () => {
  it('has no errors as it is, and asks for the code and a GitHub source', () => {
    expect(editErrors(editState(code))).toEqual({})
    expect(editErrors(typed(code, { fields: { code: ' \n' } }))).toEqual({ code: 'composer.error.codeRequired' })
    expect(editErrors(typed(code, { fields: { sourceUrl: 'https://gitlab.com/a/b' } }))).toEqual({ sourceUrl: 'composer.error.sourceUrl' })
    expect(editErrors(typed(code, { fields: { language: 'x'.repeat(31) } }))).toEqual({ language: 'composer.error.tooLong' })
  })

  it('sends the code byte for byte, and the language and source tidied; nothing when unchanged', () => {
    expect(buildPatch(code, editState(code))).toEqual({})
    expect(buildPatch(code, typed(code, { fields: { code: '\tfoo()  \n' } }))).toEqual({ code: '\tfoo()  \n' })
    expect(buildPatch(code, typed(code, { fields: { language: ' Python ', sourceUrl: ' https://gist.github.com/a/1 ' } }))).toEqual({
      language: 'Python',
      sourceUrl: 'https://gist.github.com/a/1',
    })
  })

  it('sends an empty string to remove the language or the source', () => {
    expect(buildPatch(code, typed(code, { fields: { language: ' ', sourceUrl: '' } }))).toEqual({ language: '', sourceUrl: '' })
  })

  it('lets the author change the images, like a Prompt post', () => {
    expect(editsImages('code')).toBe(true)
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

describe('images', () => {
  const view = (mediaId: string, alt?: string) => ({ mediaId, ...(alt ? { alt } : {}), width: 10, height: 10, mime: 'image/webp' as const, thumbReady: true })
  const photos: Post = { ...base, type: 'image', caption: 'Two', images: [view('m1', 'First'), view('m2')] }
  const shots: Post = { ...prompt, images: [view('m1')] }
  const withImages = (post: Post, change: (images: ComposerImage[]) => ComposerImage[]) => {
    const state = editState(post)
    return { ...state, images: change(state.images) }
  }

  it('lets the author of an Image, Prompt or Link post change the images', () => {
    expect([text, photos, prompt, link, video].map((post) => editsImages(post.type))).toEqual([false, true, true, true, false])
  })

  it('opens with the stored images, already on the post, in order, with their descriptions', () => {
    expect(editState(photos).images).toEqual([
      { key: 'm1', status: 'ready', progress: 1, mediaId: 'm1', alt: 'First', attached: true },
      { key: 'm2', status: 'ready', progress: 1, mediaId: 'm2', alt: '', attached: true },
    ])
    expect(editState(shots).images).toHaveLength(1)
    expect(editState(text).images).toEqual([])
  })

  it('sends nothing for images that were not changed', () => {
    for (const post of [photos, shots]) expect(buildPatch(post, editState(post))).toEqual({})
  })

  it('sends the whole list when one of two is removed, the order changes or a description changes', () => {
    expect(buildPatch(photos, withImages(photos, (images) => images.slice(1)))).toEqual({ images: [{ mediaId: 'm2' }] })
    expect(buildPatch(photos, withImages(photos, (images) => [...images].reverse()))).toEqual({ images: [{ mediaId: 'm2' }, { mediaId: 'm1', alt: 'First' }] })
    expect(buildPatch(photos, withImages(photos, (images) => images.map((image) => (image.key === 'm2' ? { ...image, alt: 'Second' } : image))))).toEqual({
      images: [{ mediaId: 'm1', alt: 'First' }, { mediaId: 'm2', alt: 'Second' }],
    })
    expect(buildPatch(photos, withImages(photos, (images) => [...images, { key: 'n', status: 'ready', progress: 1, mediaId: 'm3', alt: '' }]))).toEqual({
      images: [{ mediaId: 'm1', alt: 'First' }, { mediaId: 'm2' }, { mediaId: 'm3' }],
    })
  })

  it('can remove every screenshot of a Prompt post, not the last image of an Image post', () => {
    expect(buildPatch(shots, withImages(shots, () => []))).toEqual({ images: [] })
    expect(editErrors(withImages(shots, () => []))).toEqual({})
    expect(editErrors(withImages(photos, () => []))).toEqual({ images: 'composer.error.images' })
  })

  it('refuses a save while an added image is still on its way', () => {
    const busy = withImages(photos, (images) => [...images, { key: 'n', status: 'uploading', progress: 0.3, alt: '' }])
    expect(editErrors(busy)).toEqual({ images: 'composer.error.images' })
  })
})
