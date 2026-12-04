// Domain types (SPEC §8.4, verbatim) plus the derived types the server, the repositories and the UI
// share. Pure types only: no runtime code here, so importing this file never pulls in zod.
// There are no uploads (SPEC §6.4.1): no media refs, image posts, output screenshots or avatar files.

import type { Lang } from './lang.ts'

export type { Lang }

export type ID = string // ULID

export interface User {
  id: ID
  handle: string
  displayName: string
  role: 'member' | 'admin'
  bio?: string
  githubUsername?: string
  website?: string
  locale: Lang
  createdAt: string
}

export interface RepoRef {
  owner: string
  name: string
  url: string
  liveUrl?: string
  liveUrlSource?: 'pages' | 'homepage' | 'author'
  snapshot?: {
    description?: string
    language?: string
    stars: number
    pushedAt: string
    defaultBranch: string
    fetchedAt: string
  }
}

export interface LinkPreview {
  url: string
  title?: string
  description?: string
  image?: string
  siteName?: string
  favicon?: string
  fetchedAt: string
}

export type PostBody =
  | { type: 'text' }
  | { type: 'video'; video: { source: 'youtube' | 'vimeo'; id: string; url: string } }
  | { type: 'link'; url: string; preview?: LinkPreview; repo?: RepoRef }
  | {
      type: 'prompt'
      prompt: string
      model?: string
      output?: string
      repo?: RepoRef
    }

export type Post = PostBody & {
  id: ID
  authorId: ID
  caption?: string
  createdAt: string
  editedAt?: string
  likeCount: number
  commentCount: number // maintained by the server
}

export interface Comment {
  id: ID
  postId: ID
  authorId: ID
  body: string // ≤ 2,000
  createdAt: string
  editedAt?: string
}

export interface Like {
  postId: ID
  userId: ID
  createdAt: string
} // unique per (postId, userId)

export interface FriendRequest {
  id: ID
  fromId: ID
  toId: ID
  status: 'pending' | 'accepted' | 'declined' | 'cancelled'
  createdAt: string
  respondedAt?: string
}

export interface Friendship {
  userA: ID
  userB: ID
  since: string
} // userA < userB

export interface Notification {
  id: ID
  recipientId: ID
  type: 'like' | 'comment' | 'friend_request' | 'friend_accept' | 'friend_post'
  actorIds: ID[]
  postId?: ID
  requestId?: ID
  createdAt: string
  updatedAt: string
  readAt?: string
  groupKey?: string // 'like:<postId>' | 'comment:<postId>' (groupKeyFor)
}

export interface AlertPrefs {
  userId: ID
  like: boolean
  comment: boolean
  friend_request: boolean
  friend_accept: boolean
  friend_post: boolean
}

// Derived types (PLAN.md M2.1, M2.4).

export type PostType = Post['type']
export type NotificationType = Notification['type']
export type FeedTab = 'everyone' | 'friends'
export type FeedFilter = 'all' | 'prompts' | 'projects'
export interface FeedQuery {
  tab: FeedTab
  filter: FeedFilter
  limit: number
  before?: string // opaque cursor from FeedPage.nextCursor (encodeCursor)
}
export interface FeedPage {
  items: Post[]
  hasMore: boolean
  nextCursor: string | null
}
export interface FriendState {
  state: 'self' | 'none' | 'outgoing' | 'incoming' | 'friends'
  requestId?: string
}
export type NewPostInput = PostBody & { caption?: string }
export interface PostPatch {
  caption?: string
  prompt?: string
  model?: string
  output?: string
  url?: string
}
export type ProfilePatch = Partial<
  Pick<User, 'handle' | 'displayName' | 'bio' | 'githubUsername' | 'website' | 'locale'>
>
export interface Draft {
  type: PostType
  caption: string
  fields: Record<string, string>
  savedAt: string
}
