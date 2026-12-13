// What editing a post checks and sends (SPEC §6.4.4). Pure. The composer's field rules say what is wrong; the server
// checks again, including that only the author edits and that the field belongs to the post's type.
import type { Post, PostPatch, PostType } from '@/data/types'
import { fieldErrors, type ComposerState, type FieldErrors, type FieldName } from '@/features/composer/validate'

// The text fields only: the image list of an edit (IM-spec §1) gets its own control with the composer's images (IM.17).
type PatchField = Exclude<keyof PostPatch, 'images'>

/** What the author may change, by post type (the server's list). The type, the video and an attached repo stay. */
const EDITABLE: Record<PostType, readonly PatchField[]> = {
  text: ['caption'],
  image: ['caption'],
  video: ['caption'],
  link: ['caption', 'url'],
  prompt: ['caption', 'prompt', 'model', 'output'],
}

/** As `buildInput` sends a new post. */
const TIDY: Record<PatchField, (value: string) => string> = {
  caption: (value) => value.trim(),
  url: (value) => value.trim(),
  model: (value) => value.trim(),
  prompt: (value) => value.trimEnd(),
  output: (value) => (value.trim() ? value.trimEnd() : ''),
}

const stored = (post: Post, name: PatchField): string => (post as Partial<Record<PatchField, string>>)[name] ?? ''
const typed = (state: ComposerState, name: PatchField): string => (name === 'caption' ? state.caption : (state.fields[name] ?? ''))

/** The form as it opens. */
export function editState(post: Post): ComposerState {
  const fields = EDITABLE[post.type].filter((name) => name !== 'caption').map((name) => [name, stored(post, name)])
  return { type: post.type, caption: post.caption ?? '', fields: Object.fromEntries(fields) }
}

/** The problems of the fields that can be edited. */
export function editErrors(state: ComposerState): FieldErrors {
  const editable: readonly FieldName[] = EDITABLE[state.type]
  return Object.fromEntries(Object.entries(fieldErrors(state)).filter(([name]) => editable.includes(name as FieldName)))
}

/** Only what really changed; an optional field that was emptied is sent as `''`, which removes it. */
export function buildPatch(post: Post, state: ComposerState): PostPatch {
  const patch: PostPatch = {}
  for (const name of EDITABLE[post.type]) {
    const value = TIDY[name](typed(state, name))
    if (value !== TIDY[name](stored(post, name))) patch[name] = value
  }
  return patch
}
