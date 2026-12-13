// The one SQL predicate behind "who sees which message" (RC.6), in a file of its own so that both `chat.ts` and `media.ts` (the
// read rule of chat images, RC.8) can import it without importing each other. Server-only.
import { sql, type SQL } from 'drizzle-orm'
import type { ID } from '../../../shared/domain/types.ts'
import { conversationMembers, messages } from '../../_db/schema.ts'

/**
 * Whether a message is visible to `userId`, as SQL for a query FROM `messages`: its `created_at` lies in one of the person's
 * membership periods (`conversation_members` rows of that conversation).
 *
 * `visibleIn` in shared/rules/chat.ts is THE rule (`joinedAt <= t && (!leftAt || t < leftAt)`: a message exactly at `joinedAt`
 * is visible, exactly at `leftAt` is not, a person who rejoined sees both periods and never the gap) and this SQL mirrors it.
 * `chat.db.test.ts` runs the same table of cases (shared/rules/__fixtures__/visibility-cases.ts) against both, so they cannot
 * drift. It is applied in the query that pages the messages: nothing is filtered in JavaScript after a page is read. Times are
 * stamped from one JS `Date` (milliseconds), so Postgres compares exactly what `visibleIn` compares. It is an EXISTS, so a
 * message is listed once whatever the number of periods.
 */
export function visibleToSql(userId: ID): SQL {
  return sql`exists (
    select 1 from ${conversationMembers} as vcm
    where vcm.conversation_id = ${messages.conversationId} and vcm.user_id = ${userId}
      and ${messages.createdAt} >= vcm.joined_at
      and (vcm.left_at is null or ${messages.createdAt} < vcm.left_at)
  )`
}
