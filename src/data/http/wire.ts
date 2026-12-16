// Response schemas for the data routes (shapes: shared/data-api.ts). Loose objects: unknown keys pass through, a
// missing or mistyped field fails the response.
import { z } from 'zod'
import type { AccountSummary, FeedPageWire, IncomingRequest, LikeResult, LikersWire, NotificationWire, PostCounts, PostWire, ResetResult, SessionInfo, SimulateResult, UnreadCount } from '@shared/data-api.ts'
import { reactionSchema } from '@shared/domain/schemas.ts'
import { SOCIAL_PROVIDERS } from '@shared/domain/social.ts'
import { LISTING_CATEGORIES } from '@shared/rules/market.ts'
import type { ListingWire, MarketCardWire, MarketPageWire, RatingResult, RatingsPageWire, SaveResult, TagSuggestion } from '@shared/market-api.ts'
import type { AlertPrefs, Comment, FriendRequest, FriendState, Post, User } from '@shared/domain/types.ts'

const str = z.string()
const opt = z.string().optional()

export const nothing = z.undefined()
/** Better Auth answers of which nothing is read. */
export const anything = z.unknown()

export const user: z.ZodType<User> = z.looseObject({
  id: str,
  handle: str,
  displayName: str,
  role: z.enum(['member', 'admin']),
  bio: opt,
  githubUsername: opt,
  website: opt,
  locale: z.enum(['en', 'he']),
  createdAt: str,
})
export const users = z.array(user)
/** `GET /posts/:id/likers` (UX.3, UX.4): the people with their reactions, and the count of each reaction over every row. */
export const likers: z.ZodType<LikersWire> = z.looseObject({
  items: z.array(z.looseObject({ user, reaction: reactionSchema })),
  counts: z.partialRecord(reactionSchema, z.number()),
})

export const sessionInfo: z.ZodType<SessionInfo> = z.looseObject({ user, email: str, onboarded: z.boolean(), devTools: z.boolean().optional() })

/** Sign-up and sign-in successes, and `get-session` (which is `null` when signed out): Better Auth's trimmed JSON. */
export const authResult = z.looseObject({ user: z.looseObject({ id: str }) })
export const authSession = authResult.nullable()
export const socialProviders = z.looseObject({ providers: z.array(z.enum(SOCIAL_PROVIDERS)) })
/** `sign-in/social` and `link-social`: where the browser goes next. It reaches `location.assign`, so https only. */
export const socialStart = z.looseObject({ url: z.url({ protocol: /^https$/ }) })
/** `list-accounts`, trimmed by the server to the provider ids. */
export const linkedAccounts = z.array(z.looseObject({ providerId: str }))

const repo = z.looseObject({
  owner: str,
  name: str,
  url: str,
  liveUrl: opt,
  liveUrlSource: z.enum(['pages', 'homepage', 'author']).optional(),
  snapshot: z
    .looseObject({ description: opt, language: opt, stars: z.number(), pushedAt: str, defaultBranch: str, fetchedAt: str })
    .optional(),
})
const preview = z.looseObject({ url: str, title: opt, description: opt, image: opt, siteName: opt, favicon: opt, fetchedAt: str })

// What a reader gets for a post image (PostImageView): the media id and its description, and the size and type the grid needs.
const postImages = z.array(z.looseObject({ mediaId: str, alt: opt, width: z.number(), height: z.number(), mime: z.enum(['image/webp', 'image/gif']), thumbReady: z.boolean() }))

const listingSummary = z.looseObject({
  title: str,
  category: z.enum(LISTING_CATEGORIES),
  tags: z.array(str),
  listed: z.boolean(),
})

const topReactions = z.array(reactionSchema).max(3).optional()

const base = {
  id: str,
  authorId: str,
  caption: opt,
  createdAt: str,
  editedAt: opt,
  likeCount: z.number(),
  commentCount: z.number(),
  listing: listingSummary.optional(),
  topReactions: topReactions,
}

export const post: z.ZodType<Post> = z.discriminatedUnion('type', [
  z.looseObject({ ...base, type: z.literal('text') }),
  z.looseObject({ ...base, type: z.literal('image'), images: postImages }),
  z.looseObject({
    ...base,
    type: z.literal('video'),
    video: z.looseObject({ source: z.enum(['youtube', 'vimeo']), id: str, url: str }),
  }),
  z.looseObject({ ...base, type: z.literal('link'), url: str, preview: preview.optional(), repo: repo.optional(), images: postImages.optional() }),
  z.looseObject({ ...base, type: z.literal('prompt'), prompt: str, model: opt, output: opt, repo: repo.optional(), images: postImages.optional() }),
  z.looseObject({ ...base, type: z.literal('code'), code: str, language: opt, sourceUrl: opt, images: postImages.optional() }),
])

export const comment: z.ZodType<Comment> = z.looseObject({
  id: str,
  postId: str,
  authorId: str,
  body: str,
  createdAt: str,
  editedAt: opt,
})
export const comments = z.array(comment)

export const postCounts: z.ZodType<PostCounts> = z.looseObject({ prompts: z.number(), projects: z.number(), posts: z.number() })

