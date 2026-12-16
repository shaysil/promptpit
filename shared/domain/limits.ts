// Content limits (SPEC §6.4.1, §6.9, §13.2). One source of truth for the schemas, the server and the
// composer. The image limits (bytes, edges, count, alt text) are MEDIA_LIMITS in ../rules/media.ts (IM-spec §1, §3).

export const LIMITS = {
  caption: 5000,
  prompt: 20000,
  output: 20000,
  /** A code post's code (MK-spec §1); the same number as `MARKET.codeMax`. */
  code: 20000,
  language: 30,
  model: 60,
  comment: 2000,
  bio: 160,
  displayName: 60,
  handleMin: 3,
  handleMax: 30,
  passwordMin: 8,
  feedPageMax: 50,
  /** Longest opaque feed cursor (encodeCursor output); used by feedQuerySchema and decodeCursor. */
  cursorMax: 300,
  /** The GitHub facts a client may store on a post (`RepoRef.snapshot`). */
  repoDescription: 500,
  repoLanguage: 60,
  repoBranch: 255,
  /** The link preview a client may store on a Link post (`LinkPreview`, SPEC §6.6); the fetch cuts to the same sizes. */
  linkTitle: 300,
  linkDescription: 500,
  linkSiteName: 100,
  linkUrl: 2048,
} as const

/** Handles that would shadow a route (`/u/me`, `/settings`, ...) or look official. */
export const RESERVED_HANDLES = ['me', 'admin', 'api', 'settings', 'welcome', 'onboarding'] as const

/** GitHub logins: letters, digits and single hyphens, never at either end, 1 to 39 characters. */
export const GITHUB_LOGIN = /^(?!-)(?!.*--)[A-Za-z0-9-]{1,39}(?<!-)$/

/**
 * Length of a user-visible text, counted in Unicode code points (SPEC §6.4.1, §13.2), not UTF-16
 * units: one emoji is 1, not 2. Every max-length check in schemas.ts uses this, and the composer's
 * character counters MUST use it too, so the counter and validation never disagree.
 */
export const charCount = (s: string): number => Array.from(s).length
