// Database schema (SPEC §8.4, PLAN M2.5). Edit this file, then `npm run db:generate -- --name <snake_name>`, review
// the SQL and `npm run db:migrate`. Loaded by drizzle-kit and, through Node's type stripping, by the db:* scripts, so
// only erasable TypeScript syntax and relative imports with extensions.
//
// Ids are text: ULIDs for real rows, fixed strings (ULID-shaped `01SEED...` for seed people, `p-01`, ...) for seed rows. Timestamps are timestamptz.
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
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { PostBody } from '../../shared/domain/types.ts'
import { CHAT_LIMITS, type ChatSystem } from '../../shared/rules/chat.ts'
import { LISTING_CATEGORIES } from '../../shared/rules/market.ts'
import { MEDIA_LIMITS } from '../../shared/rules/media.ts'
import { REACTIONS } from '../../shared/rules/reactions.ts'

const ts = (name: string) => timestamp(name, { withTimezone: true })
const createdAt = () => ts('created_at').notNull().defaultNow()
// Better Auth tables only: Better Auth expects `updated_at` to move on every update. App tables set theirs explicitly.
// Insert and update both take the server's clock: with the database clock on insert (`defaultNow`) and the server's on
// update, a database clock a few ms ahead (Docker on Windows) made `updated_at` move backwards. `defaultNow` stays in
// the DDL for rows written outside the app.
const updatedAt = () =>
  ts('updated_at')
    .notNull()
    .defaultNow()
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date())
/** Raw bytes (node-postgres gives and takes a `Buffer`). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })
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
    kind: text('kind').notNull(), // 'post' | 'avatar' | 'message'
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
    check('media_kind_valid', sql`${t.kind} in ('post', 'avatar', 'message')`),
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

/**
 * The bytes of every image when `BLOB_STORE=db` (IM.24, the free-for-good second store): one row per object key
 * (`uploads/<id>`, `media/<id>`, `thumbs/<id>.webp`). `state` is S3's `state` tag as a column. Nothing reads `body` except the
 * store (`api/_lib/db-blob-store.ts`). No foreign keys: like S3, the store knows keys, not media rows (`npm run media:orphans`).
 * Empty under `BLOB_STORE=s3`.
 */
export const mediaBlobs = pgTable(
  'media_blobs',
  {
    key: text('key').primaryKey(),
    body: bytea('body').notNull(),
    contentType: text('content_type').notNull(),
    state: text('state').$type<'attached' | 'unattached'>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check('media_blobs_state_valid', sql`${t.state} in ('attached', 'unattached')`),
    // The 24 h sweep of unattached objects.
    index('media_blobs_state_created_at_idx').on(t.state, t.createdAt),
  ],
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
    // "Show when I'm online" (RC-spec §4 Presence): off hides my status from others and theirs from me.
    showOnline: boolean('show_online').notNull().default(true),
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
    check('posts_type_valid', sql`${t.type} in ('text', 'video', 'link', 'prompt', 'image', 'code')`),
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
    /** One reaction per person per post (UX-spec §9.2); a row from before reactions reads `like`. */
    reaction: text('reaction').notNull().default('like'),
    createdAt: createdAt(),
    isSeed: isSeed(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.userId] }),
    index('likes_user_id_idx').on(t.userId),
    check('likes_reaction_valid', sql`${t.reaction} in (${sql.raw(REACTIONS.map((r) => `'${r}'`).join(', '))})`),
  ],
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

// --- Chat (RC-spec "Data model") ---------------------------------------------------------------------------------
// Timestamps of a membership period and of the messages are stamped from one JS `Date` (never `now()` in SQL): Postgres keeps
// microseconds and `visibleIn` (shared/rules/chat.ts) compares milliseconds.

export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(), // 'direct' | 'group'
    name: text('name'), // groups only
    directKey: text('direct_key').unique(), // `${minId}:${maxId}` (directKey in shared/rules/chat.ts), direct only
    // Null once the creator's account is gone: the conversation lives on for its other members.
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    lastMessageAt: ts('last_message_at'),
    isSeed: isSeed(),
  },
  (t) => [
    check('conversations_kind_valid', sql`${t.kind} in ('direct', 'group')`),
    check(
      'conversations_shape',
      sql`(${t.kind} = 'direct' and ${t.directKey} is not null and ${t.name} is null) or (${t.kind} = 'group' and ${t.directKey} is null and ${t.name} is not null and char_length(${t.name}) between 1 and ${sql.raw(String(CHAT_LIMITS.nameMax))})`,
    ),
  ],
)

