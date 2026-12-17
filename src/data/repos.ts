// Repository interfaces: the Phase 2 boundary (SPEC §8.3, PLAN M2.2). The UI depends only on these.
// UI prefs are synchronous (localStorage); everything else is async. The implementation is src/data/http/.

import type {
  ConversationPageWire,
  ConversationWire,
  MessagePageWire,
  MessageWire,
  PrivacyPrefs,
} from '@shared/chat-api.ts'
import type { ListingInput, ListingUseVia, Reaction, Stars, MessageImageView } from '@shared/domain/types.ts'
import type {
  ListingWire,
  MarketCardWire,
  MarketPageWire,
  MarketQuery,
  RatingResult,
  RatingsPageWire,
  SaveResult,
  TagSuggestion,
} from '@shared/market-api.ts'
import type { DataError } from '@shared/domain/errors.ts'
import type { AccountSummary, LikeResult, LikersWire, MediaCohortWire, MediaUsageWire, MediaWire, NotificationWire, PostCounts, SessionInfo } from '@shared/data-api.ts'
import type { CropBox, ProcessedImage } from '@/lib/image/types'
import type { MediaKind, MediaMime } from '@shared/rules/media.ts'
import type { SocialProvider } from '@shared/domain/social.ts'
import type {
  AlertPrefs,
  Comment,
  Draft,
  FeedPage,
  FeedQuery,
  FriendRequest,
  FriendState,
  NewPostInput,
  Post,
  PostPatch,
  ProfilePatch,
  RepoRef,
  User,
} from './types'
import type { UiPrefs } from './ui-prefs'

export interface SignUpInput {
  name: string
  email: string
  password: string
  inviteCode: string
}

export interface SessionRepo {
  /** Cached; null when signed out. */
  current(): Promise<SessionInfo | null>
  /** The next `current()` reads the server whatever the cache holds (the live socket saw the session end). Optional: test layers lack it. */
  stale?(): void
  /** Drops the session here without a request: the server already ended it. Optional: test layers lack it. */
  expire?(): void
  /** Rejects `unauthenticated`/`bad_credentials` or `rate_limited`. */
  signIn(email: string, password: string): Promise<SessionInfo>
  /** Rejects `forbidden`/`bad_invite`, `conflict`/`email_taken` or `invalid`/`weak_password`. */
  signUp(input: SignUpInput): Promise<SessionInfo>
  /** Clears every cached query except the provider list. */
  signOut(): Promise<void>
  /** Signs out the person's other devices. */
  changePassword(currentPassword: string, newPassword: string): Promise<void>
  completeOnboarding(patch: ProfilePatch & { handle: string }): Promise<SessionInfo>
  /** The providers the server has credentials for. Works signed out. */
  socialProviders(): Promise<SocialProvider[]>
  /**
   * Starts a provider sign-in and resolves the URL to visit; the caller navigates. With `inviteCode` it is a sign-up
   * (a failure returns to Create account, else to Sign in). `next` is where success lands: a same-origin path.
   * Rejects `forbidden`/`bad_invite` or `rate_limited`.
   */
  startSocial(
    provider: SocialProvider,
    opts: { next: string; inviteCode?: never } | { next: string; inviteCode: string },
  ): Promise<string>
  /** Provider ids of the signed-in account, `'credential'` meaning a password. */
  connectedProviders(): Promise<string[]>
  /** Resolves the URL to visit to connect a provider; the person comes back to Settings. */
  startConnect(provider: SocialProvider): Promise<string>
  /** Fires on sign-in, sign-out, onboarding and any 401 that ends the session. */
  subscribe(fn: () => void): () => void
}

export interface UsersRepo {
  get(id: string): Promise<User | undefined>
  getByHandle(handle: string): Promise<User | undefined>
  list(): Promise<User[]>
  update(id: string, patch: ProfilePatch): Promise<User>
}

export interface PostsRepo {
  feed(viewerId: string, q: FeedQuery): Promise<FeedPage>
  /** With `projects`, only the posts that have a repo. */
  byAuthor(authorId: string, limit: number, before?: string, filter?: 'projects'): Promise<FeedPage>
  get(id: string): Promise<Post | undefined>
  create(authorId: string, input: NewPostInput): Promise<Post>
  update(actorId: string, id: string, patch: PostPatch): Promise<Post>
  remove(actorId: string, id: string): Promise<void>
  refreshRepoRef(postId: string, repo: RepoRef): Promise<void>
  usedModels(): Promise<string[]>
  /** How many prompt posts and posts with a repo a person has. */
  countsByAuthor(authorId: string): Promise<PostCounts>
}

