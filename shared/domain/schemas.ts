// zod schemas for user input (SPEC §8.4, §6.4.1, §6.9). The server validates with these and answers
// 'invalid'; the UI reuses them for field-level validation. Shared by api/ and src/.
//
// Messages are NOT UI strings. They are stable codes the UI maps to i18n keys. Besides zod's own
// issue codes (too_big, too_small, invalid_value, invalid_type, invalid_union, unrecognized_keys)
// and the issue `path`, these custom messages are emitted and must stay stable:
//   'caption_required'  a text post whose caption is empty or only whitespace
//   'prompt_required'   a prompt post (or a prompt patch) whose prompt is empty or only whitespace
//   'invalid_url'       a URL that does not parse, has control, bidi or zero-width characters or
//                       credentials, is not http/https, or (RepoRef.url) is not exactly
//                       https://github.com/<owner>/<name>, or (an embed url) is not on a provider host
//   'invalid_github_username'  a githubUsername that is not a valid GitHub login
//   'invalid_handle'    a handle that is not lowercase letters, digits and single hyphens
//   'reserved_handle'   a handle in RESERVED_HANDLES
//   'code_required'     a code post (or a code patch) whose code is empty or only whitespace
//   'invalid_code'      code with a U+0000 character (PostgreSQL cannot store it in the post's jsonb body)
//   'invalid_language'  a code language with a control or invisible character
//   'invalid_tag'       a listing tag that is not a tag (shared/rules/market.ts `normalizeTag`)
//   'no_mentions'       a listing note or a review with a `<@USER_ID>` mention token
//
// Max-length limits count code points via charCount (limits.ts), and report zod's 'too_big' code.
// Objects are strict, nested ones included (repo, repo.snapshot, link preview): an unknown key (for example the
// removed `outputImages` or `avatar`) is an error. RepoRef.url is the one value that is rewritten: it is stored in
// the canonical form https://github.com/<owner>/<name>.

import { z } from 'zod'
import { CHAT_LIMITS } from '../rules/chat.ts'
import { MEDIA_LIMITS } from '../rules/media.ts'
import { LISTING_CATEGORIES, MARKET, normalizeTags } from '../rules/market.ts'
import { MENTION_TOKEN_RE, floorLength } from '../rules/mentions.ts'
import { REACTIONS } from '../rules/reactions.ts'
import { GITHUB_LOGIN, LIMITS, RESERVED_HANDLES, charCount } from './limits.ts'
import type { FeedQuery, ListingInput, NewPostInput, PostImage, PostPatch, ProfilePatch, RepoRef, Stars } from './types.ts'

/** A max-length check in code points (see charCount), reporting zod's own `too_big` issue. */
export const maxChars =
  (max: number) =>
  (value: string, ctx: z.core.$RefinementCtx<string>): void => {
    if (charCount(value) > max) {
      ctx.addIssue({ code: 'too_big', origin: 'string', maximum: max, inclusive: true, input: value })
    }
  }

/**
 * Like `maxChars` for a text that may hold `<@USER_ID>` tokens (a caption, a comment). A mention counts as its displayed
 * `@handle` (IM-spec §4), which only the server can look up, so this refuses what is over the limit even with the
 * shortest handles (`floorLength`); the server's exact check (`displayLength`) follows.
 */
const maxDisplayChars =
  (max: number) =>
  (value: string, ctx: z.core.$RefinementCtx<string>): void => {
    if (floorLength(value) > max) {
      ctx.addIssue({ code: 'too_big', origin: 'string', maximum: max, inclusive: true, input: value })
    }
  }

// C0, DEL and C1 control characters. The WHATWG URL parser silently strips tab and newline, so
// 'https://you\ttube.com' would parse; reject them before parsing.
// eslint-disable-next-line no-control-regex
export const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/

// Zero-width and bidi-control characters (Arabic letter mark, ZWSP..RLM, embeddings and overrides, word joiner and
// invisible operators, isolates, BOM). They survive in the stored string, so a displayed URL could
// look like another one or render reversed.
const INVISIBLE_CHARS = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/

/** The one definition of a valid web address: http or https, no credentials, no control or invisible characters. */
export const isHttpUrl = (value: string): boolean => {
  if (CONTROL_CHARS.test(value) || INVISIBLE_CHARS.test(value)) return false
  try {
    const { protocol, username, password } = new URL(value)
    // Credentials in a URL (https://github.com@evil.example) are a spoofing trick, never legitimate here.
    return (protocol === 'http:' || protocol === 'https:') && username === '' && password === ''
  } catch {
    return false
  }
}

