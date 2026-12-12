// Database schema (SPEC §8.4, PLAN M2.5). Edit this file, then `npm run db:generate -- --name <snake_name>`, review
// the SQL and `npm run db:migrate`. Loaded by drizzle-kit and, through Node's type stripping, by the db:* scripts, so
// only erasable TypeScript syntax and relative imports with extensions.
//
// Ids are text: ULIDs for real rows, fixed strings (`u-maya`, `p-01`, ...) for seed rows. Timestamps are timestamptz.
// Every content table has `is_seed`. `user` (Better Auth's table) has none, so a seed person is a `profiles` row with
// `is_seed = true`; unseed deletes those users, and the rest cascades.
//
// Better Auth part (user, session, account, verification, rate_limit): researched 2026-12-07 against Better Auth
// 1.7.30 (packages/core/src/db/get-tables.ts and plugins/admin/schema.ts at tag v1.7.30). TypeScript keys are Better
// Auth's field names; M2.7 installs it and re-checks the tables with its CLI.
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { PostBody } from '../../shared/domain/types.ts'
import { MEDIA_LIMITS } from '../../shared/rules/media.ts'

const ts = (name: string) => timestamp(name, { withTimezone: true })
const createdAt = () => ts('created_at').notNull().defaultNow()
// Better Auth tables only: Better Auth expects `updated_at` to move on every update. App tables set theirs explicitly.
const updatedAt = () =>
  ts('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())
const isSeed = () => boolean('is_seed').notNull().default(false)

// --- Better Auth -----------------------------------------------------------------------------------------------

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  // admin() plugin
  role: text('role'),
  banned: boolean('banned').default(false),
  banReason: text('ban_reason'),
  banExpires: ts('ban_expires'),
})

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: ts('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    impersonatedBy: text('impersonated_by'), // admin() plugin
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
)

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: ts('access_token_expires_at'),
    refreshTokenExpiresAt: ts('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
)

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: ts('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
)

export const rateLimit = pgTable('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
})

// --- PromptPit -------------------------------------------------------------------------------------------------

/**
 * The type-specific part of a post, stored in `posts.body` (everything of PostBody except `type`). The images of a post
 * live in `post_images`, never in this JSON.
 */
export type PostBodyJson = PostBody extends infer B ? (B extends unknown ? Omit<B, 'type' | 'images'> : never) : never

// Stored images (IM-spec "Data model"). No bytes in Postgres: the object lives in the blob store under `media/<id>`.
export const media = pgTable(
  'media',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // 'post' | 'avatar'
    mime: text('mime').notNull(), // 'image/webp' | 'image/gif'
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    bytes: integer('bytes').notNull(), // the declared size until `complete` stores the real one
    sha256: text('sha256'),
    status: text('status').notNull().default('pending'), // 'pending' until the object is checked, then 'ready'
    thumb: text('thumb').notNull().default('unknown'), // 'unknown' | 'ready' | 'none'
    // While `thumb` is 'unknown': when `complete` confirmed the object (the thumbnail clock starts there, not at the ticket).
    // Once it is 'ready' or 'none': when that was decided. A look that finds nothing new leaves it alone.
    thumbCheckedAt: ts('thumb_checked_at'),
    createdAt: createdAt(),
    attachedAt: ts('attached_at'), // null = unattached (swept after 24 h)
    isSeed: isSeed(),
  },
  (t) => [
    // The quota (sum of bytes per person) and the cleanup of unattached rows.
    index('media_owner_attached_idx').on(t.ownerId, t.attachedAt),
    check('media_kind_valid', sql`${t.kind} in ('post', 'avatar')`),
    check('media_mime_valid', sql`${t.mime} in ('image/webp', 'image/gif')`),
    check('media_status_valid', sql`${t.status} in ('pending', 'ready')`),
    check('media_thumb_valid', sql`${t.thumb} in ('unknown', 'ready', 'none')`),
    check('media_size_positive', sql`${t.width} >= 1 and ${t.height} >= 1 and ${t.bytes} >= 1`),
  ],
)