export interface CommentsRepo {
  list(postId: string, opts?: { latest?: number }): Promise<Comment[]>
  add(actorId: string, postId: string, body: string): Promise<Comment>
  edit(actorId: string, id: string, body: string): Promise<Comment>
  remove(actorId: string, id: string): Promise<void>
}

/** Reactions are likes with a kind (UX-spec §9.4): one per person and post, `like` being the plain one. */
export interface LikesRepo {
  /** A tap: no reaction becomes `like`, any reaction is taken away. */
  toggle(actorId: string, postId: string): Promise<LikeResult>
  /** Sets or replaces the reaction. Choosing the one the person already has sends nothing. */
  react(actorId: string, postId: string, reaction: Reaction): Promise<LikeResult>
  /** True for any reaction. */
  hasLiked(userId: string, postId: string): Promise<boolean>
  myReaction(userId: string, postId: string): Promise<Reaction | null>
  likers(postId: string): Promise<LikersWire>
}

export interface FriendsRepo {
  state(viewerId: string, otherId: string): Promise<FriendState>
  send(fromId: string, toId: string): Promise<FriendRequest>
  cancel(fromId: string, toId: string): Promise<void>
  accept(viewerId: string, requestId: string): Promise<void>
  decline(viewerId: string, requestId: string): Promise<void>
  unfriend(viewerId: string, otherId: string): Promise<void>
  friendsOf(userId: string): Promise<User[]>
  friendIds(userId: string): Promise<string[]>
  incoming(userId: string): Promise<Array<{ request: FriendRequest; from: User }>>
  suggestions(userId: string, limit: number): Promise<User[]>
}

export interface NotificationsRepo {
  list(recipientId: string, limit: number): Promise<NotificationWire[]>
  unreadCount(recipientId: string): Promise<number>
  markRead(recipientId: string, id: string): Promise<void>
  markAllRead(recipientId: string): Promise<void>
}

export interface DraftsRepo {
  get(userId: string): Promise<Draft | undefined>
  /**
   * The draft for the composer: like `get`, but a draft's uploaded images that the server no longer has (swept after 24 h,
   * discarded) are dropped from it, and `expired` says so, so the composer can tell the person. An image whose state cannot
   * be learned (offline, a server error) stays. The cleaned draft is saved again.
   */
  restore(userId: string): Promise<{ draft: Draft | undefined; expired: boolean }>
  save(userId: string, d: Draft): Promise<void>
  clear(userId: string): Promise<void>
  /**
   * The chat composer's draft for one thread: `threadKey` is the conversation id, or `to:<userId>` for a thread with no
   * conversation yet. Each thread has its own draft, apart from the post draft and from every other thread. On this device only.
   */
  getChat(userId: string, threadKey: string): Promise<ChatDraft | undefined>
  /** Rejects `quota` when the device storage is full. */
  saveChat(userId: string, threadKey: string, d: ChatDraft): Promise<void>
  clearChat(userId: string, threadKey: string): Promise<void>
  /**
   * `getChat` for the composer, like `restore`: the draft's uploaded images that the server no longer has (swept after 24 h,
   * discarded) are dropped, `expired` says so, and the cleaned draft is saved again. An image whose state cannot be learned stays.
   */
  restoreChat(userId: string, threadKey: string): Promise<{ draft: ChatDraft | undefined; expired: boolean }>
}

/** Where a message goes: a conversation, or (the first message of a direct chat) a friend, which creates the conversation. */
export type SendTarget = { conversationId: string } | { userId: string }

/** What the composer sends. */
export interface ChatSendInput {
  /** A ULID made on the client. Omitted: the layer makes one. Sending the same one again is a retry, never a second message. */
  clientId?: string
  body?: string
  code?: { text: string; label?: string }
  /** Images already uploaded with kind `message`. */
  images?: MessageImageView[]
  sharedPostId?: string
}

export interface SendResult {
  conversationId: string
  message: MessageWire
}

/** A message not yet stored by the server (RC-spec §8): "Sending…" until it is delivered, then "Not sent · Retry". */
export interface PendingSend {
  clientId: string
  /** The person who sent it (the signed-in one). */
  authorId: string
  /** The session epoch it was written in: a send is never posted under another person's cookie. */
  epoch: number
  target: SendTarget
  /** As posted, `clientId` included. */
  input: ChatSendInput & { clientId: string }
  /** When the first try began (ms): "Not sent" comes 120 s later. */
  firstAt: number
  status: 'sending' | 'failed'
  /** Why it failed, when `status` is `failed`. */
  error?: DataError
}

