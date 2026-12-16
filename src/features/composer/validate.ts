// What the composer checks and sends (SPEC §6.4.1, §6.4.2). Pure. The server validates again with the same schemas;
// the field rules here only choose which message says how to fix a field.
import { LIMITS, charCount } from '@shared/domain/limits.ts'
import { newPostInputSchema } from '@shared/domain/schemas.ts'
import type { ListingDraft, ListingInput, MediaMime, NewPostInput, PostImage, PostType, RepoRef } from '@shared/domain/types.ts'
import { repoRefFromUrl } from '@shared/rules/github.ts'
import { MARKET, isListable, normalizeTags } from '@shared/rules/market.ts'
import { displayLength, floorLength, type HandleOf } from '@shared/rules/mentions.ts'
import { isHttpUrl, parseVideoUrl } from '@/lib/urls'
import type { ImageFailure } from './image-failure'

/** Where an image of the form is: being prepared on the device, being sent, done, or stopped (see `failure`). */
export type ImageStatus = 'processing' | 'uploading' | 'ready' | 'failed'

/** One image of the form (IM-spec §1). Only `ready` images have a `mediaId` and are sent. */
export interface ComposerImage {
  /** Names this image on this screen only. */
  key: string
  status: ImageStatus
  /** The fraction of the bytes sent, while `uploading`. */
  progress: number
  mediaId?: string
  /** The description (alt text), as typed. */
  alt: string
  /** What the server checked, once `ready` (a chat message shows the image before the server has the message). */
  width?: number
  height?: number
  mime?: MediaMime
  /** An address the thumbnail can show; without one the thumbnail asks for the server's. */
  preview?: string
  /** Already on the post being edited: removing it from the list does not delete the stored image (the save does). */
  attached?: boolean
  failure?: ImageFailure
}

export interface ComposerState {
  type: PostType
  caption: string
  /** Every type-specific field by name (`video`, `url`, `prompt`, `model`, `output`, `repo`, `liveUrl`), kept across type switches. */
  fields: Record<string, string>
  /** The images in order (Image, Prompt, Link and Code posts; kept, unsent, on a Video post). */
  images: ComposerImage[]
  /** The market listing as typed (MK-spec §2); absent until the switch was touched. It is sent only for a post that can be listed. */
  listing?: ListingDraft
}

export type FieldName =
  | 'caption'
  | 'video'
  | 'url'
  | 'prompt'
  | 'model'
  | 'output'
  | 'repo'
  | 'liveUrl'
  | 'images'
  | 'code'
  | 'language'
  | 'sourceUrl'
  | 'listingTitle'
  | 'listingCategory'
  | 'listingTags'
  | 'listingNotes'

/** The i18n key of the message that fixes a field. */
export type ErrorKey =
  | 'composer.error.captionRequired'
  | 'composer.error.tooLong'
  | 'composer.error.video'
  | 'composer.error.url'
  | 'composer.error.promptRequired'
  | 'composer.error.repo'
  | 'composer.error.liveUrl'
  | 'composer.error.images'
  | 'composer.error.invalid'
  | 'composer.error.codeRequired'
  | 'composer.error.invalidCode'
  | 'composer.error.sourceUrl'
  | 'composer.error.listingTitle'
  | 'composer.error.listingCategory'
  | 'composer.error.tagInvalid'

export type FieldErrors = Partial<Record<FieldName, ErrorKey>>

export { repoRefFromUrl }

export const EMPTY_STATE: ComposerState = { type: 'text', caption: '', fields: {}, images: [] }

/** The listing switch as it first shows: off, with nothing typed. */
export const EMPTY_LISTING: ListingDraft = { on: false, title: '', category: '', tags: [], notes: '' }

/** A text post with images is an Image post (IM-spec §1). */
export const effectiveType = (state: ComposerState): PostType => (state.type === 'text' && state.images.length > 0 ? 'image' : state.type)

/** The post types whose form takes images; a Video post has its preview already. */
export const takesImages = (type: PostType): boolean => type !== 'video'

/** The images that are uploaded and checked, as the server takes them (the description trimmed, an empty one left out). */
export function readyImages(state: ComposerState): PostImage[] {
  return state.images.flatMap(({ status, mediaId, alt }) => {
    if (status !== 'ready' || !mediaId) return []
    const text = alt.trim()
    return [text ? { mediaId, alt: text } : { mediaId }]
  })
}

const field = (state: ComposerState, name: string) => state.fields[name] ?? ''

/** The repository address field that holds the repo: the Link URL, or the Prompt's own repo field. */
export function repoSource(state: ComposerState): string {
  if (state.type === 'link') return field(state, 'url')
  return state.type === 'prompt' ? field(state, 'repo') : ''
}

/** What GitHub detection said (SPEC §6.4.2): the lower-case `owner/name` of the repository found with a live site. */
export interface Detection {
  liveDetectedFor?: string | null
  /** GitHub says the listed repository is a template, so the Templates category is allowed (the server checks again). */
  isTemplate?: boolean
}

