// Wire contract of the data routes (PLAN M2.7 onward, SPEC §8.5). Shared by api/ (which serves them) and src/data
// (which calls them). Relative imports with extensions: api/ is type-checked with nodenext. M2.7 adds the first part;
// M2.9 and M2.12 append theirs.
import { z } from 'zod'
import type { AlertPrefs, Comment, FeedPage, FeedQuery, FriendRequest, Notification, Post, Reaction, Stars, User } from './domain/types.ts'
import { LIMITS } from './domain/limits.ts'
import { commentBodySchema, reactionSchema } from './domain/schemas.ts'
import type { MediaKind, MediaMime } from './rules/media.ts'

/** What `GET /me` and `POST /me/onboarding` return: the person, their email (only they ever see it) and onboarding state. */
export interface SessionInfo {
  user: User
  email: string
  onboarded: boolean
  /** The server runs locally against a local database, so the demo tools (SPEC §6.11) work. Absent means false. */
  devTools?: boolean
}

/** One row of the admin's account list (every account with a way to sign in; seed people are not accounts). */
export interface AccountSummary {
  userId: string
  displayName: string
  /** null for an account whose profile has not been created yet (sign-up's profile step failed). */
  handle: string | null
  email: string
  createdAt: string
  /** False for a GitHub or Google account: it has no password to reset. */
  hasPassword: boolean
  /** An admin blocked it: no sign-in works. */
  blocked: boolean
}

/** Better Auth's own limit for a password (`emailAndPassword.maxPasswordLength`). */
export const PASSWORD_MAX = 128

/** `POST /admin/accounts/:userId/password`. Same length rules as sign-up. */
export const adminPasswordBodySchema = z.strictObject({
  newPassword: z.string().min(LIMITS.passwordMin).max(PASSWORD_MAX),
})
export type AdminPasswordBody = z.infer<typeof adminPasswordBodySchema>

/** One page of posts plus what the feed needs to draw it without a request per post (PLAN M2.8, SPEC §6.3, §6.4.3). */
export interface FeedPageWire extends FeedPage {
  /** The ids, among `items`, that the caller has liked (reacted to, with any reaction). */
  likedIds: string[]
  /** The caller's reaction on the posts among `items` where it is not `like`, by post id; a liked id missing here means `like` (UX-spec §9.1). */
  reactionOf: Record<string, Reaction>
  /** The 2 latest comments per post (oldest first), by post id; a post with none is absent. */
  latestComments: Record<string, Comment[]>
  /** The newest liker per post, by post id (the likers line, SPEC §6.4.3); a post with no likes is absent. */
  latestLiker: Record<string, User>
  /** The authors of `items`, by user id, each once. */
  authors: Record<string, User>
}

/** `GET /posts/:id`: the post, with its newest liker in the same shape as the feed page. */
export type PostWire = Post & Pick<FeedPageWire, 'latestLiker' | 'reactionOf'>

/** `GET /users/:id/post-counts`: the profile summary's counts. A prompt with a repo is both a prompt and a project. */
export interface PostCounts {
  prompts: number
  projects: number
  /** Every post of the person, of any type (the new-member card shows while it is 0). */
  posts: number
}

/** `PUT /posts/:id/like` body (UX-spec D18): no body and `{}` both mean `like`. */
export const likeBodySchema = z.strictObject({ reaction: reactionSchema.optional() })
export type LikeBody = z.infer<typeof likeBodySchema>

/** `PUT` and `DELETE /posts/:id/like`. */
export interface LikeResult {
  liked: boolean
  likeCount: number
  /** The caller's reaction after the call; only when `liked`. */
  reaction?: Reaction
  /** The post's top reactions after the call (UX-spec §9.1); absent when only `like` reactions remain. */
  topReactions?: Reaction[]
}

/** `GET /posts/:id/like`. */
export interface LikeState {
  liked: boolean
  /** Only when `liked`. */
  reaction?: Reaction
}

export interface LikerWire {
  user: User
  reaction: Reaction
}

/** `GET /posts/:id/likers`: the newest `LIST_MAX` people with their reactions, and the count per reaction over every row. */
export interface LikersWire {
  items: LikerWire[]
  counts: Partial<Record<Reaction, number>>
}

