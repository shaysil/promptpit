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

/** The type-specific part of a post, stored in `posts.body` (everything of PostBody except `type`). */
export type PostBodyJson = PostBody extends infer B ? (B extends unknown ? Omit<B, 'type'> : never) : never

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
    check('posts_type_valid', sql`${t.type} in ('text', 'video', 'link', 'prompt')`),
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
      sql`${t.type} in ('like', 'comment', 'friend_request', 'friend_accept', 'friend_post')`,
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
})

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