/**
 * One row per accepted upload ticket, never updated and not deleted with the media row or the person, so the cohort's
 * monthly cap (400) survives discarded uploads. Rows older than 40 days are pruned when a new one is inserted
 * (IM.9). `id` is the media id the ticket was for; it has no foreign key on purpose.
 */
export const mediaUploads = pgTable(
  'media_uploads',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('media_uploads_created_at_idx').on(t.createdAt), index('media_uploads_user_created_at_idx').on(t.userId, t.createdAt)],
)

export const profiles = pgTable(
  'profiles',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    handle: text('handle').notNull().unique(), // stored lowercase (handleSchema lowercases first)
    bio: text('bio'),
    githubUsername: text('github_username'),
    website: text('website'),
    locale: text('locale').notNull().default('en'),
    onboardedAt: ts('onboarded_at'),
    avatarMediaId: text('avatar_media_id').references(() => media.id, { onDelete: 'set null' }),
    isSeed: isSeed(),
  },
  (t) => [
    check('profiles_handle_lowercase', sql`${t.handle} = lower(${t.handle})`),
    check('profiles_locale_valid', sql`${t.locale} in ('en', 'he')`),
  ],
)

export const posts = pgTable(
  'posts',
  {
    id: text('id').primaryKey(),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    caption: text('caption'),
    body: jsonb('body').$type<PostBodyJson>().notNull(),
    hasRepo: boolean('has_repo').notNull().default(false),
    likeCount: integer('like_count').notNull().default(0),
    commentCount: integer('comment_count').notNull().default(0),
    createdAt: createdAt(),
    editedAt: ts('edited_at'),
    isSeed: isSeed(),
  },
  (t) => [
    index('posts_created_at_id_idx').on(t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
    index('posts_author_created_at_idx').on(t.authorId, t.createdAt.desc().nullsFirst()),
    index('posts_type_idx').on(t.type),
    check('posts_type_valid', sql`${t.type} in ('text', 'video', 'link', 'prompt', 'image')`),
    check('posts_like_count_nonneg', sql`${t.likeCount} >= 0`),
    check('posts_comment_count_nonneg', sql`${t.commentCount} >= 0`),
  ],
)

export const comments = pgTable(
  'comments',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: createdAt(),
    editedAt: ts('edited_at'),
    isSeed: isSeed(),
  },
  (t) => [
    index('comments_post_created_at_idx').on(t.postId, t.createdAt),
    index('comments_author_created_at_idx').on(t.authorId, t.createdAt),
  ],
)

export const postImages = pgTable(
  'post_images',
  {
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    // Cascades from the media row too: deleting a person removes their posts and their media in one statement, and
    // Postgres fires those two cascades in no fixed order, so a NO ACTION check here could fail.
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    alt: text('alt'),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.position] }),
    uniqueIndex('post_images_media_id_idx').on(t.mediaId), // one image on one post only
    check('post_images_position_valid', sql`${t.position} between 0 and ${sql.raw(String(MEDIA_LIMITS.maxImages - 1))}`),
    check('post_images_alt_length', sql`char_length(${t.alt}) <= ${sql.raw(String(MEDIA_LIMITS.altMax))}`),
  ],
)

export const likes = pgTable(
  'likes',
  {
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    isSeed: isSeed(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] }), index('likes_user_id_idx').on(t.userId)],
)

