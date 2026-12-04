// The Phase 1 Dexie database (SPEC §8.3, PLAN M2.2). Only src/data/ may import Dexie.
import Dexie, { type EntityTable, type Table } from 'dexie'
import type {
  AlertPrefs,
  Comment,
  Draft,
  FriendRequest,
  Friendship,
  ID,
  Like,
  MediaRef,
  Notification,
  Post,
  User,
} from '../types'

/** A stored media blob. `ref` is what posts and avatars point at (`src: 'idb:<id>'` for uploads). */
export interface MediaRow {
  id: ID
  blob: Blob
  meta: Omit<MediaRef, 'id' | 'src'>
  createdAt: string
}

/** A user's single composer draft, keyed by user. */
export type DraftRow = Draft & { userId: ID }

/** Key/value bookkeeping (seed version, last simulate time, ...). */
export interface MetaRow {
  key: string
  value: unknown
}

export const DB_NAME = 'promptpit-mock'

/** Version 1 schema: primary key first (`&` unique, `[a+b]` compound). Single source for tests. */
export const SCHEMA_V1 = {
  users: 'id, &handle',
  posts: 'id, authorId, createdAt, type, [authorId+createdAt]',
  comments: 'id, postId, authorId, [postId+createdAt]',
  likes: '[postId+userId], postId, userId',
  friendRequests: 'id, fromId, toId, status, [fromId+toId]',
  friendships: '[userA+userB], userA, userB',
  notifications: 'id, recipientId, [recipientId+updatedAt], groupKey',
  media: 'id',
  drafts: 'userId',
  alertPrefs: 'userId',
  meta: 'key',
} as const

export class PromptPitDB extends Dexie {
  users!: EntityTable<User, 'id'>
  posts!: EntityTable<Post, 'id'>
  comments!: EntityTable<Comment, 'id'>
  likes!: Table<Like, [ID, ID]> // key [postId, userId]
  friendRequests!: EntityTable<FriendRequest, 'id'>
  friendships!: Table<Friendship, [ID, ID]> // key [userA, userB]
  notifications!: EntityTable<Notification, 'id'>
  media!: EntityTable<MediaRow, 'id'>
  drafts!: EntityTable<DraftRow, 'userId'>
  alertPrefs!: EntityTable<AlertPrefs, 'userId'>
  meta!: EntityTable<MetaRow, 'key'>

  constructor(name: string = DB_NAME) {
    super(name)
    this.version(1).stores(SCHEMA_V1)
  }
}
