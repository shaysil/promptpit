// Repository interfaces: the Phase 2 boundary (SPEC §8.3, PLAN M2.2). The UI depends only on these.
// UI prefs are synchronous (localStorage); everything else is async. The implementation is src/data/http/.

import type { AccountSummary, NotificationWire, PostCounts, SessionInfo } from '@shared/data-api.ts'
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
  save(userId: string, d: Draft): Promise<void>
  clear(userId: string): Promise<void>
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
  prefs: PrefsRepo
  admin: AdminRepo
  demo: DemoRepo
  device: DeviceRepo
}
