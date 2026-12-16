import { describe, expect, it } from 'vitest'
import type { LinkPreview } from './domain/types.ts'
import { EmbedCheckSchema, LinkPreviewSchema, ReadmeSchema, RepoFileSchema, RepoInfoSchema, RepoTreeSchema } from './api.ts'

const repo = {
  owner: 'octocat',
  name: 'hello',
  fullName: 'octocat/hello',
  url: 'https://github.com/octocat/hello',
  description: null,
  language: 'TypeScript',
  stars: 3,
  pushedAt: '2026-12-01T10:00:00Z',
  defaultBranch: 'main',
  homepage: null,
  hasPages: true,
  live: { url: 'https://octocat.github.io/hello/', source: 'pages' as const },
}

describe('proxy response schemas', () => {
  it('RepoInfo accepts a repo with and without a live site, and rejects an unknown source or key', () => {
    expect(RepoInfoSchema.parse(repo)).toEqual(repo)
    expect(RepoInfoSchema.parse({ ...repo, live: null, hasPages: false }).live).toBeNull()
    expect(RepoInfoSchema.safeParse({ ...repo, live: { url: 'https://x.dev', source: 'author' } }).success).toBe(false)
    expect(RepoInfoSchema.parse({ ...repo, isTemplate: true }).isTemplate).toBe(true)
    expect(RepoInfoSchema.safeParse({ ...repo, isTemplate: 'yes' }).success).toBe(false)
    expect(RepoInfoSchema.safeParse({ ...repo, token: 'x' }).success).toBe(false)
    expect(RepoInfoSchema.safeParse({ ...repo, stars: -1 }).success).toBe(false)
  })

  it('RepoTree takes blobs and trees, with an optional size', () => {
    const tree = { ref: 'main', sha: 'abc', truncated: false, entries: [{ path: 'src', type: 'tree' }, { path: 'src/a.ts', type: 'blob', size: 10 }] }
    expect(RepoTreeSchema.parse(tree)).toEqual(tree)
    expect(RepoTreeSchema.safeParse({ ...tree, entries: [{ path: 'x', type: 'commit' }] }).success).toBe(false)
  })

  it('RepoFile takes the four kinds, and content only as a string', () => {
    for (const kind of ['text', 'image', 'binary', 'too_large'] as const) {
      expect(RepoFileSchema.safeParse({ path: 'a', size: 1, kind, rawUrl: 'https://raw.githubusercontent.com/o/r/main/a' }).success).toBe(true)
    }
    expect(RepoFileSchema.safeParse({ path: 'a', size: 1, kind: 'text', content: 1, rawUrl: 'u' }).success).toBe(false)
    expect(RepoFileSchema.safeParse({ path: 'a', size: 1, kind: 'video', rawUrl: 'u' }).success).toBe(false)
  })

  it('Readme allows a null html and EmbedCheck limits the reason', () => {
    expect(ReadmeSchema.parse({ html: null })).toEqual({ html: null })
    expect(ReadmeSchema.safeParse({ path: 'README.md' }).success).toBe(false)
    expect(EmbedCheckSchema.parse({ embeddable: false, reason: 'csp-frame-ancestors', finalUrl: 'https://a.dev/' }).reason).toBe('csp-frame-ancestors')
    expect(EmbedCheckSchema.safeParse({ embeddable: false, reason: 'because' }).success).toBe(false)
  })

  it('LinkPreview mirrors the domain LinkPreview type', () => {
    const preview: LinkPreview = { url: 'https://a.dev/', title: 'A', fetchedAt: '2026-12-11T00:00:00Z' }
    const parsed: LinkPreview = LinkPreviewSchema.parse(preview)
    expect(parsed).toEqual(preview)
    expect(LinkPreviewSchema.safeParse({ ...preview, url: 'javascript:alert(1)' }).success).toBe(false)
  })

  it('rejects javascript: and data: values in every URL field, and http: for the live site', () => {
    const bad = ['javascript:alert(1)', 'data:text/html,x']
    const file = { path: 'a', size: 1, kind: 'text' as const, rawUrl: 'https://raw.githubusercontent.com/o/r/main/a' }
    for (const url of bad) {
      expect(RepoInfoSchema.safeParse({ ...repo, url }).success, `url ${url}`).toBe(false)
      expect(RepoInfoSchema.safeParse({ ...repo, homepage: url }).success, `homepage ${url}`).toBe(false)
      expect(RepoInfoSchema.safeParse({ ...repo, live: { url, source: 'homepage' } }).success, `live.url ${url}`).toBe(false)
      expect(RepoFileSchema.safeParse({ ...file, rawUrl: url }).success, `rawUrl ${url}`).toBe(false)
      expect(EmbedCheckSchema.safeParse({ embeddable: true, finalUrl: url }).success, `finalUrl ${url}`).toBe(false)
    }
    expect(RepoInfoSchema.safeParse({ ...repo, live: { url: 'http://octocat.github.io/hello/', source: 'pages' } }).success).toBe(false)
    expect(RepoInfoSchema.safeParse({ ...repo, homepage: 'http://example.dev/' }).success).toBe(true)
    expect(RepoFileSchema.safeParse(file).success).toBe(true)
  })
})
