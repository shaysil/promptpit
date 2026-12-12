// Alert preferences (PLAN M2.9, SPEC §6.11). A missing row reads as all on. Server-only; takes an injected Db.
import { eq } from 'drizzle-orm'
import type { AlertPrefs } from '../../../shared/domain/types.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { type AlertPrefsRow, alertPrefs } from '../../_db/schema.ts'

const toAlertPrefs = (userId: string, row?: AlertPrefsRow): AlertPrefs => ({
  userId,
  like: row?.like ?? true,
  comment: row?.comment ?? true,
  friend_request: row?.friendRequest ?? true,
  friend_accept: row?.friendAccept ?? true,
  friend_post: row?.friendPost ?? true,
  mention: row?.mention ?? true,
})

/** `opts` matches the other server repositories (PLAN M2.9); preferences have no timestamps. */
export function createPrefsServer(db: Db, _opts: { now?: () => Date } = {}) {
  const get = async (me: SessionUser): Promise<AlertPrefs> => {
    const [row] = await db.select().from(alertPrefs).where(eq(alertPrefs.userId, me.userId))
    return toAlertPrefs(me.userId, row)
  }

  return {
    get,

    /** Changes only the keys given, in one upsert, so two toggles at once don't undo each other. */
    async update(me: SessionUser, patch: Partial<Omit<AlertPrefs, 'userId'>>): Promise<AlertPrefs> {
      const set = {
        ...(patch.like !== undefined ? { like: patch.like } : {}),
        ...(patch.comment !== undefined ? { comment: patch.comment } : {}),
        ...(patch.friend_request !== undefined ? { friendRequest: patch.friend_request } : {}),
        ...(patch.friend_accept !== undefined ? { friendAccept: patch.friend_accept } : {}),
        ...(patch.friend_post !== undefined ? { friendPost: patch.friend_post } : {}),
        ...(patch.mention !== undefined ? { mention: patch.mention } : {}),
      }
      if (Object.keys(set).length === 0) return get(me)
      const [row] = await db
        .insert(alertPrefs)
        .values({ userId: me.userId, ...set })
        .onConflictDoUpdate({ target: alertPrefs.userId, set })
        .returning()
      return toAlertPrefs(me.userId, row)
    },
  }
}
export type PrefsServer = ReturnType<typeof createPrefsServer>
