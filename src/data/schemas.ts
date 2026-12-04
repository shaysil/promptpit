// zod schemas for user input (SPEC §8.4, §6.4.1, §6.9). The data layer validates with these and
// throws DataError('invalid'); the UI can reuse them for field-level validation.
//
// Messages are NOT UI strings. They are stable codes the UI maps to i18n keys later. Besides zod's
// own issue codes (too_big, too_small, invalid_value, invalid_type, invalid_union) and the issue
// `path`, these custom messages are emitted and must stay stable:
//   'caption_required'  a text post whose caption is empty or only whitespace
//   'prompt_required'   a prompt post whose prompt is empty or only whitespace
//   'invalid_url'       a URL that does not parse or is not http/https
//   'invalid_media_src' a MediaRef.src that is not a clean '/seed/…' path or 'idb:<id>'
//   'invalid_mime'      a MediaRef.mime that does not match its kind, or (for an 'idb:' source) is
//                       not in ACCEPTED[kind]. SVG is allowed only for bundled '/seed/' images.
//
// Max-length limits count code points via charCount (limits.ts), and report zod's 'too_big' code.

import { z } from 'zod'
import { ACCEPTED, LIMITS, charCount } from './limits'
import type { NewPostInput, ProfilePatch } from './types'

/** A max-length check in code points (see charCount), reporting zod's own `too_big` issue. */
const maxChars =
  (max: number) =>
  (value: string, ctx: z.core.$RefinementCtx<string>): void => {
    if (charCount(value) > max) {
      ctx.addIssue({ code: 'too_big', origin: 'string', maximum: max, inclusive: true, input: value })
    }
  }

const isHttpUrl = (value: string): boolean => {
  try {
    const { protocol, username, password } = new URL(value)
    // Credentials in a URL (https://github.com@evil.example) are a spoofing trick, never legitimate here.
    return (protocol === 'http:' || protocol === 'https:') && username === '' && password === ''
  } catch {
    return false
  }
}

// Trimmed first, so the stored value is the trimmed one.
const httpUrl = z.string().trim().refine(isHttpUrl, { message: 'invalid_url' })

// The no-dot-segment lookahead runs over the whole string, so it also sees the segment right after /seed/.
const SEED_SRC = /^(?!.*\/\.\.?(?:\/|$))\/seed\/[A-Za-z0-9._/-]+$/
const IDB_SRC = /^idb:[A-Za-z0-9_-]+$/

const mediaSrc = z.string().refine((s) => SEED_SRC.test(s) || IDB_SRC.test(s), {
  message: 'invalid_media_src',
})

const mediaRefFor = <K extends 'image' | 'video'>(kind: K) =>
  z
    .object({
      id: z.string().min(1),
      kind: z.literal(kind),
      mime: z.string().min(1),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      durationSec: z.number().nonnegative().optional(),
      alt: z.string().optional(),
      src: mediaSrc,
    })
    .superRefine((m, ctx) => {
      const accepted: readonly string[] = ACCEPTED[kind]
      const valid = m.mime.startsWith(`${kind}/`) && (!m.src.startsWith('idb:') || accepted.includes(m.mime))
      if (!valid) ctx.addIssue({ code: 'custom', path: ['mime'], message: 'invalid_mime' })
    })

const imageRef = mediaRefFor('image')
const videoRef = mediaRefFor('video')

const repoRef = z.object({
  owner: z.string().regex(/^[A-Za-z0-9-]{1,39}$/),
  name: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  url: httpUrl,
  liveUrl: httpUrl.optional(),
  liveUrlSource: z.enum(['pages', 'homepage', 'author']).optional(),
  snapshot: z
    .object({
      description: z.string().optional(),
      language: z.string().optional(),
      stars: z.number().int().nonnegative(),
      pushedAt: z.string(),
      defaultBranch: z.string(),
      fetchedAt: z.string(),
    })
    .optional(),
})

const linkPreview = z.object({
  url: httpUrl,
  title: z.string().optional(),
  description: z.string().optional(),
  image: httpUrl.optional(),
  siteName: z.string().optional(),
  favicon: httpUrl.optional(),
  fetchedAt: z.string(),
})

// Embed ids are interpolated into player URLs, so they are validated strictly, and the pasted url
// must belong to the provider.
const embedBranch = (
  source: 'youtube' | 'vimeo',
  idPattern: RegExp,
  hosts: readonly string[],
) =>
  z
    .object({ source: z.literal(source), id: z.string().regex(idPattern), url: httpUrl })
    .superRefine((v, ctx) => {
      let host = ''
      try {
        host = new URL(v.url).hostname
      } catch {
        return // httpUrl already reported it
      }
      if (!hosts.includes(host)) ctx.addIssue({ code: 'custom', path: ['url'], message: 'invalid_url' })
    })

const youtubeEmbed = embedBranch('youtube', /^[A-Za-z0-9_-]{11}$/, [
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
])
const vimeoEmbed = embedBranch('vimeo', /^\d+$/, ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'])

const caption = z.string().superRefine(maxChars(LIMITS.caption)).optional()

const textPost = z
  .object({ type: z.literal('text'), caption })
  .refine((p) => (p.caption ?? '').trim().length > 0, {
    path: ['caption'],
    message: 'caption_required',
  })

const imagePost = z.object({
  type: z.literal('image'),
  caption,
  images: z.array(imageRef).min(1).max(LIMITS.images),
})

const videoPost = z.object({
  type: z.literal('video'),
  caption,
  video: z.discriminatedUnion('source', [
    z.object({ source: z.literal('upload'), media: videoRef }),
    youtubeEmbed,
    vimeoEmbed,
  ]),
})

const linkPost = z.object({
  type: z.literal('link'),
  caption,
  url: httpUrl,
  preview: linkPreview.optional(),
  repo: repoRef.optional(),
})

const promptPost = z
  .object({
    type: z.literal('prompt'),
    caption,
    prompt: z.string().min(1).superRefine(maxChars(LIMITS.prompt)),
    model: z.string().superRefine(maxChars(LIMITS.model)).optional(),
    output: z.string().superRefine(maxChars(LIMITS.output)).optional(),
    outputImages: z.array(imageRef).max(LIMITS.outputImages).optional(),
    repo: repoRef.optional(),
  })
  .refine((p) => p.prompt.trim().length > 0, { path: ['prompt'], message: 'prompt_required' })

export const newPostInputSchema: z.ZodType<NewPostInput> = z.discriminatedUnion('type', [
  textPost,
  imagePost,
  videoPost,
  linkPost,
  promptPost,
])

export const commentBodySchema = z.string().trim().min(1).superRefine(maxChars(LIMITS.comment))

export const profilePatchSchema: z.ZodType<ProfilePatch> = z.object({
  displayName: z.string().trim().min(1).superRefine(maxChars(60)).optional(), // 60: a sane cap, not in the spec
  bio: z.string().superRefine(maxChars(LIMITS.bio)).optional(),
  // '' means "remove it" (Settings, SPEC §6.9), the same as website.
  githubUsername: z.union([z.literal(''), z.string().regex(/^[A-Za-z0-9-]{1,39}$/)]).optional(),
  website: z.union([z.literal(''), httpUrl]).optional(),
  avatar: imageRef.optional(),
  locale: z.enum(['en', 'he']).optional(),
})
