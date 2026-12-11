// Database rows <-> domain types (SPEC §8.4). Pure: no queries. Server-only.
import { newId } from '../../shared/domain/ids.ts'
import type {
  Comment,
  FriendRequest,
  NewPostInput,
  Notification,
  Post,
  User,
} from '../../shared/domain/types.ts'
import type { CommentRow, FriendRequestRow, NotificationRow, PostBodyJson, PostInsert, PostRow, ProfileRow, UserRow } from './schema.ts'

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
    locale: p.locale === 'he' ? 'he' : 'en',
    createdAt: iso(u.createdAt),
  }
}

/** A post row: the type-specific `body` is spread next to the common fields. */
export function toPost(r: PostRow): Post {
  return {
    ...r.body,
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
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    ...(r.readAt ? { readAt: iso(r.readAt) } : {}),
    ...(r.groupKey ? { groupKey: r.groupKey } : {}),
  }
}

/**
 * The insert for a new post. `body` holds the type-specific fields (everything except `type` and `caption`), `has_repo`
 * says whether a repo is attached, the counters start at 0 and the row is not seed content. `input` is expected to have
 * passed `newPostInputSchema` (which canonicalizes the repo url); nothing is validated here.
 */
export function postRow(authorId: string, input: NewPostInput, now: Date, id: string = newId()): PostInsert {
  const { type, caption, ...body } = input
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
