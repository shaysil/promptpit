// Profiles: creation at sign-up and updates (PLAN M2.7, SPEC §6.2, §6.9). Server-only; takes an injected Db.
import { and, eq, isNull } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { profilePatchSchema } from '../../../shared/domain/schemas.ts'
import type { ProfilePatch, User } from '../../../shared/domain/types.ts'
import type { SessionInfo } from '../../../shared/data-api.ts'
import { handleFromName, nextHandleCandidate } from '../../../shared/rules/handles.ts'
import type { Db, DbOrTx } from '../../_db/client.ts'
import { toUser } from '../../_db/mappers.ts'
import { alertPrefs, media, profiles, user } from '../../_db/schema.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import { applyWelcomePackage } from '../../_db/seed/welcome.ts'
import { attachMedia, deleteMediaObjects, lockMedia, tagAttached } from './media.ts'

const HANDLE_ATTEMPTS = 20

/** The Postgres unique-violation constraint name behind `error` (Drizzle wraps the driver error in `cause`), or undefined. */
export function uniqueViolation(error: unknown): { constraint: string } | undefined {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth++) {
    const { code, constraint, cause } = current as { code?: unknown; constraint?: unknown; cause?: unknown }
    if (code === '23505') return { constraint: typeof constraint === 'string' ? constraint : '' }
    current = cause
  }
  return undefined
}

const isHandleViolation = (error: unknown): boolean => uniqueViolation(error)?.constraint.includes('handle') === true

/**
 * Makes sure the new account has its profile (unique handle from the name, not onboarded), its alert preferences (all
 * on) and the welcome package, all in one transaction, so a failure leaves none of them. Idempotent: an account that
 * already has a profile is left alone, so the sign-up hook, a later sign-in and `GET /me` can all call it.
 *
 * A taken handle (the unique index decides, so two sign-ups at once can't both win) is retried with the next candidate,
 * `maya-rosen`, `maya-rosen-2`, ..., up to 20 attempts, each in its own transaction.
 */
export async function ensureProfile(
  db: Db,
  account: { id: string; name: string; email: string },
  now: Date = new Date(),
): Promise<void> {
  const base = handleFromName(account.name, account.email)
  for (let attempt = 1; attempt <= HANDLE_ATTEMPTS; attempt++) {
    try {
      const done = await db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, account.id))
        if (existing) return true
        await tx.insert(profiles).values({
          userId: account.id,
          handle: nextHandleCandidate(base, attempt),
          locale: 'en',
          onboardedAt: null,
          isSeed: false,
        })
        await tx.insert(alertPrefs).values({ userId: account.id }).onConflictDoNothing({ target: alertPrefs.userId })
        await applyWelcomePackage(tx, account.id, now)
        return true
      })
      if (done) return
    } catch (error) {
      if (isHandleViolation(error)) continue
      // A concurrent caller created this person's profile first (primary key): nothing left to do.
      if (uniqueViolation(error) && (await hasProfile(db, account.id))) return
      throw error
    }
  }
  throw new DataError('conflict', 'Could not find a free handle', 'handle_taken')
}

async function hasProfile(db: DbOrTx, userId: string): Promise<boolean> {
  const [row] = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, userId))
  return row !== undefined
}

async function readUser(db: DbOrTx, userId: string): Promise<User> {
  const [row] = await db
    .select({ u: user, p: profiles })
    .from(user)
    .innerJoin(profiles, eq(profiles.userId, user.id))
    .where(eq(user.id, userId))
  if (!row) throw new DataError('not_found', 'Person not found')
  return toUser(row.u, row.p)
}

/**
 * Applies a profile patch (validated again here: handle rules, limits, '' clears an optional field) and returns the
 * person. A handle somebody else holds is `DataError('conflict', ..., 'handle_taken')`. An unknown person is not_found.
 * `now` stamps `onboarded_at` when `onboard` is set and it is still empty.
 *
 * `avatarMediaId` (IM-spec §2) is a ready avatar upload of this person, or `null` to remove the photo. The new row is
 * attached and its objects tagged `attached` as the last statement before the commit; the old avatar's row is deleted in the same transaction and
 * its objects after the commit (a failed delete is logged by name and left for the orphans script). The same id again is
 * a no-op. `blobs` is called only when the photo changes.
 */
