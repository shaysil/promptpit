// People on the server (PLAN M2.9, SPEC §6.8, §6.9). Server-only; takes an injected Db.
import { eq, type SQL } from 'drizzle-orm'
import { LIST_MAX } from '../../../shared/data-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import type { ProfilePatch, User } from '../../../shared/domain/types.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { toUser } from '../../_db/mappers.ts'
import { profiles, user } from '../../_db/schema.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import { byName, selectPeople } from './people.ts'
import { updateProfile } from './profile.ts'

export function createUsersServer(db: Db, opts: { now?: () => Date; blobs?: () => BlobStore | undefined } = {}) {
  const one = async (where: SQL): Promise<User> => {
    const [row] = await selectPeople(db).where(where)
    if (!row) throw new DataError('not_found', 'Person not found')
    return toUser(row.u, row.p)
  }

  return {
    /** Everyone, by display name, at most `LIST_MAX`. */
    async list(): Promise<User[]> {
      const rows = await selectPeople(db)
        .orderBy(...byName())
        .limit(LIST_MAX)
      return rows.map((r) => toUser(r.u, r.p))
    },

    get: (id: string): Promise<User> => one(eq(user.id, id)),

    /** Case-insensitive: handles are stored lowercase. */
    byHandle: (handle: string): Promise<User> => one(eq(profiles.handle, handle.toLowerCase())),

    /** Your own profile only; not even an admin edits another person's. */
    async update(me: SessionUser, id: string, patch: ProfilePatch): Promise<User> {
      if (id !== me.userId) throw new DataError('forbidden', 'You can only edit your own profile')
      return updateProfile(db, me.userId, patch, { ...(opts.now ? { now: opts.now() } : {}), ...(opts.blobs ? { blobs: opts.blobs } : {}) })
    },
  }
}
export type UsersServer = ReturnType<typeof createUsersServer>
