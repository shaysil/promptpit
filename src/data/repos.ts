// Repository interfaces: the Phase 2 boundary (SPEC §8.3, PLAN M2.2). The UI depends only on these.
// Session and UI prefs are synchronous (localStorage); everything else is async.

import type {
  AlertPrefs,
  Comment,
  Draft,
  FeedQuery,
  FriendRequest,
  FriendState,
  MediaRef,
  NewPostInput,
  Notification,
  Post,
  PostPatch,
  ProfilePatch,
  RepoRef,
  User,
} from './types'
import type { UiPrefs } from './ui-prefs'

export interface SessionRepo {
  getCurrentUserId(): string | null
  setCurrentUserId(id: string): void
  clear(): void
  isWelcomeDone(): boolean
  setWelcomeDone(done: boolean): void
  subscribe(fn: () => void): () => void
} // localStorage 'pp.session'

export interface UsersRepo {
  get(id: string): Promise<User | undefined>
  getByHandle(handle: string): Promise<User | undefined>
  list(): Promise<User[]>
  update(id: string, patch: ProfilePatch): Promise<User>
}

export interface PostsRepo {
  feed(viewerId: string, q: FeedQuery): Promise<{ items: Post[]; hasMore: boolean }>
  byAuthor(authorId: string, limit: number): Promise<{ items: Post[]; hasMore: boolean }>
  get(id: string): Promise<Post | undefined>
  create(authorId: string, input: NewPostInput): Promise<Post>
  update(actorId: string, id: string, patch: PostPatch): Promise<Post>
  remove(actorId: string, id: string): Promise<void>
  refreshRepoRef(postId: string, repo: RepoRef): Promise<void>
  usedModels(): Promise<string[]>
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
  list(recipientId: string, limit: number): Promise<Notification[]>
  unreadCount(recipientId: string): Promise<number>
  markRead(recipientId: string, id: string): Promise<void>
  markAllRead(recipientId: string): Promise<void>
}

export interface MediaRepo {
  put(blob: Blob, meta: Omit<MediaRef, 'id' | 'src'>): Promise<MediaRef>
  url(ref: MediaRef): Promise<string>
  remove(id: string): Promise<void>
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

export interface DemoRepo {
  ensureSeeded(): Promise<boolean>
  reset(): Promise<void>
  simulateActivity(targetUserId: string): Promise<number>
  storageEstimate(): Promise<{ usage: number; quota: number } | null>
  requestPersist(): Promise<boolean>
}

export interface DataLayer {
  session: SessionRepo
  users: UsersRepo
  posts: PostsRepo
  comments: CommentsRepo
  likes: LikesRepo
  friends: FriendsRepo
  notifications: NotificationsRepo
  media: MediaRepo
  drafts: DraftsRepo
  prefs: PrefsRepo
  demo: DemoRepo
}
