// Domain types (SPEC §8.4, verbatim) plus the derived types the server, the repositories and the UI
// share. Pure types only: no runtime code here, so importing this file never pulls in zod.
// Images (IM-spec "Data model"): the files live in the blob store, the rows in `media`; a post refers to its images by id.

import type { MediaKind, MediaMime } from '../rules/media.ts'
import type { Lang } from './lang.ts'

export type { Lang, MediaKind, MediaMime }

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
  avatarMediaId?: ID
  createdAt: string
}

/** One stored image (a `media` row without the server-only bookkeeping). */
export interface Media {
  id: ID
  ownerId: ID
  kind: MediaKind
  mime: MediaMime
  width: number
  height: number
  bytes: number
  status: 'pending' | 'ready'
  thumb: 'unknown' | 'ready' | 'none'
  createdAt: string
  attachedAt?: string // missing = unattached (swept after 24 h)
}

/** An image of a post, in display order. `alt` is the author's description. */
export interface PostImage {
  mediaId: ID
  alt?: string
}

/** What a reader gets for a post image: the reference plus what the grid needs to reserve its space. */
export type PostImageView = PostImage & { width: number; height: number; mime: MediaMime }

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
  | { type: 'image'; images: PostImage[] } // 1 to 4 (MEDIA_LIMITS.maxImages)
  | { type: 'video'; video: { source: 'youtube' | 'vimeo'; id: string; url: string } }
  | { type: 'link'; url: string; preview?: LinkPreview; repo?: RepoRef; images?: PostImage[] }
  | {
      type: 'prompt'
      prompt: string
      model?: string
      output?: string
      repo?: RepoRef
      images?: PostImage[]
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
  type: 'like' | 'comment' | 'friend_request' | 'friend_accept' | 'friend_post' | 'mention'
  actorIds: ID[]
  postId?: ID
  commentId?: ID // a `mention` in a comment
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
  mention: boolean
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
  /** The post's whole image list, in order (IM-spec §1 Editing): 1 to 4 for an Image post, 0 to 4 for a prompt or link post. */
  images?: PostImage[]
}
export type ProfilePatch = Partial<
  Pick<User, 'handle' | 'displayName' | 'bio' | 'githubUsername' | 'website' | 'locale'>
> & {
  /** The id of a ready avatar upload of the person, or `null` to remove the photo (IM-spec §2). */
  avatarMediaId?: ID | null
}
export interface Draft {
  type: PostType
  caption: string
  fields: Record<string, string>
  savedAt: string
}
