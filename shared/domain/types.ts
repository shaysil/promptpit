// Domain types (SPEC §8.4, verbatim) plus the derived types the server, the repositories and the UI
// share. Pure types only: no runtime code here, so importing this file never pulls in zod.
// Images (IM-spec "Data model"): the files live in the blob store, the rows in `media`; a post refers to its images by id.

import type { ChatSystem } from '../rules/chat.ts'
import type { MediaKind, MediaMime } from '../rules/media.ts'
import type { ListingCategory } from '../rules/market.ts'
import type { Reaction } from '../rules/reactions.ts'
import type { Lang } from './lang.ts'

export type { Lang, ListingCategory, MediaKind, MediaMime, Reaction }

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
  /** Set (true) only when an admin has blocked the account (SPEC §6.12). Such an account is not offered for new interactions. */
  blocked?: true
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

/**
 * What a reader gets for a post image: the reference plus what the grid needs to reserve its space. `thumbReady` says the
 * still thumbnail exists: without it `?v=thumb` redirects to the original, which for a GIF is the animation.
 */
export type PostImageView = PostImage & { width: number; height: number; mime: MediaMime; thumbReady: boolean }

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
  | {
      type: 'code'
      /** At most 20,000 code points, kept byte for byte (MK-spec §1). */
      code: string
      language?: string // at most 30
      /** `https://github.com/...` or `https://gist.github.com/...`. */
      sourceUrl?: string
      images?: PostImage[] // 0 to 4
    }

export type Post = PostBody & {
  id: ID
  authorId: ID
  caption?: string
  createdAt: string
  editedAt?: string
  likeCount: number
  commentCount: number // maintained by the server
  /** Present on a post that is, or was, a market listing (MK-spec §2); `listed` is false while it is unlisted. */
  listing?: ListingSummary
  /** The (at most 3) most used reactions, most people first (UX-spec §9.1). Absent when the post has only `like` reactions or none. */
  topReactions?: Reaction[]
}

// The code market (MK-spec "Data model"). The wire shapes are in shared/market-api.ts.

/** What a post card needs to show of its listing. */
export interface ListingSummary {
  title: string
  category: ListingCategory
  tags: string[]
  listed: boolean
}

/** The listing fields a person fills in (the form, and `listing` of a new post). */
export interface ListingInput {
  title: string // 1 to 80
  category: ListingCategory
  tags: string[] // 0 to 5, normalised
  notes?: string // sanitized Markdown, at most 2,000, no mentions
}

/** 1:1 with a post; the post's author owns it. The counters are maintained by the server. */
export interface Listing {
  postId: ID
  title: string
  category: ListingCategory
  tags: string[]
  notes?: string
  /** Project listings: the repo's `is_template`, from the GitHub API, refreshed on edit. */
  isTemplate?: boolean
  listedAt: string // the first listing time, kept when the post is listed again
  unlistedAt?: string
  updatedAt: string
  saveCount: number
  usedCount: number
  ratingCount: number
  ratingSum: number
}

export interface ListingSave {
  postId: ID
  userId: ID
  createdAt: string
} // unique per (postId, userId)

export type ListingUseVia = 'copy' | 'github' | 'template'

export interface ListingUse {
  postId: ID
  userId: ID
  firstAt: string
  via: ListingUseVia
} // unique per (postId, userId)

export type Stars = 1 | 2 | 3 | 4 | 5

export interface ListingRating {
  postId: ID
  userId: ID
  stars: Stars
  review?: string // plain text, at most 1,000, no mentions
  createdAt: string
  editedAt?: string
} // unique per (postId, userId)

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
  reaction: Reaction // a row from before reactions reads `like`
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
  type:
    | 'like'
    | 'comment'
    | 'friend_request'
    | 'friend_accept'
    | 'friend_post'
    | 'mention'
    | 'listing_saved'
    | 'listing_reviewed'
  actorIds: ID[]
  postId?: ID
  commentId?: ID // a `mention` in a comment
  conversationId?: ID // a `mention` in a chat message (RC-spec §6)
  messageId?: ID // the message of that mention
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
  listing_saved: boolean
  listing_reviewed: boolean
}

// Chat (RC-spec "Data model"). The wire shapes are in shared/chat-api.ts.

/** A direct chat between two friends, or a group of up to 20 (CHAT_LIMITS). */
export interface Conversation {
  id: ID
  kind: 'direct' | 'group'
  name?: string // groups only, at most 60
  directKey?: string // `${minId}:${maxId}`, unique, direct only (directKey in shared/rules/chat.ts)
  createdBy?: ID // missing once the creator's account is deleted
  createdAt: string
  lastMessageAt?: string
}

/** One membership period of a person in a conversation: leaving ends it, coming back starts a new one. */
export interface ConversationMember {
  id: ID
  conversationId: ID
  userId: ID
  role: 'owner' | 'member'
  joinedAt: string
  leftAt?: string
  lastReadMessageId?: ID
  muted: boolean
}

export interface Message {
  id: ID // ULID: time-ordered, the paging cursor
  conversationId: ID
  authorId?: ID // missing for a system line, and after the author's account is deleted
  clientId: string // unique per author: a retry is idempotent
  body?: string // at most 4,000 displayed characters, mention tokens as in posts
  code?: { text: string; label?: string } // at most 20,000 and 30 characters
  images?: MessageImageView[] // 1 to 4, media of kind 'message' (no description)
  sharedPostId?: ID
  system?: ChatSystem
  createdAt: string
  editedAt?: string
  deletedAt?: string
}

/** What a reader gets for a message image: the media id and what the grid needs to reserve its space. */
export type MessageImageView = Pick<PostImageView, 'mediaId' | 'width' | 'height' | 'mime'>

/** "Show when I'm online" (RC-spec §4 Presence), stored on the profile. */
export interface PresencePrefs {
  userId: ID
  showOnline: boolean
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
export type NewPostInput = PostBody & {
  caption?: string
  /** Lists the post in the market in the same transaction; only for a prompt, code or link post (MK-spec §2). */
  listing?: ListingInput
}
export interface PostPatch {
  caption?: string
  prompt?: string
  model?: string
  output?: string
  url?: string
  /** Code posts: the whole code (kept byte for byte), the language ('' removes it) and the source address ('' removes it). */
  code?: string
  language?: string
  sourceUrl?: string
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
  /** The uploaded images (media ids and descriptions), in order; the bytes are never kept on the device (IM-spec §1 Drafts). */
  images?: PostImage[]
  /** The listing fields of the composer (MK-spec §2); part of the device draft. */
  listing?: ListingDraft
  savedAt: string
}

/** The composer's listing fields as typed: the category may be unchosen, the tags are not yet normalised. */
export interface ListingDraft {
  on: boolean
  title: string
  category: ListingCategory | ''
  tags: string[]
  notes: string
}