export const FEED_PAGE_SIZE = 10
/** Most comments one `GET /posts/:id/comments?latest=N` returns. */
export const LATEST_COMMENTS_MAX = 50
/** Most rows `GET /posts/:id/comments` (without `latest`) and `GET /posts/:id/likers` return: the newest ones. */
export const LIST_MAX = 500

/** A query-string integer: digits only, then a range check. */
const intParam = (min: number, max: number) =>
  z
    .string()
    .regex(/^[0-9]{1,4}$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max))

const cursorParam = z.string().min(1).max(LIMITS.cursorMax)

/** `GET /feed` query. Absent `tab`, `filter` and `limit` mean everyone, all and 10. */
export const feedQueryParamsSchema: z.ZodType<FeedQuery> = z.strictObject({
  tab: z.enum(['everyone', 'friends']).default('everyone'),
  filter: z.enum(['all', 'prompts', 'projects']).default('all'),
  limit: intParam(1, LIMITS.feedPageMax).default(FEED_PAGE_SIZE),
  before: cursorParam.optional(),
})

/** `GET /users/:id/posts` query: `filter=projects` keeps the posts with a repo (the profile's Projects card). */
export const pageQueryParamsSchema: z.ZodType<{ limit: number; before?: string; filter?: 'projects' }> = z.strictObject({
  limit: intParam(1, LIMITS.feedPageMax).default(FEED_PAGE_SIZE),
  before: cursorParam.optional(),
  filter: z.literal('projects').optional(),
})

/** `GET /posts/:id/comments` query. */
export const commentsQueryParamsSchema: z.ZodType<{ latest?: number }> = z.strictObject({
  latest: intParam(1, LATEST_COMMENTS_MAX).optional(),
})

/** `POST /posts/:id/comments` and `PATCH /comments/:id`. */
export const commentInputSchema = z.strictObject({ body: commentBodySchema })
export type CommentInput = z.infer<typeof commentInputSchema>

// Users, friends, notifications and alert preferences (M2.9)

/** `GET /friends/incoming`: one pending request and who sent it. */
export interface IncomingRequest {
  request: FriendRequest
  from: User
}

/**
 * One row of `GET /notifications`. `requestStatus` is the linked friend request's status, absent without one. Only
 * `pending` can be answered; `accepted` stays after a later unfriend. `quote` is the start of the comment a comment
 * alert is about. `conversationName` is the name of the group a chat `mention` was made in (none for a direct conversation);
 * `conversationId` and `messageId` (from `Notification`) name the message (RC-spec §6).
 */
export interface NotificationWire extends Notification {
  requestStatus?: FriendRequest['status']
  quote?: string
  conversationName?: string
  /** A `listing_reviewed` alert: the stars of the rating (MK-spec §4); `quote` is the first line of the review. */
  stars?: Stars
  /** A `like` alert: the one reaction every current actor used, or `'mixed'`; absent means all `like` (UX-spec §8.7). */
  reaction?: Reaction | 'mixed'
}

/** `GET /notifications/unread-count`: unread rows, so a group counts once (SPEC §6.10). */
export interface UnreadCount {
  count: number
}

export const NOTIFICATIONS_PAGE_SIZE = 50
export const NOTIFICATIONS_MAX = 100
export const SUGGESTIONS_DEFAULT = 5
export const SUGGESTIONS_MAX = 50

/** `GET /notifications` query. */
export const notificationsQueryParamsSchema: z.ZodType<{ limit: number }> = z.strictObject({
  limit: intParam(1, NOTIFICATIONS_MAX).default(NOTIFICATIONS_PAGE_SIZE),
})

/** `GET /friends/suggestions` query. */
export const suggestionsQueryParamsSchema: z.ZodType<{ limit: number }> = z.strictObject({
  limit: intParam(1, SUGGESTIONS_MAX).default(SUGGESTIONS_DEFAULT),
})

/** `POST /friends/requests`. The sender is the session's person. */
export const friendRequestInputSchema = z.strictObject({ toId: z.string().min(1).max(128) })
export type FriendRequestInput = z.infer<typeof friendRequestInputSchema>

/** `PATCH /prefs/alerts`: only the keys sent change. */
export const alertPrefsPatchSchema: z.ZodType<Partial<Omit<AlertPrefs, 'userId'>>> = z.strictObject({
  like: z.boolean().optional(),
  comment: z.boolean().optional(),
  friend_request: z.boolean().optional(),
  friend_accept: z.boolean().optional(),
  friend_post: z.boolean().optional(),
  mention: z.boolean().optional(),
  listing_saved: z.boolean().optional(),
  listing_reviewed: z.boolean().optional(),
})