/** One row per membership period: leaving sets `left_at`, coming back adds a new row. */
export const conversationMembers = pgTable(
  'conversation_members',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'owner' | 'member'
    joinedAt: ts('joined_at').notNull(), // no default: the server stamps it from one JS `now`
    leftAt: ts('left_at'),
    // A message id (ULID) used as a cursor, so no foreign key: messages are never hard-deleted except with their conversation.
    lastReadMessageId: text('last_read_message_id'),
    muted: boolean('muted').notNull().default(false),
    isSeed: isSeed(),
  },
  (t) => [
    index('conversation_members_user_left_idx').on(t.userId, t.leftAt),
    index('conversation_members_conversation_user_idx').on(t.conversationId, t.userId),
    uniqueIndex('conversation_members_active_idx')
      .on(t.conversationId, t.userId)
      .where(sql`${t.leftAt} is null`),
    check('conversation_members_role_valid', sql`${t.role} in ('owner', 'member')`),
    check('conversation_members_period_valid', sql`${t.leftAt} is null or ${t.leftAt} >= ${t.joinedAt}`),
  ],
)

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(), // ULID: time-ordered, the paging cursor
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    // Null for a system line, and after the author's account is deleted.
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    clientId: text('client_id').notNull(), // made by the sender (a ULID): a retry is idempotent. A system line uses its own id.
    body: text('body'), // mention tokens as in posts, so the stored text can be longer than the displayed 4,000
    codeText: text('code_text'),
    codeLabel: text('code_label'),
    sharedPostId: text('shared_post_id'), // no foreign key: a deleted post shows "no longer available"
    system: jsonb('system').$type<ChatSystem>(),
    createdAt: ts('created_at').notNull(), // no default: the server stamps it from the same JS `now` as the period rows
    editedAt: ts('edited_at'),
    deletedAt: ts('deleted_at'),
    isSeed: isSeed(),
  },
  (t) => [
    index('messages_conversation_id_idx').on(t.conversationId, t.id.desc().nullsFirst()),
    uniqueIndex('messages_author_client_idx').on(t.authorId, t.clientId),
    check('messages_code_length', sql`char_length(${t.codeText}) <= ${sql.raw(String(CHAT_LIMITS.codeMax))}`),
    check('messages_code_label_length', sql`char_length(${t.codeLabel}) <= ${sql.raw(String(CHAT_LIMITS.codeLabelMax))}`),
    check('messages_code_label_needs_code', sql`${t.codeLabel} is null or ${t.codeText} is not null`),
    check(
      'messages_system_has_no_content',
      sql`${t.system} is null or (${t.body} is null and ${t.codeText} is null and ${t.sharedPostId} is null)`,
    ),
  ],
)

export const messageImages = pgTable(
  'message_images',
  {
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    // Cascades from the media row too, for the same reason as post_images.media_id.
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.position] }),
    uniqueIndex('message_images_media_id_idx').on(t.mediaId), // one image in one message only
    check('message_images_position_valid', sql`${t.position} between 0 and ${sql.raw(String(CHAT_LIMITS.imagesMax - 1))}`),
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
    // A `mention` in a chat message (RC-spec §6): the alert goes with the message and with its conversation.
    conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'cascade' }),
    messageId: text('message_id').references(() => messages.id, { onDelete: 'cascade' }),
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
      sql`${t.type} in ('like', 'comment', 'friend_request', 'friend_accept', 'friend_post', 'mention', 'listing_saved', 'listing_reviewed')`,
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
  listingSaved: boolean('listing_saved').notNull().default(true),
  listingReviewed: boolean('listing_reviewed').notNull().default(true),
})

/** Who a post or comment mentions (`<@USER_ID>` tokens in its text): edits diff against it, deletes find the alerts. */
export const mentions = pgTable(
  'mentions',
  {
    sourceType: text('source_type').notNull(), // 'post' | 'comment' | 'message'
    sourceId: text('source_id').notNull(), // no foreign key: it points at posts, comments or messages
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.sourceType, t.sourceId, t.userId] }),
    index('mentions_user_id_idx').on(t.userId),
    check('mentions_source_type_valid', sql`${t.sourceType} in ('post', 'comment', 'message')`),
  ],
)

// --- Code market (MK-spec "Data model") --------------------------------------------------------------------------
// A listing is the post (1:1, `post_id` is the key). The server writes `title_key` and `search_text` (marketSearchText, niqqud
// folded in JS) in the same transaction as the listing and maintains the four counters; none of them is derived by the database,
// except `bayes_score`. The `pg_trgm` extension is created at the top of the migration (drizzle-kit does not track extensions).