export const friendRequests = pgTable(
  'friend_requests',
  {
    id: text('id').primaryKey(),
    fromId: text('from_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    toId: text('to_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    createdAt: createdAt(),
    respondedAt: ts('responded_at'),
    isSeed: isSeed(),
  },
  (t) => [
    uniqueIndex('friend_requests_pending_pair_idx')
      .on(t.fromId, t.toId)
      .where(sql`${t.status} = 'pending'`),
    index('friend_requests_to_status_idx').on(t.toId, t.status),
    check('friend_requests_status_valid', sql`${t.status} in ('pending', 'accepted', 'declined', 'cancelled')`),
  ],
)

export const friendships = pgTable(
  'friendships',
  {
    userA: text('user_a')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userB: text('user_b')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    since: ts('since').notNull().defaultNow(),
    isSeed: isSeed(),
  },
  (t) => [
    primaryKey({ columns: [t.userA, t.userB] }),
    // COLLATE "C": byte order, the same order pairOf (shared/rules/friends.ts) uses, whatever the database's locale.
    check('friendships_ordered', sql`${t.userA} collate "C" < ${t.userB} collate "C"`),
    index('friendships_user_b_idx').on(t.userB),
  ],
)

export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    recipientId: text('recipient_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    actorIds: text('actor_ids').array().notNull().default(sql`'{}'::text[]`),
    postId: text('post_id').references(() => posts.id, { onDelete: 'cascade' }),
    requestId: text('request_id').references(() => friendRequests.id, { onDelete: 'cascade' }),
    commentId: text('comment_id').references(() => comments.id, { onDelete: 'cascade' }),
    groupKey: text('group_key'),
    createdAt: createdAt(),
    // Latest-activity time (addActor moves it): not auto-updated, so marking an alert read keeps its place in the list.
    updatedAt: ts('updated_at').notNull().defaultNow(),
    readAt: ts('read_at'),
    isSeed: isSeed(),
  },
  (t) => [
    index('notifications_recipient_updated_at_idx').on(t.recipientId, t.updatedAt.desc().nullsFirst()),
    uniqueIndex('notifications_unread_group_idx')
      .on(t.recipientId, t.groupKey)
      .where(sql`${t.readAt} is null and ${t.groupKey} is not null`),
    check(
      'notifications_type_valid',
      sql`${t.type} in ('like', 'comment', 'friend_request', 'friend_accept', 'friend_post', 'mention')`,
    ),
  ],
)

export const alertPrefs = pgTable('alert_prefs', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  like: boolean('like').notNull().default(true),
  comment: boolean('comment').notNull().default(true),
  friendRequest: boolean('friend_request').notNull().default(true),
  friendAccept: boolean('friend_accept').notNull().default(true),
  friendPost: boolean('friend_post').notNull().default(true),
  mention: boolean('mention').notNull().default(true),
})

/** Who a post or comment mentions (`<@USER_ID>` tokens in its text): edits diff against it, deletes find the alerts. */
export const mentions = pgTable(
  'mentions',
  {
    sourceType: text('source_type').notNull(), // 'post' | 'comment'
    sourceId: text('source_id').notNull(), // no foreign key: it points at posts or comments
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.sourceType, t.sourceId, t.userId] }),
    index('mentions_user_id_idx').on(t.userId),
    check('mentions_source_type_valid', sql`${t.sourceType} in ('post', 'comment')`),
  ],
)

export const appMeta = pgTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
})

export type UserRow = typeof user.$inferSelect
export type ProfileRow = typeof profiles.$inferSelect
export type PostRow = typeof posts.$inferSelect
export type PostInsert = typeof posts.$inferInsert
export type CommentRow = typeof comments.$inferSelect
export type LikeRow = typeof likes.$inferSelect
export type FriendRequestRow = typeof friendRequests.$inferSelect
export type FriendshipRow = typeof friendships.$inferSelect
export type NotificationRow = typeof notifications.$inferSelect
export type AlertPrefsRow = typeof alertPrefs.$inferSelect
export type MediaRow = typeof media.$inferSelect
export type MediaInsert = typeof media.$inferInsert
export type MediaUploadRow = typeof mediaUploads.$inferSelect
export type PostImageRow = typeof postImages.$inferSelect
export type MentionRow = typeof mentions.$inferSelect
