// Response schemas of the proxy routes (SPEC §8.5): GitHub, embed check and link preview. Shared by api/ (which builds the
// bodies) and src/data/api-client.ts (which validates them). `ApiErrorCode` and the error envelope live in ./http.ts.
// Relative imports with extensions: api/ is type-checked with nodenext.
import { z } from 'zod'
import { httpUrl, httpsUrl, linkPreviewSchema } from './domain/schemas.ts'

/** `GET /api/github/repo`: metadata plus the resolved live site (SPEC §6.5.2). */
export const RepoInfoSchema = z.strictObject({
  owner: z.string(),
  name: z.string(),
  fullName: z.string(),
  url: httpUrl,
  description: z.string().nullable(),
  language: z.string().nullable(),
  stars: z.number().int().nonnegative(),
  pushedAt: z.string(),
  defaultBranch: z.string(),
  homepage: httpUrl.nullable(),
  hasPages: z.boolean(),
  live: z.strictObject({ url: httpsUrl, source: z.enum(['pages', 'homepage']) }).nullable(),
  /** Present (true) only for a GitHub template repository; the composer offers the Templates category for it (MK-spec §2). */
  isTemplate: z.boolean().optional(),
})
export type RepoInfo = z.infer<typeof RepoInfoSchema>

/** `GET /api/github/tree`: the recursive tree; `truncated` when GitHub cut the list short. */
export const RepoTreeSchema = z.strictObject({
  ref: z.string(),
  sha: z.string(),
  truncated: z.boolean(),
  entries: z.array(
    z.strictObject({
      path: z.string(),
      type: z.enum(['blob', 'tree']),
      size: z.number().int().nonnegative().optional(),
    }),
  ),
})
export type RepoTree = z.infer<typeof RepoTreeSchema>

/** `GET /api/github/file`: raw text, or a marker when the file is an image, binary or over 1 MB. */
export const RepoFileSchema = z.strictObject({
  path: z.string(),
  size: z.number().int().nonnegative(),
  kind: z.enum(['text', 'image', 'binary', 'too_large']),
  content: z.string().optional(),
  rawUrl: httpUrl,
})
export type RepoFile = z.infer<typeof RepoFileSchema>

/** `GET /api/github/readme`: sanitized HTML with absolute URLs, or null when the repo has no README. */
export const ReadmeSchema = z.strictObject({
  html: z.string().nullable(),
  path: z.string().optional(),
})
export type Readme = z.infer<typeof ReadmeSchema>

/** `GET /api/embed-check`: whether the site allows framing, from enforced headers only. */
export const EmbedCheckSchema = z.strictObject({
  embeddable: z.boolean(),
  reason: z.enum(['x-frame-options', 'csp-frame-ancestors', 'unreachable']).optional(),
  finalUrl: httpUrl.optional(),
})
export type EmbedCheck = z.infer<typeof EmbedCheckSchema>

/** `GET /api/link-preview`: the `LinkPreview` of SPEC §8.4. */
export const LinkPreviewSchema = linkPreviewSchema
export type LinkPreviewResponse = z.infer<typeof LinkPreviewSchema>