export const listings = pgTable(
  'listings',
  {
    postId: text('post_id')
      .primaryKey()
      .references(() => posts.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    titleKey: text('title_key').notNull(), // searchKey(title): lowercase, niqqud stripped
    category: text('category').notNull(),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    notes: text('notes'),
    isTemplate: boolean('is_template').notNull().default(false),
    searchText: text('search_text').notNull(), // marketSearchText(title, tags, notes, caption, prompt or code)
    listedAt: ts('listed_at').notNull(), // the first listing time, kept when the post is listed again; the server stamps it
    unlistedAt: ts('unlisted_at'),
    updatedAt: ts('updated_at').notNull(),
    saveCount: integer('save_count').notNull().default(0),
    usedCount: integer('used_count').notNull().default(0),
    ratingCount: integer('rating_count').notNull().default(0),
    ratingSum: integer('rating_sum').notNull().default(0),
    // "Top rated": the Bayesian average, `(sum + prior * weight) / (count + weight)` = (sum + 3.5 * 3) / (count + 3). It must equal
    // `bayesScore` (shared/rules/market.ts, MARKET.bayesPrior and bayesWeight); the db test compares them.
    bayesScore: numeric('bayes_score').generatedAlwaysAs(sql`(rating_sum + 10.5) / (rating_count + 3)`),
    isSeed: isSeed(),
  },
  (t) => [
    index('listings_title_key_trgm_idx').using('gin', t.titleKey.op('gin_trgm_ops')),
    index('listings_search_text_trgm_idx').using('gin', t.searchText.op('gin_trgm_ops')),
    index('listings_tags_idx').using('gin', t.tags),
    index('listings_listed_at_idx').on(t.listedAt.desc().nullsFirst(), t.postId.desc().nullsFirst()),
    index('listings_save_count_idx').on(t.saveCount.desc().nullsFirst()),
    index('listings_used_count_idx').on(t.usedCount.desc().nullsFirst()),
    index('listings_bayes_score_idx').on(t.bayesScore.desc().nullsFirst()),
    check(
      'listings_category_valid',
      sql`${t.category} in (${sql.raw(LISTING_CATEGORIES.map((c) => `'${c}'`).join(', '))})`,
    ),
    check('listings_counts_nonneg', sql`${t.saveCount} >= 0 and ${t.usedCount} >= 0 and ${t.ratingCount} >= 0 and ${t.ratingSum} >= 0`),
  ],
)

export const listingSaves = pgTable(
  'listing_saves',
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
  (t) => [
    primaryKey({ columns: [t.postId, t.userId] }),
    index('listing_saves_created_at_idx').on(t.createdAt),
    index('listing_saves_user_id_idx').on(t.userId), // "Saved" tab and the cascade of a deleted person
  ],
)

export const listingUses = pgTable(
  'listing_uses',
  {
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    firstAt: ts('first_at').notNull().defaultNow(),
    via: text('via').notNull(), // 'copy' | 'github' | 'template'
    isSeed: isSeed(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.userId] }),
    index('listing_uses_user_id_idx').on(t.userId),
    check('listing_uses_via_valid', sql`${t.via} in ('copy', 'github', 'template')`),
  ],
)

export const listingRatings = pgTable(
  'listing_ratings',
  {
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    stars: integer('stars').notNull(),
    review: text('review'),
    createdAt: createdAt(),
    editedAt: ts('edited_at'),
    isSeed: isSeed(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.userId] }),
    index('listing_ratings_post_created_at_idx').on(t.postId, t.createdAt.desc().nullsFirst()),
    index('listing_ratings_user_id_idx').on(t.userId),
    check('listing_ratings_stars_valid', sql`${t.stars} between 1 and 5`),
  ],
)

/**
 * The append-only log behind the market's rate limits (listing writes 10/10 min, ratings 30/10 min; RATE_MARKET). Rows older than
 * one day are pruned when a new one is inserted. Not seed content: a deleted person takes their rows along.
 */
export const marketActions = pgTable(
  'market_actions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // 'listing' | 'rating'
    createdAt: createdAt(),
  },
  (t) => [
    index('market_actions_user_kind_created_at_idx').on(t.userId, t.kind, t.createdAt),
    index('market_actions_created_at_idx').on(t.createdAt),
    check('market_actions_kind_valid', sql`${t.kind} in ('listing', 'rating')`),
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
export type MediaBlobRow = typeof mediaBlobs.$inferSelect
export type PostImageRow = typeof postImages.$inferSelect
export type MentionRow = typeof mentions.$inferSelect
export type ConversationRow = typeof conversations.$inferSelect
export type ConversationInsert = typeof conversations.$inferInsert
export type ConversationMemberRow = typeof conversationMembers.$inferSelect
export type ConversationMemberInsert = typeof conversationMembers.$inferInsert
export type MessageRow = typeof messages.$inferSelect
export type MessageInsert = typeof messages.$inferInsert
export type MessageImageRow = typeof messageImages.$inferSelect
export type ListingRow = typeof listings.$inferSelect
export type ListingInsert = typeof listings.$inferInsert
export type ListingSaveRow = typeof listingSaves.$inferSelect
export type ListingUseRow = typeof listingUses.$inferSelect
export type ListingRatingRow = typeof listingRatings.$inferSelect
