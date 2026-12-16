// TanStack Query keys for app data, and the edits of cached posts.
import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import type { FeedFilter, FeedPage, FeedTab, Post, Reaction } from '@shared/domain/types.ts'
import type { MarketQuery } from '@shared/market-api.ts'

export const STALE_MS = 30_000

/** The part of a market query that names a list: the cursor is the page, and an unset filter is no filter. */
function marketFilters(q: Partial<MarketQuery>): Record<string, string> {
  const { q: text, category, tag, sort, tab } = q
  return {
    ...(text ? { q: text } : {}),
    ...(category ? { category } : {}),
    ...(tag ? { tag } : {}),
    ...(sort ? { sort } : {}),
    tab: tab ?? 'all',
  }
}

export const keys = {
  session: ['session'] as const,
  socialProviders: ['socialProviders'] as const,
  connectedProviders: ['connectedProviders'] as const,
  feeds: ['feed'] as const,
  feed: (tab: FeedTab, filter: FeedFilter) => ['feed', tab, filter] as const,
  feedHeads: ['feedHead'] as const,
  feedHead: (tab: FeedTab, filter: FeedFilter) => ['feedHead', tab, filter] as const,
  userPostsAll: ['userPosts'] as const,
  userPosts: (userId: string) => ['userPosts', userId] as const,
  /** Not under `userPosts`: those caches hold pages, and these a plain list. */
  userProjectsAll: ['userProjects'] as const,
  userProjects: (userId: string) => ['userProjects', userId] as const,
  posts: ['post'] as const,
  post: (postId: string) => ['post', postId] as const,
  latestLiker: (postId: string) => ['latestLiker', postId] as const,
  models: ['models'] as const,
  /** Not under `feed`: those caches hold pages, and `patchPost` walks them. */
  live: ['live'] as const,
  postCountsAll: ['postCounts'] as const,
  postCounts: (userId: string) => ['postCounts', userId] as const,
  commentsAll: ['comments'] as const,
  commentsOf: (postId: string) => ['comments', postId] as const,
  comments: (postId: string, latest?: number) => ['comments', postId, latest ?? 'all'] as const,
  /** The signed-in person's reaction to a post: `Reaction | null` (none). The name is from before reactions. */
  hasLiked: (postId: string) => ['hasLiked', postId] as const,
  likers: (postId: string) => ['likers', postId] as const,
  users: ['users'] as const,
  userAll: ['user'] as const,
  user: (userId: string) => ['user', userId] as const,
  userByHandle: (handle: string) => ['user', 'handle', handle] as const,
  friendStates: ['friendState'] as const,
  friendState: (otherId: string) => ['friendState', otherId] as const,
  friendsAll: ['friends'] as const,
  friends: (userId: string) => ['friends', userId] as const,
  incoming: ['incoming'] as const,
  suggestionsAll: ['suggestions'] as const,
  suggestions: (limit: number) => ['suggestions', limit] as const,
  notifications: ['notifications'] as const,
  notificationList: (limit: number) => ['notifications', 'list', limit] as const,
  unread: ['notifications', 'unread'] as const,
  alertPrefs: ['alertPrefs'] as const,
  accounts: ['accounts'] as const,
  storage: ['storage'] as const,
  mediaUsage: ['mediaUsage'] as const,
  mediaCohort: ['mediaCohort'] as const,
  // Chat (RC.11). `conversations` is the prefix of the list, one conversation and a direct lookup; `messages(id)` caches a
  // `MessagesCache` (oldest first, `hasMore` = older ones remain); `typing(id)` caches the ids of the people typing;
  // `presence` caches the ids of the friends who are online.
  conversations: ['conversations'] as const,
  conversationList: ['conversations', 'list'] as const,
  conversation: (conversationId: string) => ['conversations', 'one', conversationId] as const,
  directWith: (userId: string) => ['conversations', 'direct', userId] as const,
  messagesAll: ['messages'] as const,
  messages: (conversationId: string) => ['messages', conversationId] as const,
  chatUnread: ['chatUnread'] as const,
  presence: ['presence'] as const,
  typing: (conversationId: string) => ['typing', conversationId] as const,
  privacy: ['privacy'] as const,
  // The proxy routes (M6.5). GitHub owner and repo names are case-insensitive; refs and paths are not.
  githubRepo: (owner: string, repo: string) => ['github', 'repo', owner.toLowerCase(), repo.toLowerCase()] as const,
  githubTree: (owner: string, repo: string, ref: string, path?: string) =>
    ['github', 'tree', owner.toLowerCase(), repo.toLowerCase(), ref, path ?? ''] as const,
  githubFile: (owner: string, repo: string, ref: string, path: string) =>
    ['github', 'file', owner.toLowerCase(), repo.toLowerCase(), ref, path] as const,
  githubReadme: (owner: string, repo: string) => ['github', 'readme', owner.toLowerCase(), repo.toLowerCase()] as const,
  // The code market (MK.8). `marketLists` holds infinite queries of `MarketPageWire`; `listing(id)` caches a `ListingWire` and
  // `listingRatings(id)` the pages of reviews.
  market: ['market'] as const,
  marketLists: ['market', 'list'] as const,
  marketList: (q: Partial<MarketQuery>) => ['market', 'list', marketFilters(q)] as const,
  marketTags: (prefix: string) => ['market', 'tags', prefix] as const,
  marketPopular: ['market', 'popular'] as const,
  listings: ['listing'] as const,
  listing: (postId: string) => ['listing', postId] as const,
  listingRatingsAll: ['listingRatings'] as const,
  listingRatings: (postId: string) => ['listingRatings', postId] as const,
  embedCheck: (url: string) => ['embedCheck', url] as const,
  linkPreview: (url: string) => ['linkPreview', url] as const,
}

const postLists = [keys.feeds, keys.userPostsAll]

/** Takes one post out of the cached feeds and profile lists. */
export function dropPost(queryClient: QueryClient, postId: string): void {
  queryClient.setQueriesData<Post[]>({ queryKey: keys.userProjectsAll }, (items) => items?.filter((p) => p.id !== postId))
  for (const queryKey of postLists) {
    queryClient.setQueriesData<InfiniteData<FeedPage>>({ queryKey }, (data) =>
      data && { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.filter((p) => p.id !== postId) })) },
    )
  }
}

/** Applies `patch` to every cached copy of one post: its own query, the feeds and the profile lists. */
export function patchPost(queryClient: QueryClient, postId: string, patch: (post: Post) => Post): void {
  queryClient.setQueryData<Post>(keys.post(postId), (post) => post && patch(post))
  for (const queryKey of postLists) {
    queryClient.setQueriesData<InfiniteData<FeedPage>>({ queryKey }, (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({ ...page, items: page.items.map((p) => (p.id === postId ? patch(p) : p)) })),
      },
    )
  }
}

/** `post` with its top reactions set to `top`; none (or `[]`) leaves the key out, as the server does (UX-spec §9.1). */
export function withTopReactions(post: Post, top: Reaction[] | undefined): Post {
  const { topReactions: _old, ...rest } = post
  return top && top.length > 0 ? { ...rest, topReactions: top } : rest
}
