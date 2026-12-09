// What the composer checks and sends (SPEC §6.4.1, §6.4.2). Pure. The server validates again with the same schemas;
// the field rules here only choose which message says how to fix a field.
import { LIMITS, charCount } from '@shared/domain/limits.ts'
import { newPostInputSchema } from '@shared/domain/schemas.ts'
import type { NewPostInput, PostType, RepoRef } from '@shared/domain/types.ts'
import { isHttpUrl, parseGitHubRepoUrl, parseVideoUrl } from '@/lib/urls'

export interface ComposerState {
  type: PostType
  caption: string
  /** Every type-specific field by name (`video`, `url`, `prompt`, `model`, `output`, `repo`, `liveUrl`), kept across type switches. */
  fields: Record<string, string>
}

export type FieldName = 'caption' | 'video' | 'url' | 'prompt' | 'model' | 'output' | 'repo' | 'liveUrl'

/** The i18n key of the message that fixes a field. */
export type ErrorKey =
  | 'composer.error.captionRequired'
  | 'composer.error.tooLong'
  | 'composer.error.video'
  | 'composer.error.url'
  | 'composer.error.promptRequired'
  | 'composer.error.repo'
  | 'composer.error.liveUrl'

export type FieldErrors = Partial<Record<FieldName, ErrorKey>>

export const EMPTY_STATE: ComposerState = { type: 'text', caption: '', fields: {} }

const field = (state: ComposerState, name: string) => state.fields[name] ?? ''

/** `https://github.com/<owner>/<name>` for any GitHub address that names a repository, else null. */
export function repoRefFromUrl(value: string): RepoRef | null {
  const parsed = parseGitHubRepoUrl(value)
  return parsed ? { owner: parsed.owner, name: parsed.repo, url: `https://github.com/${parsed.owner}/${parsed.repo}` } : null
}

/** The repository address field that holds the repo: the Link URL, or the Prompt's own repo field. */
export function repoSource(state: ComposerState): string {
  if (state.type === 'link') return field(state, 'url')
  return state.type === 'prompt' ? field(state, 'repo') : ''
}

/** The repo to send: from the address, with the live site the author gave when there is one. */
function repoOf(state: ComposerState): RepoRef | undefined {
  const ref = repoRefFromUrl(repoSource(state))
  if (!ref) return undefined
  const liveUrl = field(state, 'liveUrl').trim()
  return liveUrl && isHttpUrl(liveUrl) ? { ...ref, liveUrl, liveUrlSource: 'author' } : ref
}

/** Every problem the current input has, required fields included (the screen shows those of fields the person touched). */
export function fieldErrors(state: ComposerState): FieldErrors {
  const errors: FieldErrors = {}
  const { type } = state
  if (charCount(state.caption) > LIMITS.caption) errors.caption = 'composer.error.tooLong'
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
  if ((type === 'prompt' || type === 'link') && field(state, 'liveUrl').trim() && !isHttpUrl(field(state, 'liveUrl'))) {
    errors.liveUrl = 'composer.error.liveUrl'
  }
  return errors
}

/** The request body for a valid state; null while anything is missing or wrong. */
export function buildInput(state: ComposerState): NewPostInput | null {
  if (Object.keys(fieldErrors(state)).length > 0) return null
  const caption = state.caption.trim()
  const common = caption ? { caption } : {}
  let input: unknown
  switch (state.type) {
    case 'text':
      input = { type: 'text', ...common }
      break
    case 'video': {
      const url = field(state, 'video').trim()
      const video = parseVideoUrl(url)
      input = video && { type: 'video', ...common, video: { source: video.source, id: video.id, url } }
      break
    }
    case 'link': {
      const repo = repoOf(state)
      input = { type: 'link', ...common, url: field(state, 'url').trim(), ...(repo ? { repo } : {}) }
      break
    }
    case 'prompt': {
      const model = field(state, 'model').trim()
      const output = field(state, 'output').trimEnd()
      const repo = repoOf(state)
      input = {
        type: 'prompt',
        ...common,
        prompt: field(state, 'prompt').trimEnd(),
        ...(model ? { model } : {}),
        ...(output.trim() ? { output } : {}),
        ...(repo ? { repo } : {}),
      }
      break
    }
  }
  const parsed = newPostInputSchema.safeParse(input)
  return parsed.success ? parsed.data : null
}

/** Nothing typed anywhere: there is no draft worth keeping. */
export function isBlank(state: ComposerState): boolean {
  return !state.caption.trim() && Object.values(state.fields).every((value) => !value.trim())
}