// Demo tools (M2.12, SPEC §6.11): local development only. Their paths are not in DATA_ROUTES, so a production build
// carries none of them (src/data/http/demo.ts names them in code that only a dev build keeps).

/** `POST /dev/act-as`: the session becomes this person's. */
export const actAsBodySchema = z.strictObject({ userId: z.string().min(1).max(128) })
/** `POST /dev/simulate`: seeded people act on this person (default: the caller). */
export const simulateBodySchema = z.strictObject({ targetUserId: z.string().min(1).max(128).optional() })
/** `POST /dev/simulate`. */
export interface SimulateResult {
  actions: number
}
/** `POST /dev/reset`: how many seed rows were inserted again. */
export interface ResetResult {
  inserted: number
}

// Images (IM.9, IM-spec "Upload, check and read"). The files go straight to the bucket; these are the ticket and the checks.

/** `POST /media/uploads`: what the browser says it will send. The server checks the limits (`checkUpload`) and then the object. */
export const uploadRequestSchema = z.strictObject({
  kind: z.enum(['post', 'avatar', 'message']),
  mime: z.enum(['image/webp', 'image/gif']),
  bytes: z.number().int().min(1),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
})
export type UploadRequest = z.infer<typeof uploadRequestSchema>

/** A presigned POST: send `fields` and then the file part (named `file`, last) to `url`. */
export interface UploadTicketWire {
  mediaId: string
  upload: { url: string; fields: Record<string, string> }
}

/** `POST /media/:id/complete`: the checked image. */
export interface MediaWire {
  id: string
  kind: MediaKind
  mime: MediaMime
  width: number
  height: number
  bytes: number
}

/**
 * The URL the browser POSTs the file to: a bucket (https, or http only on this machine, a local bucket in development) or, with
 * the database store (`BLOB_STORE=db`, IM.24), exactly this server's `/api/data/media/blob/uploads/<id>` with the signed values
 * in its query. Nothing else, so a ticket can never send the file to another site.
 */
const OWN_UPLOAD_URL = /^\/api\/data\/media\/blob\/uploads\/[A-Za-z0-9-]+\?[A-Za-z0-9=&%._-]+$/
const bucketUrl = z.string().refine((value) => {
  if (OWN_UPLOAD_URL.test(value)) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'))
  } catch {
    return false
  }
})

/** The browser reads the ticket, the checked image and the usage with these (the server builds them from its own types). */
export const uploadTicketSchema = z.object({
  mediaId: z.string(),
  upload: z.object({ url: bucketUrl, fields: z.record(z.string(), z.string()) }),
}) satisfies z.ZodType<UploadTicketWire>
export const mediaWireSchema = z.object({
  id: z.string(),
  kind: z.enum(['post', 'avatar', 'message']),
  mime: z.enum(['image/webp', 'image/gif']),
  width: z.number(),
  height: z.number(),
  bytes: z.number(),
}) satisfies z.ZodType<MediaWire>
export const mediaUsageSchema = z.object({ usedBytes: z.number(), quota: z.number() }) satisfies z.ZodType<MediaUsageWire>

export const mediaCohortSchema = z.object({
  usedBytes: z.number(),
  cap: z.number(),
  uploadsThisMonth: z.number(),
  uploadsCap: z.number(),
}) satisfies z.ZodType<MediaCohortWire>

/** `GET /media/cohort` (admin only): the cohort's stored bytes against the shared cap, and this UTC month's uploads against theirs. */
export interface MediaCohortWire {
  usedBytes: number
  cap: number
  uploadsThisMonth: number
  uploadsCap: number
}

/** `GET /media/usage`: the caller's stored image bytes (ready and pending, seed rows excluded) and the per-person quota. */
export interface MediaUsageWire {
  usedBytes: number
  quota: number
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value))
  const text = search.toString()
  return text ? `?${text}` : ''
}
const id = encodeURIComponent