/** The post can be listed in the market (MK-spec §2): a prompt or code post, or a link post whose address names a repository. */
export const canList = (state: ComposerState): boolean => {
  const type = effectiveType(state)
  return isListable({ type, ...(type === 'link' && repoRefFromUrl(field(state, 'url')) ? { repo: repoRefFromUrl(field(state, 'url'))! } : {}) })
}

/** The listing the form will send: the switch is on and the post can be listed. */
const listingOn = (state: ComposerState): ListingDraft | undefined => (state.listing?.on && canList(state) ? state.listing : undefined)

/** How the form is measured, apart from what GitHub said. */
export interface Measure {
  /** Current handles, to measure the caption as it is shown (a mention counts as `@handle`). Without it the shortest handle is assumed, so nothing is refused wrongly. */
  handleOf?: HandleOf
}

/** True when GitHub found a live site for the repository named now: the author's own live site is then not used. */
function liveDetected(ref: RepoRef, detection: Detection): boolean {
  return detection.liveDetectedFor === `${ref.owner}/${ref.name}`.toLowerCase()
}

/** The repo to send: from the address, with the live site the author gave when there is one (and GitHub found none). */
function repoOf(state: ComposerState, detection: Detection): RepoRef | undefined {
  const ref = repoRefFromUrl(repoSource(state))
  if (!ref) return undefined
  if (liveDetected(ref, detection)) return ref
  const liveUrl = field(state, 'liveUrl').trim()
  return liveUrl && isHttpUrl(liveUrl) ? { ...ref, liveUrl, liveUrlSource: 'author' } : ref
}

/** The field a schema issue at `path` belongs to, and the message that says how to fix it. */
export function issueError(type: PostType, path: readonly PropertyKey[], message?: string): [FieldName, ErrorKey] {
  const [head, next] = path
  if (head === 'code') return ['code', message === 'code_required' ? 'composer.error.codeRequired' : message === 'invalid_code' ? 'composer.error.invalidCode' : 'composer.error.invalid']
  if (head === 'language') return ['language', 'composer.error.invalid']
  if (head === 'sourceUrl') return ['sourceUrl', 'composer.error.sourceUrl']
  if (head === 'listing') {
    if (next === 'title') return ['listingTitle', 'composer.error.listingTitle']
    if (next === 'category') return ['listingCategory', 'composer.error.listingCategory']
    if (next === 'tags') return ['listingTags', message === 'invalid_tag' ? 'composer.error.tagInvalid' : 'composer.error.invalid']
    if (next === 'notes') return ['listingNotes', 'composer.error.invalid']
  }
  if (head === 'images') return ['images', 'composer.error.images']
  if (head === 'video') return ['video', 'composer.error.video']
  if (head === 'url') return ['url', 'composer.error.url']
  if (head === 'repo') {
    if (next === 'liveUrl') return ['liveUrl', 'composer.error.liveUrl']
    return type === 'link' ? ['url', 'composer.error.url'] : ['repo', 'composer.error.repo']
  }
  if (head === 'caption' || head === 'prompt' || head === 'model' || head === 'output') return [head, 'composer.error.invalid']
  const primary: Record<PostType, FieldName> = { text: 'caption', image: 'caption', video: 'video', link: 'url', prompt: 'prompt', code: 'code' }
  return [primary[type], 'composer.error.invalid']
}

/** The request body for a state whose fields passed the field rules, as the schema will read it. */
function candidate(state: ComposerState, detection: Detection): unknown {
  const caption = state.caption.trim()
  const common = caption ? { caption } : {}
  const images = readyImages(state)
  const withImages = images.length > 0 ? { images } : {}
  const draft = listingOn(state)
  const withListing = draft ? { listing: listingInput(draft) } : {}
  switch (effectiveType(state)) {
    case 'text':
      return { type: 'text', ...common }
    case 'image':
      return { type: 'image', ...common, images }
    case 'video': {
      const url = field(state, 'video').trim()
      const video = parseVideoUrl(url)
      return video && { type: 'video', ...common, video: { source: video.source, id: video.id, url } }
    }
    case 'link': {
      const repo = repoOf(state, detection)
      // The preview is not sent: the server reads the page itself and stores its own (SPEC §6.6).
      return { type: 'link', ...common, url: field(state, 'url').trim(), ...(repo ? { repo } : {}), ...withImages, ...withListing }
    }
    case 'prompt': {
      const model = field(state, 'model').trim()
      const output = field(state, 'output').trimEnd()
      const repo = repoOf(state, detection)
      return {
        type: 'prompt',
        ...common,
        prompt: field(state, 'prompt').trimEnd(),
        ...(model ? { model } : {}),
        ...(output.trim() ? { output } : {}),
        ...(repo ? { repo } : {}),
        ...withImages,
        ...withListing,
      }
    }
    case 'code': {
      const language = field(state, 'language').trim()
      const sourceUrl = field(state, 'sourceUrl').trim()
      // The code is sent as typed: never trimmed (MK-spec §1).
      return {
        type: 'code',
        ...common,
        code: field(state, 'code'),
        ...(language ? { language } : {}),
        ...(sourceUrl ? { sourceUrl } : {}),
        ...withImages,
        ...withListing,
      }
    }
  }
}

