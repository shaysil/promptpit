// Repository interfaces: the Phase 2 boundary (SPEC §8.3, PLAN M2.2). The UI depends only on these.
// UI prefs are synchronous (localStorage); everything else is async. The implementation is src/data/http/.

import type { AccountSummary, MediaCohortWire, MediaUsageWire, MediaWire, NotificationWire, PostCounts, SessionInfo } from '@shared/data-api.ts'
import type { CropBox, ProcessedImage } from '@/lib/image/types'
import type { MediaKind } from '@shared/rules/media.ts'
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

export interface LikesRepo {
  toggle(actorId: string, postId: string): Promise<{ liked: boolean; likeCount: number }>
  hasLiked(userId: string, postId: string): Promise<boolean>
  likers(postId: string): Promise<User[]>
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
}

/** Images (IM-spec "Client"): the device pipeline, the upload to the bucket, discards and read URLs. */
export interface MediaRepo {
  /** Resizes and re-encodes on the device (`src/lib/image/process.ts`); rejects `ImageError`, which the UI maps to copy. */
  process(file: Blob, kind: Exclude<MediaKind, 'message'>, crop?: CropBox): Promise<ProcessedImage>
  /**
   * Ticket, then the file to the bucket, then the server's check. `onProgress` gets 0, then fractions of the bytes sent, then 1
   * when the image is ready. Rejects `quota_exceeded`, `uploads_paused`, `media_invalid` (refused), `upload_failed` (the bucket
   * refused, the network failed, or the file never arrived), `offline`, or `AbortError` when `signal` aborts.
   */
  upload(
    image: ProcessedImage,
    kind: Exclude<MediaKind, 'message'>,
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
  media: MediaRepo
  prefs: PrefsRepo
  admin: AdminRepo
  demo: DemoRepo
  device: DeviceRepo
}