export async function updateProfile(
  db: DbOrTx,
  userId: string,
  patch: ProfilePatch,
  opts: { onboard?: boolean; now?: Date; blobs?: () => BlobStore | undefined } = {},
): Promise<User> {
  const parsed = profilePatchSchema.safeParse(patch)
  if (!parsed.success) throw new DataError('invalid', parsed.error.issues[0]?.message ?? 'Invalid profile')
  const { handle, displayName, bio, githubUsername, website, locale, avatarMediaId } = parsed.data
  const at = opts.now ?? new Date()
  const swap: { replaced: string | null; attach: string | null } = { replaced: null, attach: null } // the old photo to delete, and the new one to attach, when this call changes the photo
  const storage = opts.blobs ?? (() => undefined)

  try {
    const person = await db.transaction(async (tx) => {
      swap.replaced = null
      swap.attach = null
      const profileSet: Partial<typeof profiles.$inferInsert> = {
        ...(handle !== undefined ? { handle } : {}),
        ...(bio !== undefined ? { bio: bio === '' ? null : bio } : {}),
        ...(githubUsername !== undefined ? { githubUsername: githubUsername === '' ? null : githubUsername } : {}),
        ...(website !== undefined ? { website: website === '' ? null : website } : {}),
        ...(locale !== undefined ? { locale } : {}),
      }
      if (avatarMediaId !== undefined) {
        const [current] = await tx
          .select({ id: profiles.avatarMediaId })
          .from(profiles)
          .where(eq(profiles.userId, userId))
          .for('no key update') // one change of photo at a time
        if (!current) throw new DataError('not_found', 'Person not found')
        if (current.id !== avatarMediaId) {
          // Both rows are locked together, in id order, before any change.
          await lockMedia(tx, userId, [...(avatarMediaId !== null ? [avatarMediaId] : []), ...(current.id !== null ? [current.id] : [])])
          if (avatarMediaId !== null) await attachMedia(tx, userId, 'avatar', [avatarMediaId], at)
          profileSet.avatarMediaId = avatarMediaId
          swap.replaced = current.id
          swap.attach = avatarMediaId
        }
      }
      if (Object.keys(profileSet).length > 0) {
        const updated = await tx.update(profiles).set(profileSet).where(eq(profiles.userId, userId)).returning({ id: profiles.userId })
        if (updated.length === 0) throw new DataError('not_found', 'Person not found')
      }
      if (opts.onboard) {
        await tx
          .update(profiles)
          .set({ onboardedAt: at })
          .where(and(eq(profiles.userId, userId), isNull(profiles.onboardedAt)))
      }
      if (swap.replaced !== null) await tx.delete(media).where(eq(media.id, swap.replaced))
      if (displayName !== undefined) {
        await tx.update(user).set({ name: displayName }).where(eq(user.id, userId))
      }
      const person = await readUser(tx, userId)
      // Last, before the commit: nothing that can fail on the input (a taken handle) runs after the tag.
      if (swap.attach !== null) await tagAttached(storage, [swap.attach])
      return person
    })
    if (swap.replaced !== null) await deleteMediaObjects(storage, [swap.replaced])
    return person
  } catch (error) {
    if (isHandleViolation(error)) throw new DataError('conflict', 'That handle is taken', 'handle_taken')
    throw error
  }
}

/**
 * The caller's own record: person, email and onboarding state. An account whose profile is missing (the sign-up hook
 * failed after the account was committed) gets it created here, so this is also the repair path. An unknown id is
 * `unauthenticated` (the session outlived the account).
 */
export async function getSessionInfo(db: Db, userId: string, now: Date = new Date()): Promise<SessionInfo> {
  const read = async () => {
    const [row] = await db
      .select({ u: user, p: profiles })
      .from(user)
      .leftJoin(profiles, eq(profiles.userId, user.id))
      .where(eq(user.id, userId))
    return row
  }
  let row = await read()
  if (!row) throw new DataError('unauthenticated', 'Sign in first')
  if (!row.p) {
    await ensureProfile(db, { id: row.u.id, name: row.u.name, email: row.u.email }, now)
    row = await read()
    if (!row?.p) throw new DataError('server', 'Profile missing')
  }
  return { user: toUser(row.u, row.p), email: row.u.email, onboarded: row.p.onboardedAt !== null }
}