/** Path builders for the data routes (everything is under /api/data). */
export const DATA_ROUTES = {
  me: () => '/api/data/me',
  onboarding: () => '/api/data/me/onboarding',
  adminAccounts: () => '/api/data/admin/accounts',
  adminPassword: (userId: string) => `/api/data/admin/accounts/${id(userId)}/password`,
  adminBlock: (userId: string) => `/api/data/admin/accounts/${id(userId)}/block`,
  adminUnblock: (userId: string) => `/api/data/admin/accounts/${id(userId)}/unblock`,
  // Posts, comments and likes (M2.8)
  feed: (q: Partial<FeedQuery> = {}) => `/api/data/feed${query({ tab: q.tab, filter: q.filter, limit: q.limit, before: q.before })}`,
  userPosts: (userId: string, q: { limit?: number; before?: string; filter?: 'projects' } = {}) =>
    `/api/data/users/${id(userId)}/posts${query({ limit: q.limit, before: q.before, filter: q.filter })}`,
  userPostCounts: (userId: string) => `/api/data/users/${id(userId)}/post-counts`,
  posts: () => '/api/data/posts',
  post: (postId: string) => `/api/data/posts/${id(postId)}`,
  postRepo: (postId: string) => `/api/data/posts/${id(postId)}/repo`,
  models: () => '/api/data/models',
  postComments: (postId: string, latest?: number) => `/api/data/posts/${id(postId)}/comments${query({ latest })}`,
  comment: (commentId: string) => `/api/data/comments/${id(commentId)}`,
  postLike: (postId: string) => `/api/data/posts/${id(postId)}/like`,
  postLikers: (postId: string) => `/api/data/posts/${id(postId)}/likers`,
  // Users, friends, notifications and alert preferences (M2.9)
  users: () => '/api/data/users',
  user: (userId: string) => `/api/data/users/${id(userId)}`,
  userByHandle: (handle: string) => `/api/data/users/by-handle/${id(handle)}`,
  userFriends: (userId: string) => `/api/data/users/${id(userId)}/friends`,
  userFriendIds: (userId: string) => `/api/data/users/${id(userId)}/friend-ids`,
  friendState: (otherId: string) => `/api/data/friends/state/${id(otherId)}`,
  friendRequests: () => '/api/data/friends/requests',
  friendRequestTo: (toId: string) => `/api/data/friends/requests/to/${id(toId)}`,
  friendRequestAccept: (requestId: string) => `/api/data/friends/requests/${id(requestId)}/accept`,
  friendRequestDecline: (requestId: string) => `/api/data/friends/requests/${id(requestId)}/decline`,
  friend: (otherId: string) => `/api/data/friends/${id(otherId)}`,
  incomingRequests: () => '/api/data/friends/incoming',
  friendSuggestions: (limit?: number) => `/api/data/friends/suggestions${query({ limit })}`,
  notifications: (limit?: number) => `/api/data/notifications${query({ limit })}`,
  unreadCount: () => '/api/data/notifications/unread-count',
  notificationRead: (notificationId: string) => `/api/data/notifications/${id(notificationId)}/read`,
  notificationsReadAll: () => '/api/data/notifications/read-all',
  alertPrefs: () => '/api/data/prefs/alerts',
  // Images (IM.9). `media(id, 'thumb')` answers a 302 to a signed URL of the thumbnail.
  mediaUploads: () => '/api/data/media/uploads',
  mediaUsage: () => '/api/data/media/usage',
  mediaCohort: () => '/api/data/media/cohort',
  mediaComplete: (mediaId: string) => `/api/data/media/${id(mediaId)}/complete`,
  media: (mediaId: string, variant?: 'thumb') => `/api/data/media/${id(mediaId)}${query({ v: variant })}`,
  // The proxy routes (M6, mounted in the data router; responses in shared/api.ts)
  githubRepo: (owner: string, repo: string) => `/api/data/github/repo${query({ owner, repo })}`,
  githubTree: (owner: string, repo: string, ref: string, path?: string) => `/api/data/github/tree${query({ owner, repo, ref, path })}`,
  githubFile: (owner: string, repo: string, ref: string, path: string) => `/api/data/github/file${query({ owner, repo, ref, path })}`,
  githubReadme: (owner: string, repo: string) => `/api/data/github/readme${query({ owner, repo })}`,
  embedCheck: (url: string) => `/api/data/embed-check${query({ url })}`,
  linkPreview: (url: string) => `/api/data/link-preview${query({ url })}`,
} as const