/** The listing as the server takes it. The category may still be unchosen: the field rules say so before this is sent. */
export function listingInput(draft: ListingDraft): ListingInput {
  const notes = draft.notes.trim()
  return { title: draft.title.trim(), category: draft.category as ListingInput['category'], tags: draft.tags, ...(notes ? { notes } : {}) }
}

/** The problems of the listing fields, when the listing is on (MK-spec §2). */
export function listingErrors(draft: ListingDraft, detection: Detection): FieldErrors {
  const errors: FieldErrors = {}
  const title = draft.title.trim()
  if (!title) errors.listingTitle = 'composer.error.listingTitle'
  else if (charCount(title) > MARKET.titleMax) errors.listingTitle = 'composer.error.tooLong'
  if (draft.category === '' || (draft.category === 'templates' && !detection.isTemplate)) errors.listingCategory = 'composer.error.listingCategory'
  const { tags, invalid } = normalizeTags(draft.tags)
  if (invalid.length > 0) errors.listingTags = 'composer.error.tagInvalid'
  else if (tags.length > MARKET.tagsMax) errors.listingTags = 'composer.error.invalid'
  if (charCount(draft.notes.trim()) > MARKET.notesMax) errors.listingNotes = 'composer.error.tooLong'
  return errors
}

/** Every problem the current input has, required fields included (the screen shows those of fields the person touched). */
export function fieldErrors(state: ComposerState, detection: Detection = {}, measure: Measure = {}): FieldErrors {
  const errors: FieldErrors = {}
  const type = effectiveType(state)
  const captionLength = measure.handleOf ? displayLength(state.caption, measure.handleOf) : floorLength(state.caption)
  if (captionLength > LIMITS.caption) errors.caption = 'composer.error.tooLong'
  else if (type === 'text' && !state.caption.trim()) errors.caption = 'composer.error.captionRequired'

  if (type === 'video' && !parseVideoUrl(field(state, 'video').trim())) errors.video = 'composer.error.video'
  if (type === 'link' && !isHttpUrl(field(state, 'url'))) errors.url = 'composer.error.url'

  if (type === 'prompt') {
    const prompt = field(state, 'prompt')
    if (!prompt.trim()) errors.prompt = 'composer.error.promptRequired'
    else if (charCount(prompt) > LIMITS.prompt) errors.prompt = 'composer.error.tooLong'
    if (charCount(field(state, 'model')) > LIMITS.model) errors.model = 'composer.error.tooLong'
    if (charCount(field(state, 'output')) > LIMITS.output) errors.output = 'composer.error.tooLong'
    if (field(state, 'repo').trim() && !repoRefFromUrl(field(state, 'repo'))) errors.repo = 'composer.error.repo'
  }
  if (type === 'code') {
    const code = field(state, 'code')
    if (!code.trim()) errors.code = 'composer.error.codeRequired'
    else if (charCount(code) > LIMITS.code) errors.code = 'composer.error.tooLong'
    else if (code.includes('\u0000')) errors.code = 'composer.error.invalidCode'
    if (charCount(field(state, 'language').trim()) > LIMITS.language) errors.language = 'composer.error.tooLong'
  }
  const draft = listingOn(state)
  if (draft) Object.assign(errors, listingErrors(draft, detection))
  // Every image must be uploaded and checked (a failed one is removed or retried first); an Image post needs at least one.
  if (takesImages(type) && (state.images.some((image) => image.status !== 'ready') || (type === 'image' && state.images.length === 0))) {
    errors.images = 'composer.error.images'
  }
  // The live site belongs to a repository: with none named by the current source it is not sent, so it cannot block.
  const ref = repoRefFromUrl(repoSource(state))
  if (ref && !liveDetected(ref, detection) && field(state, 'liveUrl').trim() && !isHttpUrl(field(state, 'liveUrl'))) {
    errors.liveUrl = 'composer.error.liveUrl'
  }
  if (Object.keys(errors).length > 0) return errors
  // The schema has the last word, and whatever it refuses is shown on the field that holds it, never as a silent Post.
  const parsed = newPostInputSchema.safeParse(candidate(state, detection))
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [name, key] = issueError(type, issue.path, issue.message)
      errors[name] ??= key
    }
  }
  return errors
}

/** The request body for a valid state; null while anything is missing or wrong. */
export function buildInput(state: ComposerState, detection: Detection = {}, measure: Measure = {}): NewPostInput | null {
  if (Object.keys(fieldErrors(state, detection, measure)).length > 0) return null
  const parsed = newPostInputSchema.safeParse(candidate(state, detection))
  return parsed.success ? parsed.data : null
}

/** Nothing typed anywhere: there is no draft worth keeping. */
export function isBlank(state: ComposerState): boolean {
  const listing = state.listing
  const listed = listing !== undefined && (listing.on || listing.title.trim() !== '' || listing.tags.length > 0 || listing.notes.trim() !== '')
  return !state.caption.trim() && Object.values(state.fields).every((value) => !value.trim()) && state.images.length === 0 && !listed
}