/** Conversations and messages (RC-spec "Client"). The signed-in person is the session's: no call takes an actor id. */
export interface ChatRepo {
  /** 20 a page, newest activity first; `nextCursor` is missing on the last page. */
  list(cursor?: string): Promise<ConversationPageWire>
  /** How many conversations are unread and not muted (the Messages badge). */
  unreadCount(): Promise<number>
  /** Rejects `not_found` for a conversation the person cannot see. */
  get(conversationId: string): Promise<ConversationWire>
  /** The direct conversation with a friend, or null. Never creates one. */
  directWith(userId: string): Promise<ConversationWire | null>
  /** Pages of 30, oldest first. No cursor: the newest page. `before`: the page before that message. `after`: the page after it. */
  messages(conversationId: string, page?: { before?: string; after?: string }): Promise<MessagePageWire>
  /**
   * Posts a message and resolves when the server has it. Offline, or while the server fails, it waits in the send queue (see
   * `pendingSends`) and is posted again with the same `clientId`; it rejects when the send is refused or has waited 2 minutes
   * (it stays listed as `failed` for `retry` or `discard`). A direct send to `{ userId }` creates the conversation, and moves
   * the thread's draft from `to:<userId>` to the new conversation.
   */
  send(target: SendTarget, input: ChatSendInput): Promise<SendResult>
  /** Rejects `offline` when offline, `not_found` for a message that is not the person's own, `forbidden`/`edit_window` after 15 minutes, `forbidden`/`not_member` after leaving. `body: ''` removes the text. */
  edit(messageId: string, patch: { body?: string; code?: { text: string; label?: string } }): Promise<MessageWire>
  remove(messageId: string): Promise<void>
  markRead(conversationId: string, messageId: string): Promise<void>
  createGroup(name: string, memberIds: string[]): Promise<ConversationWire>
  rename(conversationId: string, name: string): Promise<ConversationWire>
  addMember(conversationId: string, userId: string): Promise<ConversationWire>
  /** The owner removes someone, or a person leaves (their own id). */
  removeMember(conversationId: string, userId: string): Promise<void>
  mute(conversationId: string, on: boolean): Promise<void>
  /** Tells the other members this person is typing, at most every 3 s a conversation; nothing when the socket is down. */
  typing(conversationId: string): void
  /** The sends waiting for the network or the server, and the failed ones. The same array until something changes. */
  pendingSends(): readonly PendingSend[]
  onPendingChange(fn: () => void): () => void
  /** "Not sent · Retry": starts the two minutes again and posts again with the same `clientId`. */
  retry(clientId: string): Promise<SendResult>
  /** "Not sent · Delete". */
  discard(clientId: string): void
}

/** Who is online, and whether this person shows it (RC-spec §4 Presence). */
export interface PresenceRepo {
  /** The ids of the friends who are online and shown. */
  online(): Promise<string[]>
  getPrivacy(): Promise<PrivacyPrefs>
  setPrivacy(showOnline: boolean): Promise<PrivacyPrefs>
}

/** What a person has typed into one chat thread's composer, kept on this device (RC-spec §4 Composer). */
export interface ChatDraft {
  body: string
  code?: { text: string; label?: string }
  /** The uploaded media ids (kind `message`), never the bytes, with the size the server checked (older drafts have none). */
  images?: { mediaId: string; width?: number; height?: number; mime?: MediaMime }[]
  savedAt: string
}

/** Images (IM-spec "Client"): the device pipeline, the upload to the bucket, discards and read URLs. */
export interface MediaRepo {
  /** Resizes and re-encodes on the device (`src/lib/image/process.ts`); rejects `ImageError`, which the UI maps to copy. */
  process(file: Blob, kind: MediaKind, crop?: CropBox): Promise<ProcessedImage>
  /**
   * Ticket, then the file to the bucket, then the server's check. `onProgress` gets 0, then fractions of the bytes sent, then 1
   * when the image is ready. Rejects `quota_exceeded`, `uploads_paused`, `media_invalid` (refused), `upload_failed` (the bucket
   * refused, the network failed, or the file never arrived), `offline`, or `AbortError` when `signal` aborts.
   */
  upload(
    image: ProcessedImage,
    kind: MediaKind,
    onProgress: (fraction: number) => void,
    signal?: AbortSignal,
  ): Promise<MediaWire>
  /** Discards the person's own unattached upload. An image that is already gone counts as removed. */
  remove(mediaId: string): Promise<void>
  /** The URL of an image for `<img src>`: the browser follows the redirect to the bucket. No request is made. */
  urlFor(mediaId: string, variant?: 'thumb'): string
  /** The person's stored image bytes and their quota. */
  usage(): Promise<MediaUsageWire>
  /** The whole cohort's stored bytes and this month's uploads against the shared caps. Admins only: anyone else is refused `forbidden`. */
  cohort(): Promise<MediaCohortWire>
}

