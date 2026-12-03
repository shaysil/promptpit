// zod schemas for user input (SPEC §8.4, §6.4.1, §6.9). The data layer validates with these and
// throws DataError('invalid'); the UI can reuse them for field-level validation.
//
// Messages are NOT UI strings. They are stable codes the UI maps to i18n keys later. Besides zod's
// own issue codes (too_big, too_small, invalid_value, invalid_type, invalid_union) and the issue
// `path`, these custom messages are emitted and must stay stable:
//   'caption_required'  a text post whose caption is empty or only whitespace
//   'prompt_required'   a prompt post whose prompt is empty or only whitespace
//   'invalid_url'       a URL that does not parse or is not http/https
//   'invalid_media_src' a MediaRef.src that is neither '/seed/…' nor 'idb:<id>'

import { z } from 'zod'
import { LIMITS } from './limits'
import type { NewPostInput, ProfilePatch } from './types'

const isHttpUrl = (value: string): boolean => {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

const httpUrl = z.string().refine(isHttpUrl, { message: 'invalid_url' })

const mediaSrc = z
  .string()
  .refine((s) => (s.startsWith('/seed/') && s.length > 6) || (s.startsWith('idb:') && s.length > 4), {
    message: 'invalid_media_src',
  })

const mediaRef = z.object({
  id: z.string().min(1),
  kind: z.enum(['image', 'video']),
  mime: z.string().min(1),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  durationSec: z.number().nonnegative().optional(),
  alt: z.string().optional(),
  src: mediaSrc,
})

const imageRef = mediaRef.extend({ kind: z.literal('image') })
const videoRef = mediaRef.extend({ kind: z.literal('video') })

const repoRef =z.object({
  owner: z.string().min(1),
  name: z.string().min(1),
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
  image: z.string().optional(),
  siteName: z.string().optional(),
  favicon: z.string().optional(),
  fetchedAt: z.string(),
})

const caption = z.string().max(LIMITS.caption).optional()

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
    z.object({
      source: z.enum(['youtube', 'vimeo']),
      id: z.string().min(1),
      url: httpUrl,
    }),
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
    prompt: z.string().min(1).max(LIMITS.prompt),
    model: z.string().max(LIMITS.model).optional(),
    output: z.string().max(LIMITS.output).optional(),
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

export const commentBodySchema = z.string().trim().min(1).max(LIMITS.comment)

export const profilePatchSchema: z.ZodType<ProfilePatch> = z.object({
  displayName: z.string().trim().min(1).max(60).optional(), // 60: a sane cap, not in the spec
  bio: z.string().max(LIMITS.bio).optional(),
  githubUsername: z.string().regex(/^[A-Za-z0-9-]{1,39}$/).optional(),
  website: z.union([z.literal(''), httpUrl]).optional(),
  avatar: mediaRef.optional(),
  locale: z.enum(['en', 'he']).optional(),
})
