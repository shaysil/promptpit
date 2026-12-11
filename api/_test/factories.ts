// Test fixtures for the database tests (PLAN M2.5). Plain inserts through an injected `Db`: nothing here reads the
// environment, so they run against the handle from `createTestDb()`.
import { newId } from '../../shared/domain/ids.ts'
import { newPostInputSchema } from '../../shared/domain/schemas.ts'
import type { NewPostInput, Post, User } from '../../shared/domain/types.ts'
import { pairOf } from '../../shared/rules/friends.ts'
import type { Db } from '../_db/client.ts'
import { postRow, toPost, toUser } from '../_db/mappers.ts'
import { friendships, posts, profiles, user } from '../_db/schema.ts'

export interface MakeUserOptions extends Partial<Omit<User, 'createdAt'>> {
  /** Defaults to `<id>@test.invalid`. */
  email?: string
  /** Marks the profile as seed content. */
  isSeed?: boolean
  /** Whether onboarding is finished (`onboarded_at` set). Default true. */
  onboarded?: boolean
}

/** A person: a Better Auth `user` row plus a profile. No account row, so no password. */
export async function makeUser(db: Db, o: MakeUserOptions = {}): Promise<User> {
  const id = o.id ?? newId()
  const [userRow] = await db
    .insert(user)
    .values({
      id,
      name: o.displayName ?? 'Test User',
      email: o.email ?? `${id.toLowerCase()}@test.invalid`,
      role: o.role === 'admin' ? 'admin' : null,
    })
    .returning()
  const [profileRow] = await db
    .insert(profiles)
    .values({
      userId: id,
      handle: o.handle ?? `user-${id.slice(-10).toLowerCase()}`,
      bio: o.bio ?? null,
      githubUsername: o.githubUsername ?? null,
      website: o.website ?? null,
      locale: o.locale ?? 'en',
      onboardedAt: o.onboarded === false ? null : new Date(),
      isSeed: o.isSeed ?? false,
    })
    .returning()
  return toUser(userRow, profileRow)
}

/** A post by `authorId`. Defaults to a text post; `input` overrides (and must be valid for its type). */
export async function makePost(db: Db, authorId: string, input: Partial<NewPostInput> = {}): Promise<Post> {
  const type = input.type ?? 'text'
  const defaults: Record<string, object> = {
    text: { type, caption: 'A test post' },
    video: { type, video: { source: 'youtube', id: 'jNQXAC9IVRw', url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw' } },
    link: { type, url: 'https://example.com/' },
    prompt: { type, prompt: 'A test prompt' },
  }
  const parsed = newPostInputSchema.parse({ ...defaults[type], ...input })
  const [row] = await db.insert(posts).values(postRow(authorId, parsed, new Date())).returning()
  return toPost(row)
}

/** Makes `a` and `b` friends (stored with the smaller id first). Idempotent. */
export async function befriend(db: Db, a: string, b: string): Promise<void> {
  await db.insert(friendships).values({ ...pairOf(a, b), since: new Date() }).onConflictDoNothing()
}