/**
 * The code market (MK-spec "Client"). The signed-in person is the session's: no call takes an actor id. `setSaved`, `rate` and
 * `unrate` show their change in every cached copy of the listing (its own query, the market lists, Popular) before the server
 * answers, and take it back when the server refuses (`offline`, `not_found`, `forbidden`/`own_listing`, `rate_limited`).
 */
export interface MarketRepo {
  /** Pages of 10; `nextCursor` is opaque (an offset), so a page may repeat a card: the hooks keep each `postId` once. */
  search(q: Partial<MarketQuery>, cursor?: string): Promise<MarketPageWire>
  /** Rejects `not_found` for an unlisted listing that is not the person's own. */
  listing(postId: string): Promise<ListingWire>
  /** The author lists (or edits, or lists again) a post; the post and the listing show it at once. Rejects `invalid`/`not_listable` (a post that cannot be listed), `invalid`/`template_only`, `conflict`/`listed` ("Remove it from the market first"), `conflict`/`post_changed` (the post was edited meanwhile: the cached post is read again, and the person tries again), `rate_limited`/`listing_rate` (10 writes in 10 minutes), `forbidden` or `not_found`. */
  putListing(postId: string, input: ListingInput): Promise<ListingWire>
  /** Idempotent. Saves, ratings and the used count are kept. */
  unlist(postId: string): Promise<void>
  /** Rejects `forbidden`/`own_listing` for the author's own listing, `not_found` for an unlisted one. */
  setSaved(postId: string, on: boolean): Promise<SaveResult>
  rate(postId: string, input: { stars: Stars; review?: string }): Promise<RatingResult>
  unrate(postId: string): Promise<RatingResult>
  /** 20 a page, newest first. */
  ratings(postId: string, cursor?: string): Promise<RatingsPageWire>
  /** Admins only (`forbidden` for anyone else): the whole rating, review included. */
  removeRating(postId: string, userId: string): Promise<void>
  /** The first use of the person counts; the server answers 204 for the rest. Rejects `rate_limited` over 60 a minute. */
  recordUse(postId: string, via: ListingUseVia): Promise<void>
  /** At most 8 tags that start with `prefix`, most used first. */
  tags(prefix: string): Promise<TagSuggestion[]>
  /** At most 3 listings; empty when there are none. */
  popular(): Promise<MarketCardWire[]>
}

export interface PrefsRepo {
  getUi(): UiPrefs
  setUi(patch: Partial<UiPrefs>): UiPrefs
  getAlerts(userId: string): Promise<AlertPrefs>
  setAlerts(userId: string, patch: Partial<Omit<AlertPrefs, 'userId'>>): Promise<AlertPrefs>
}

export interface AdminRepo {
  accounts(): Promise<AccountSummary[]>
  /** Also disconnects the account's GitHub and Google sign-ins and signs the person out. */
  setPassword(userId: string, newPassword: string): Promise<void>
  /** A blocked account cannot sign in, and is signed out at once. */
  setBlocked(userId: string, blocked: boolean): Promise<void>
}

/** Local development only (SPEC §6.11). While disabled every method rejects `not_found` without a request. */
export interface DemoRepo {
  readonly enabled: boolean
  actAs(userId: string): Promise<void>
  simulateActivity(targetUserId: string): Promise<number>
  reset(): Promise<void>
}

export interface DeviceRepo {
  storageEstimate(): Promise<{ usage: number; quota: number } | null>
}

export interface DataLayer {
  session: SessionRepo
  users: UsersRepo
  posts: PostsRepo
  comments: CommentsRepo
  likes: LikesRepo
  friends: FriendsRepo
  notifications: NotificationsRepo
  drafts: DraftsRepo
  chat: ChatRepo
  presence: PresenceRepo
  media: MediaRepo
  market: MarketRepo
  prefs: PrefsRepo
  admin: AdminRepo
  demo: DemoRepo
  device: DeviceRepo
}
