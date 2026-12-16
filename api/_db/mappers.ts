// Database rows <-> domain types (SPEC §8.4). Pure: no queries. Server-only.
import { newId } from '../../shared/domain/ids.ts'
import type {
  Comment,
  Conversation,
  ConversationMember,
  FriendRequest,
  Listing,
  ListingRating,
  ListingSave,
  ListingSummary,
  ListingUse,
  Media,
  Message,
  MessageImageView,
  NewPostInput,
  Notification,
  Post,
  PostImageView,
  User,
} from '../../shared/domain/types.ts'
import type {
  CommentRow,
  ConversationMemberRow,
  ConversationRow,
  FriendRequestRow,
  ListingRatingRow,
  ListingRow,
  ListingSaveRow,
  ListingUseRow,
  MediaRow,
  MessageRow,
  NotificationRow,
  PostBodyJson,
  PostImageRow,
  PostInsert,
  PostRow,
  ProfileRow,
  UserRow,
} from './schema.ts'

const iso = (d: Date) => d.toISOString()

/**
 * The public profile of a person: `profiles` plus the Better Auth `user` row. Never includes the email. Only the
 * role 'admin' makes an admin, alone or in Better Auth's comma-separated role list ('user,admin'), and only with a
 * verified email (SEC.1, as in session.ts); null (no role set) or anything else is a member.
 */
export function toUser(u: UserRow, p: ProfileRow): User {
  return {
    id: u.id,
    handle: p.handle,
    displayName: u.name,
    role: u.emailVerified && u.role?.split(',').some((r) => r.trim() === 'admin') ? 'admin' : 'member',
    ...(p.bio ? { bio: p.bio } : {}),
    ...(p.githubUsername ? { githubUsername: p.githubUsername } : {}),
    ...(p.website ? { website: p.website } : {}),
    ...(p.avatarMediaId ? { avatarMediaId: p.avatarMediaId } : {}),
    locale: p.locale === 'he' ? 'he' : 'en',
    ...(u.banned === true ? { blocked: true as const } : {}),
    createdAt: iso(u.createdAt),
  }
}

/**
 * A post row: the type-specific `body` is spread next to the common fields. The images come from `post_images`
 * (`images`, in position order, from `toPostImageView`); an image post always has the list, other posts only when they
 * have images.
 */
export function toPost(r: PostRow, images: PostImageView[] = []): Post {
  return {
    ...r.body,
    ...(r.type === 'image' || images.length > 0 ? { images } : {}),
    type: r.type,
    id: r.id,
    authorId: r.authorId,
    ...(r.caption ? { caption: r.caption } : {}),
    createdAt: iso(r.createdAt),
    ...(r.editedAt ? { editedAt: iso(r.editedAt) } : {}),
    likeCount: r.likeCount,
    commentCount: r.commentCount,
  } as Post
}

export function toComment(r: CommentRow): Comment {
  return {
    id: r.id,
    postId: r.postId,
    authorId: r.authorId,
    body: r.body,
    createdAt: iso(r.createdAt),
    ...(r.editedAt ? { editedAt: iso(r.editedAt) } : {}),
  }
}

export function toFriendRequest(r: FriendRequestRow): FriendRequest {
  return {
    id: r.id,
    fromId: r.fromId,
    toId: r.toId,
    status: r.status as FriendRequest['status'],
    createdAt: iso(r.createdAt),
    ...(r.respondedAt ? { respondedAt: iso(r.respondedAt) } : {}),
  }
}

export function toNotification(r: NotificationRow): Notification {
  return {
    id: r.id,
    recipientId: r.recipientId,
    type: r.type as Notification['type'],
    actorIds: r.actorIds,
    ...(r.postId ? { postId: r.postId } : {}),
    ...(r.requestId ? { requestId: r.requestId } : {}),
    ...(r.commentId ? { commentId: r.commentId } : {}),
    ...(r.conversationId ? { conversationId: r.conversationId } : {}),
    ...(r.messageId ? { messageId: r.messageId } : {}),
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    ...(r.readAt ? { readAt: iso(r.readAt) } : {}),
    ...(r.groupKey ? { groupKey: r.groupKey } : {}),
  }
}

/** A `media` row without the server-only fields (`sha256`, `thumb_checked_at`, `is_seed`). */
export function toMedia(r: MediaRow): Media {
  return {
    id: r.id,
    ownerId: r.ownerId,
    kind: r.kind as Media['kind'],
    mime: r.mime as Media['mime'],
    width: r.width,
    height: r.height,
    bytes: r.bytes,
    status: r.status as Media['status'],
    thumb: r.thumb as Media['thumb'],
    createdAt: iso(r.createdAt),
    ...(r.attachedAt ? { attachedAt: iso(r.attachedAt) } : {}),
  }
}

/** One image of a post as a reader gets it: the `post_images` row plus the size and type of its media. */
export function toPostImageView(r: PostImageRow, m: Pick<MediaRow, 'width' | 'height' | 'mime' | 'thumb'>): PostImageView {
  return {
    mediaId: r.mediaId,
    ...(r.alt ? { alt: r.alt } : {}),
    width: m.width,
    height: m.height,
    mime: m.mime as PostImageView['mime'],
    thumbReady: m.thumb === 'ready',
  }
}