// Trimmed first, so the stored value is the trimmed one.
/** A valid http(s) address (see isHttpUrl), trimmed. */
export const httpUrl = z.string().trim().refine(isHttpUrl, { message: 'invalid_url' })
/** A valid https address only (the live-site frame needs it, SPEC §6.5.2). */
export const httpsUrl = httpUrl.refine(
  (value) => {
    try {
      return new URL(value).protocol === 'https:'
    } catch {
      return false // httpUrl reports it as well (zod runs every refinement)
    }
  },
  { message: 'invalid_url' },
)

const GITHUB_HOSTS: readonly string[] = ['github.com', 'www.github.com']
const isGithubUrl = (value: string): boolean => {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && GITHUB_HOSTS.includes(u.hostname)
  } catch {
    return false
  }
}

/** True when `value` is https://github.com/<owner>/<name>: no port, query or hash, optional trailing slash. */
const isRepoUrlFor = (value: string, owner: string, name: string): boolean => {
  if (/[?#]/.test(value)) return false // also catches an empty '?' or '#', which the URL parser drops
  try {
    const u = new URL(value)
    if (u.port !== '' || u.search !== '' || u.hash !== '') return false
    return u.pathname.replace(/\/$/, '').toLowerCase() === `/${owner}/${name}`.toLowerCase()
  } catch {
    return false
  }
}

// `owner` deliberately does not reuse GITHUB_LOGIN: it comes from GitHub's own responses and URLs, and
// older accounts and organizations can predate today's login rules (double or trailing hyphens). We only
// need it to be path-safe. Profile githubUsername is typed by the person, so it does use GITHUB_LOGIN.
const repoRef = z
  .strictObject({
    owner: z.string().regex(/^[A-Za-z0-9-]{1,39}$/),
    name: z.string().regex(/^(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/),
    url: httpUrl.refine(isGithubUrl, { message: 'invalid_url' }),
    liveUrl: httpUrl.optional(),
    liveUrlSource: z.enum(['pages', 'homepage', 'author']).optional(),
    snapshot: z
      .strictObject({
        description: z.string().superRefine(maxChars(LIMITS.repoDescription)).optional(),
        language: z.string().superRefine(maxChars(LIMITS.repoLanguage)).optional(),
        stars: z.number().int().nonnegative(),
        pushedAt: z.iso.datetime(),
        defaultBranch: z.string().superRefine(maxChars(LIMITS.repoBranch)),
        fetchedAt: z.iso.datetime(),
      })
      .optional(),
  })
  .superRefine((repo, ctx) => {
    if (!isRepoUrlFor(repo.url, repo.owner, repo.name)) {
      ctx.addIssue({ code: 'custom', path: ['url'], message: 'invalid_url' })
    }
  })
  // SPEC §8.4: the stored url is always https://github.com/<owner>/<name>. `www.`, a trailing slash and the host's
  // letter case are accepted as typed and dropped here. The letter case of owner and name comes from those two
  // fields (GitHub's own spelling), never from the typed url.
  .transform((repo) => ({ ...repo, url: `https://github.com/${repo.owner}/${repo.name}` }))

/** A GitHub repo reference as the client sends it (`PUT /posts/:id/repo`); the url is rewritten to its canonical form. */
export const repoRefSchema: z.ZodType<RepoRef> = repoRef

/**
 * An address a link post or its preview stores: valid, and short enough to keep (SPEC §6.4.1, §6.6). The limit applies to
 * the address as typed and to the normalized one the preview reports (percent-encoding makes a non-ASCII path longer),
 * so a post whose address the preview route accepts is never refused here, and the other way round.
 */
const boundedUrl = httpUrl.superRefine(maxChars(LIMITS.linkUrl)).superRefine((value, ctx) => {
  try {
    maxChars(LIMITS.linkUrl)(new URL(value).href, ctx)
  } catch {
    // httpUrl reports an unparsable address itself (zod runs every refinement)
  }
})
/** The image and the icon of a preview load into pages whose CSP allows only https (and og.ts keeps only https ones). */
const previewAsset = httpsUrl.superRefine(maxChars(LIMITS.linkUrl))

/** The link preview as stored on a post and returned by `/api/link-preview` (SPEC §8.4, §8.5); every text is bounded. */
export const linkPreviewSchema = z.strictObject({
  url: boundedUrl,
  title: z.string().superRefine(maxChars(LIMITS.linkTitle)).optional(),
  description: z.string().superRefine(maxChars(LIMITS.linkDescription)).optional(),
  image: previewAsset.optional(),
  siteName: z.string().superRefine(maxChars(LIMITS.linkSiteName)).optional(),
  favicon: previewAsset.optional(),
  fetchedAt: z.iso.datetime(),
})

/** The hosts a pasted video address may have, per provider (no port is allowed on any of them). */
export const VIDEO_HOSTS = {
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com'],
  vimeo: ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'],
} as const satisfies Record<'youtube' | 'vimeo', readonly string[]>

/** True when `value` is a valid address on one of the provider's hosts, without a port. */
export const isVideoHost = (source: 'youtube' | 'vimeo', value: string): boolean => {
  if (!isHttpUrl(value)) return false
  try {
    const u = new URL(value)
    return (VIDEO_HOSTS[source] as readonly string[]).includes(u.hostname) && u.port === ''
  } catch {
    return false
  }
}

// Embed ids are interpolated into player URLs, so they are validated strictly, and the pasted url
// must belong to the provider (a listed host, no port).
const embedBranch = (source: 'youtube' | 'vimeo', idPattern: RegExp) =>
  z
    .strictObject({ source: z.literal(source), id: z.string().regex(idPattern), url: httpUrl })
    .superRefine((v, ctx) => {
      // httpUrl reports an unparsable address itself.
      if (isHttpUrl(v.url) && !isVideoHost(source, v.url)) {
        ctx.addIssue({ code: 'custom', path: ['url'], message: 'invalid_url' })
      }
    })

const youtubeEmbed = embedBranch('youtube', /^[A-Za-z0-9_-]{11}$/)
const vimeoEmbed = embedBranch('vimeo', /^\d+$/)

const caption = z.string().superRefine(maxDisplayChars(LIMITS.caption)).optional()
const promptText = z
  .string()
  .superRefine(maxChars(LIMITS.prompt))
  .refine((p) => p.trim().length > 0, { message: 'prompt_required' })
const modelText = z.string().superRefine(maxChars(LIMITS.model))
const outputText = z.string().superRefine(maxChars(LIMITS.output))
// Code is stored byte for byte (MK-spec §1): never trimmed, only an all-blank text is refused.
const codeText = z
  .string()
  .superRefine(maxChars(LIMITS.code))
  .refine((c) => c.trim().length > 0, { message: 'code_required' })
  .refine((c) => !c.includes('\u0000'), { message: 'invalid_code' })
const languageText = z
  .string()
  .trim()
  .superRefine(maxChars(LIMITS.language))
  .refine((v) => !CONTROL_CHARS.test(v) && !INVISIBLE_CHARS.test(v), { message: 'invalid_language' })

const CODE_SOURCE_HOSTS: readonly string[] = ['github.com', 'www.github.com', 'gist.github.com']
/** A code post's source: https on github.com or gist.github.com, no port, no credentials, a path after the host. */
const isCodeSourceUrl = (value: string): boolean => {
  if (!isHttpUrl(value)) return false
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && CODE_SOURCE_HOSTS.includes(u.hostname) && u.port === '' && u.pathname.length > 1
  } catch {
    return false
  }
}
/** Trimmed; an empty one is allowed here (a patch uses it to remove the field), the post drops it. */
const sourceUrlText = z
  .string()
  .trim()
  .superRefine(maxChars(LIMITS.linkUrl))
  .refine((v) => v === '' || isCodeSourceUrl(v), { message: 'invalid_url' })

// Listings (MK-spec §2) and ratings (§4).
const noMentionTokens = (value: string, ctx: z.core.$RefinementCtx<string>): void => {
  if (value.search(MENTION_TOKEN_RE) !== -1) ctx.addIssue({ code: 'custom', message: 'no_mentions' })
}
/** A plain note: trimmed, at most `max` code points, no mention token. An empty one is dropped by the object that holds it. */
const plainNote = (max: number) => z.string().trim().superRefine(maxChars(max)).superRefine(noMentionTokens)

/**
 * The tags of a listing, counted after normalising and removing duplicates, so `React` and `react` are one tag. The raw list
 * is bounded first (ten times the limit). An entry that is not a tag is `invalid_tag`; a 6th distinct tag is `too_big`.
 */
const listingTags = z
  .array(z.string())
  .max(MARKET.tagsMax * 10)
  .default([])
  .superRefine((raw, ctx) => {
    const { tags, invalid } = normalizeTags(raw)
    if (invalid.length > 0) ctx.addIssue({ code: 'custom', message: 'invalid_tag' })
    else if (tags.length > MARKET.tagsMax) {
      ctx.addIssue({ code: 'too_big', origin: 'array', maximum: MARKET.tagsMax, inclusive: true, input: raw })
    }
  })
  .transform((raw) => normalizeTags(raw).tags)

/** The listing fields (`PUT posts/:id/listing`, and `listing` of a new post). The category `templates` is checked by the server (`template_only`). */
export const listingInputSchema: z.ZodType<ListingInput> = z
  .strictObject({
    title: z.string().trim().min(1).superRefine(maxChars(MARKET.titleMax)),
    category: z.enum(LISTING_CATEGORIES),
    tags: listingTags,
    notes: plainNote(MARKET.notesMax).optional(),
  })
  .transform(({ notes, ...rest }): ListingInput => (notes ? { ...rest, notes } : rest))

/** `PUT listings/:id/rating`: 1 to 5 whole stars and an optional plain review. */
export const ratingInputSchema: z.ZodType<{ stars: Stars; review?: string }> = z
  .strictObject({
    stars: z.literal([1, 2, 3, 4, 5]),
    review: plainNote(MARKET.reviewMax).optional(),
  })
  .transform(({ review, ...rest }) => (review ? { ...rest, review } : rest))

/** An id of a stored image: a ULID, or a fixed string for seed rows. */
export const mediaIdSchema = z.string().min(1).max(128)

/**
 * The images of one post (IM-spec "Data model"): at least `min` and at most `MEDIA_LIMITS.maxImages`, each a media id once,
 * in display order, with an optional description of at most `MEDIA_LIMITS.altMax` characters (trimmed; an empty one is dropped).
 */
const imageList = (min: number): z.ZodType<PostImage[]> =>
  z
    .array(
      z
        .strictObject({
          mediaId: mediaIdSchema,
          alt: z.string().trim().superRefine(maxChars(MEDIA_LIMITS.altMax)).optional(),
        })
        .transform(({ alt, ...rest }): PostImage => (alt ? { ...rest, alt } : rest)),
    )
    .min(min)
    .max(MEDIA_LIMITS.maxImages)
    .refine((images) => new Set(images.map((i) => i.mediaId)).size === images.length, { message: 'duplicate_media' })

/** The images of an Image post: 1 to 4. */
export const postImagesSchema: z.ZodType<PostImage[]> = imageList(1)
/** The images of a prompt or link post, and the list of an edit: 0 to 4 (an Image post keeps one: the server checks). */
const optionalImages = imageList(0)

const textPost = z
  .strictObject({ type: z.literal('text'), caption })
  .refine((p) => (p.caption ?? '').trim().length > 0, {
    path: ['caption'],
    message: 'caption_required',
  })

const videoPost = z.strictObject({
  type: z.literal('video'),
  caption,
  video: z.discriminatedUnion('source', [youtubeEmbed, vimeoEmbed]),
})

const linkPost = z
  .strictObject({
    type: z.literal('link'),
    caption,
    url: boundedUrl,
    // Older clients still send a `preview`. The server reads the page itself and stores its own (api/_data/repos/posts.ts),
    // so whatever was sent is accepted as it is, never fails a post, and is dropped here.
    preview: z.unknown().optional(),
    repo: repoRef.optional(),
    images: optionalImages.optional(),
    listing: listingInputSchema.optional(),
  })
  .transform(({ preview: _sent, ...rest }) => rest)

const promptPost = z.strictObject({
  type: z.literal('prompt'),
  caption,
  prompt: promptText,
  model: modelText.optional(),
  output: outputText.optional(),
  repo: repoRef.optional(),
  images: optionalImages.optional(),
  listing: listingInputSchema.optional(),
})

const codePost = z
  .strictObject({
    type: z.literal('code'),
    caption,
    code: codeText,
    language: languageText.optional(),
    sourceUrl: sourceUrlText.optional(),
    images: optionalImages.optional(),
    listing: listingInputSchema.optional(),
  })
  // An empty language or address means "none": it is not stored.
  .transform(({ language, sourceUrl, ...rest }) => ({
    ...rest,
    ...(language ? { language } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
  }))

const imagePost = z.strictObject({ type: z.literal('image'), caption, images: postImagesSchema })

export const newPostInputSchema: z.ZodType<NewPostInput> = z.discriminatedUnion('type', [
  textPost,
  videoPost,
  linkPost,
  promptPost,
  codePost,
  imagePost,
])

/** Editable post fields. The caller (the server) checks the field belongs to the post's type. */
export const postPatchSchema: z.ZodType<PostPatch> = z.strictObject({
  caption,
  prompt: promptText.optional(),
  model: modelText.optional(),
  output: outputText.optional(),
  url: boundedUrl.optional(),
  code: codeText.optional(),
  language: languageText.optional(),
  sourceUrl: sourceUrlText.optional(),
  images: optionalImages.optional(),
})

export const commentBodySchema = z.string().trim().min(1).superRefine(maxDisplayChars(LIMITS.comment))

// Chat (RC.4). The limits are CHAT_LIMITS (shared/rules/chat.ts). A message needs at least one part; that check lives in
// shared/chat-api.ts (`sendMessageSchema`), next to the other parts.

/** The text of a message: trimmed, possibly empty (the message may be only code or images), at most 4,000 characters displayed. */
export const messageBodySchema = z.string().trim().superRefine(maxDisplayChars(CHAT_LIMITS.bodyMax))

/** The one code block of a message: the text keeps its indentation (not trimmed), the label is trimmed. */
export const messageCodeSchema = z.strictObject({
  text: z.string().superRefine(maxChars(CHAT_LIMITS.codeMax)),
  label: z.string().trim().superRefine(maxChars(CHAT_LIMITS.codeLabelMax)).optional(),
})

/** The images of a message: 1 to 4, each once, in display order. A message image has no description. */
export const messageImagesSchema = z
  .array(z.strictObject({ mediaId: mediaIdSchema }))
  .min(1)
  .max(CHAT_LIMITS.imagesMax)
  .refine((images) => new Set(images.map((i) => i.mediaId)).size === images.length, { message: 'duplicate_media' })

/** A group's name: trimmed, 1 to 60 characters. */
export const conversationNameSchema = z.string().trim().min(1).superRefine(maxChars(CHAT_LIMITS.nameMax))

/** Trimmed and lowercased, so 'Maya' becomes 'maya'. Pass the result to the database, never the input. */
export const handleSchema: z.ZodType<string> = z
  .string()
  .trim()
  .toLowerCase()
  .min(LIMITS.handleMin)
  .max(LIMITS.handleMax)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'invalid_handle' })
  .refine((h) => !(RESERVED_HANDLES as readonly string[]).includes(h), { message: 'reserved_handle' })

/** A display name: trimmed, 1 to LIMITS.displayName code points. Used for profile patches and for the sign-up `name`. */
export const displayNameSchema = z.string().trim().min(1).superRefine(maxChars(LIMITS.displayName))

export const profilePatchSchema: z.ZodType<ProfilePatch> = z.strictObject({
  handle: handleSchema.optional(),
  displayName: displayNameSchema.optional(),
  // Trimmed first, so a whitespace-only bio becomes '' (clear).
  bio: z.string().trim().superRefine(maxChars(LIMITS.bio)).optional(),
  // '' means "remove it" (Settings, SPEC §6.9), the same as website.
  githubUsername: z
    .string()
    .trim()
    .refine((v) => v === '' || GITHUB_LOGIN.test(v), { message: 'invalid_github_username' })
    .optional(),
  // Trimmed first, so a whitespace-only value becomes '' (clear).
  website: z
    .string()
    .trim()
    .refine((v) => v === '' || isHttpUrl(v), { message: 'invalid_url' })
    .optional(),
  locale: z.enum(['en', 'he']).optional(),
  // A ready avatar upload of the person; null removes the photo (IM-spec §2). The server checks owner, kind and state.
  avatarMediaId: mediaIdSchema.nullable().optional(),
})

/** Feed query. `limit` is a number (routes convert query strings first); `before` is an opaque cursor. */
export const feedQuerySchema: z.ZodType<FeedQuery> = z.strictObject({
  tab: z.enum(['everyone', 'friends']),
  filter: z.enum(['all', 'prompts', 'projects']),
  limit: z.number().int().min(1).max(LIMITS.feedPageMax).default(10),
  before: z.string().min(1).max(LIMITS.cursorMax).optional(),
})

/** One of the six reaction ids (UX-spec §9.1); the database and the wire store ids, never emoji. */
export const reactionSchema = z.enum(REACTIONS)
