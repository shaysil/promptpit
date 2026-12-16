// What editing a post checks and sends (SPEC §6.4.4). Pure. The composer's field rules say what is wrong; the server
// checks again, including that only the author edits and that the field belongs to the post's type.
import type { HandleOf } from '@shared/rules/mentions.ts'
import type { Post, PostPatch, PostType } from '@/data/types'
import { fieldErrors, readyImages, type ComposerImage, type ComposerState, type FieldErrors, type FieldName } from '@/features/composer/validate'

// The text fields only: the image list of an edit (IM-spec §1) is its own control (`ImagesField`) and its own patch value.
type PatchField = Exclude<keyof PostPatch, 'images'>

/** What the author may change, by post type (the server's list). The type, the video and an attached repo stay. */
const EDITABLE: Record<PostType, readonly PatchField[]> = {
  text: ['caption'],
  image: ['caption'],
  video: ['caption'],
  link: ['caption', 'url'],
  prompt: ['caption', 'prompt', 'model', 'output'],
  code: ['caption', 'code', 'language', 'sourceUrl'],
}

/** The post types whose images the author can change: an Image post (keeps at least one), and Prompt, Link and Code posts (Screenshots). */
export const editsImages = (type: PostType): boolean => type === 'image' || type === 'prompt' || type === 'link' || type === 'code'

const imagesOf = (post: Post) => ('images' in post ? (post.images ?? []) : [])

/** As `buildInput` sends a new post. */
const TIDY: Record<PatchField, (value: string) => string> = {
  caption: (value) => value.trim(),
  url: (value) => value.trim(),
  model: (value) => value.trim(),
  prompt: (value) => value.trimEnd(),
  output: (value) => (value.trim() ? value.trimEnd() : ''),
  // The code is compared and sent as it is, byte for byte (MK-spec §1).
  code: (value) => value,
  language: (value) => value.trim(),
  sourceUrl: (value) => value.trim(),
}

const stored = (post: Post, name: PatchField): string => (post as Partial<Record<PatchField, string>>)[name] ?? ''
const typed = (state: ComposerState, name: PatchField): string => (name === 'caption' ? state.caption : (state.fields[name] ?? ''))

/** The form as it opens. */
export function editState(post: Post): ComposerState {
  const fields = EDITABLE[post.type].filter((name) => name !== 'caption').map((name) => [name, stored(post, name)])
  const images: ComposerImage[] = editsImages(post.type)
    ? imagesOf(post).map(({ mediaId, alt }) => ({ key: mediaId, status: 'ready', progress: 1, mediaId, alt: alt ?? '', attached: true }))
    : []
  return { type: post.type, caption: post.caption ?? '', fields: Object.fromEntries(fields), images }
}

/** The problems of the fields that can be edited. */
export function editErrors(state: ComposerState, handleOf?: HandleOf): FieldErrors {
  const editable: readonly FieldName[] = editsImages(state.type) ? [...EDITABLE[state.type], 'images'] : EDITABLE[state.type]
  return Object.fromEntries(Object.entries(fieldErrors(state, {}, { handleOf })).filter(([name]) => editable.includes(name as FieldName)))
}

/** Only what really changed; an optional field that was emptied is sent as `''`, which removes it. */
export function buildPatch(post: Post, state: ComposerState): PostPatch {
  const patch: PostPatch = {}
  for (const name of EDITABLE[post.type]) {
    const value = TIDY[name](typed(state, name))
    if (value !== TIDY[name](stored(post, name))) patch[name] = value
  }
  if (editsImages(post.type)) {
    const next = readyImages(state)
    const before = imagesOf(post)
    // The whole list is sent when its ids, its order or a description changed.
    const same = next.length === before.length && next.every((image, i) => image.mediaId === before[i]?.mediaId && (image.alt ?? '') === (before[i]?.alt ?? '').trim())
    if (!same) patch.images = next
  }
  return patch
}