export function toConversation(r: ConversationRow): Conversation {
  return {
    id: r.id,
    kind: r.kind as Conversation['kind'],
    ...(r.name ? { name: r.name } : {}),
    ...(r.directKey ? { directKey: r.directKey } : {}),
    ...(r.createdBy ? { createdBy: r.createdBy } : {}),
    createdAt: iso(r.createdAt),
    ...(r.lastMessageAt ? { lastMessageAt: iso(r.lastMessageAt) } : {}),
  }
}

/** One membership period (a `conversation_members` row). */
export function toMember(r: ConversationMemberRow): ConversationMember {
  return {
    id: r.id,
    conversationId: r.conversationId,
    userId: r.userId,
    role: r.role as ConversationMember['role'],
    joinedAt: iso(r.joinedAt),
    ...(r.leftAt ? { leftAt: iso(r.leftAt) } : {}),
    ...(r.lastReadMessageId ? { lastReadMessageId: r.lastReadMessageId } : {}),
    muted: r.muted,
  }
}

/**
 * A message row. The code block is nested from its two columns. `images` (the `message_images` rows joined with their
 * media, in position order) are passed in; a message without any has no `images` key. Whether a deleted message's
 * content is hidden is the repo's job (RC.6), not done here.
 */
export function toMessage(r: MessageRow, images: MessageImageView[] = []): Message {
  return {
    id: r.id,
    conversationId: r.conversationId,
    ...(r.authorId ? { authorId: r.authorId } : {}),
    clientId: r.clientId,
    ...(r.body != null ? { body: r.body } : {}),
    ...(r.codeText != null ? { code: { text: r.codeText, ...(r.codeLabel ? { label: r.codeLabel } : {}) } } : {}),
    ...(images.length > 0 ? { images } : {}),
    ...(r.sharedPostId ? { sharedPostId: r.sharedPostId } : {}),
    ...(r.system ? { system: r.system } : {}),
    createdAt: iso(r.createdAt),
    ...(r.editedAt ? { editedAt: iso(r.editedAt) } : {}),
    ...(r.deletedAt ? { deletedAt: iso(r.deletedAt) } : {}),
  }
}

/**
 * The insert for a new post. `body` holds the type-specific fields (everything except `type` and `caption`), `has_repo`
 * says whether a repo is attached, the counters start at 0 and the row is not seed content. `input` is expected to have
 * passed `newPostInputSchema` (which canonicalizes the repo url); nothing is validated here.
 */
export function postRow(authorId: string, input: NewPostInput, now: Date, id: string = newId()): PostInsert {
  // `images` are rows of `post_images`, written by the repo in the same transaction, never part of the JSON body.
  const { type, caption, ...rest } = input
  // `listing` is the listing of the post, written to its own table by the market route (MK.5), never kept in the body.
  const { images: _images, listing: _listing, ...body } = rest as typeof rest & { images?: unknown; listing?: unknown }
  return {
    id,
    authorId,
    type,
    caption: caption ? caption : null,
    body: body as PostBodyJson,
    hasRepo: 'repo' in input && input.repo !== undefined,
    likeCount: 0,
    commentCount: 0,
    createdAt: now,
    isSeed: false,
  }
}

// --- Code market ---------------------------------------------------------------------------------------------------

/** A `listings` row without the server-only columns (`title_key`, `search_text`, `bayes_score`, `is_seed`). */
export function toListing(r: ListingRow): Listing {
  return {
    postId: r.postId,
    title: r.title,
    category: r.category as Listing['category'],
    tags: r.tags,
    ...(r.notes ? { notes: r.notes } : {}),
    ...(r.isTemplate ? { isTemplate: true } : {}),
    listedAt: iso(r.listedAt),
    ...(r.unlistedAt ? { unlistedAt: iso(r.unlistedAt) } : {}),
    updatedAt: iso(r.updatedAt),
    saveCount: r.saveCount,
    usedCount: r.usedCount,
    ratingCount: r.ratingCount,
    ratingSum: r.ratingSum,
  }
}

/** What a post card shows of its listing; `listed` is false while the listing is unlisted. */
export function toListingSummary(r: Pick<ListingRow, 'title' | 'category' | 'tags' | 'unlistedAt'>): ListingSummary {
  return { title: r.title, category: r.category as ListingSummary['category'], tags: r.tags, listed: r.unlistedAt === null }
}

export function toListingSave(r: ListingSaveRow): ListingSave {
  return { postId: r.postId, userId: r.userId, createdAt: iso(r.createdAt) }
}

export function toListingUse(r: ListingUseRow): ListingUse {
  return { postId: r.postId, userId: r.userId, firstAt: iso(r.firstAt), via: r.via as ListingUse['via'] }
}

export function toListingRating(r: ListingRatingRow): ListingRating {
  return {
    postId: r.postId,
    userId: r.userId,
    stars: r.stars as ListingRating['stars'],
    ...(r.review ? { review: r.review } : {}),
    createdAt: iso(r.createdAt),
    ...(r.editedAt ? { editedAt: iso(r.editedAt) } : {}),
  }
}