const latestLiker = z.record(str, user)
// UX.1: `reactionOf` is absent in answers that do not build it yet (UX.3 fills it, and existing test fixtures omit it); absent means every like is a plain `like`.
const reactionOf = z.record(str, reactionSchema).default({})

export const postWire: z.ZodType<PostWire> = z.intersection(post, z.looseObject({ latestLiker, reactionOf }))

export const feedPage: z.ZodType<FeedPageWire> = z.looseObject({
  items: z.array(post),
  hasMore: z.boolean(),
  nextCursor: str.nullable(),
  likedIds: z.array(str),
  latestComments: z.record(str, comments),
  latestLiker,
  reactionOf,
  authors: z.record(str, user),
})

export const liked = z.looseObject({ liked: z.boolean(), reaction: reactionSchema.optional() })
export const likeResult: z.ZodType<LikeResult> = z.looseObject({
  liked: z.boolean(),
  likeCount: z.number(),
  reaction: reactionSchema.optional(),
  topReactions,
})
export const strings = z.array(str)

const requestStatus = z.enum(['pending', 'accepted', 'declined', 'cancelled'])
export const friendRequest: z.ZodType<FriendRequest> = z.looseObject({
  id: str,
  fromId: str,
  toId: str,
  status: requestStatus,
  createdAt: str,
  respondedAt: opt,
})
export const friendState: z.ZodType<FriendState> = z.looseObject({
  state: z.enum(['self', 'none', 'outgoing', 'incoming', 'friends']),
  requestId: opt,
})
export const incoming: z.ZodType<IncomingRequest[]> = z.array(z.looseObject({ request: friendRequest, from: user }))

export const notifications: z.ZodType<NotificationWire[]> = z.array(
  z.looseObject({
    id: str,
    recipientId: str,
    type: z.enum(['like', 'comment', 'friend_request', 'friend_accept', 'friend_post', 'mention', 'listing_saved', 'listing_reviewed']),
    actorIds: z.array(str),
    postId: opt,
    commentId: opt,
    conversationId: opt,
    messageId: opt,
    requestId: opt,
    createdAt: str,
    updatedAt: str,
    readAt: opt,
    groupKey: opt,
    requestStatus: requestStatus.optional(),
    quote: opt,
    conversationName: opt,
    stars: z.literal([1, 2, 3, 4, 5]).optional(),
    reaction: z.union([reactionSchema, z.literal('mixed')]).optional(),
  }),
)
export const unreadCount: z.ZodType<UnreadCount> = z.looseObject({ count: z.number() })

export const alertPrefs: z.ZodType<AlertPrefs> = z.looseObject({
  userId: str,
  like: z.boolean(),
  comment: z.boolean(),
  friend_request: z.boolean(),
  friend_accept: z.boolean(),
  friend_post: z.boolean(),
  mention: z.boolean(),
  listing_saved: z.boolean(),
  listing_reviewed: z.boolean(),
})

export const accounts: z.ZodType<AccountSummary[]> = z.array(
  z.looseObject({
    userId: str,
    displayName: str,
    handle: str.nullable(),
    email: str,
    createdAt: str,
    hasPassword: z.boolean(),
    blocked: z.boolean(),
  }),
)

/** The demo tools (M2.12). */
export const simulateResult: z.ZodType<SimulateResult> = z.looseObject({ actions: z.number() })
export const resetResult: z.ZodType<ResetResult> = z.looseObject({ inserted: z.number() })

// The code market (MK.3 shapes).
const stars = z.literal([1, 2, 3, 4, 5])

export const listingWire: z.ZodType<ListingWire> = z.looseObject({
  postId: str,
  title: str,
  category: z.enum(LISTING_CATEGORIES),
  tags: z.array(str),
  notes: opt,
  isTemplate: z.boolean().optional(),
  listedAt: str,
  unlistedAt: opt,
  updatedAt: str,
  saveCount: z.number(),
  usedCount: z.number(),
  ratingCount: z.number(),
  ratingSum: z.number(),
  listed: z.boolean(),
  viewerSaved: z.boolean(),
  viewerRating: z.looseObject({ stars, review: opt }).optional(),
})

export const marketCard: z.ZodType<MarketCardWire> = z.looseObject({
  postId: str,
  type: z.enum(['prompt', 'code', 'link']),
  listing: listingWire,
  author: user,
  preview: opt,
  repo: repo.optional(),
})
export const marketCards = z.array(marketCard)
export const marketPage: z.ZodType<MarketPageWire> = z.looseObject({ items: marketCards, nextCursor: str.nullable() })

export const ratingsPage: z.ZodType<RatingsPageWire> = z.looseObject({
  items: z.array(z.looseObject({ postId: str, user, stars, review: opt, createdAt: str, editedAt: opt })),
  nextCursor: str.nullable(),
})
export const saveResult: z.ZodType<SaveResult> = z.looseObject({ saved: z.boolean(), saveCount: z.number() })
export const ratingResult: z.ZodType<RatingResult> = z.looseObject({ ratingCount: z.number(), ratingSum: z.number() })
export const tagSuggestions: z.ZodType<TagSuggestion[]> = z.array(z.looseObject({ tag: str, count: z.number() }))
