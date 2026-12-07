// The one query shape for reading people (PLAN M2.9): the Better Auth `user` row joined to its profile. Rows go out
// through `toUser`, which never includes the email. Server-only.
import { asc, eq, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import type { DbOrTx } from '../../_db/client.ts'
import { profiles, user } from '../../_db/schema.ts'

export const selectPeople = (db: DbOrTx) =>
  db.select({ u: user, p: profiles }).from(user).innerJoin(profiles, eq(profiles.userId, user.id))

/** Directory order: display name ignoring case, then id so equal names keep one order. */
export const byName = () => [asc(sql`lower(${user.name})`), asc(user.id)]

export async function requirePerson(db: DbOrTx, userId: string): Promise<void> {
  const [row] = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, userId))
  if (!row) throw new DataError('not_found', 'Person not found')
}
