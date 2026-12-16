// The seeded code market (MK.16, MK-spec "Seed"): eleven listed posts (three Code posts, a GitHub template repository, six prompt
// and project posts, and one of Dana's, so her alerts have something to show), with the saves, ratings, reviews and uses of other
// seed people. Declared as plain data; `buildMarket` turns it into rows with timestamps relative to `now`, fields that pass the
// server's own rules (`listingInputSchema`: normalised tags, no mentions; `marketSearchText`, `searchKey`) and counters that
// match the rows. Nobody saves, rates or uses their own listing. Everything is `is_seed`.
import { listingInputSchema } from '../../../shared/domain/schemas.ts'
import type { ListingInput } from '../../../shared/domain/types.ts'
import { marketSearchText } from '../../../shared/rules/market.ts'
import { groupKeyFor } from '../../../shared/rules/notifications.ts'
import { searchKey } from '../../../shared/rules/mentions.ts'
import type { listingRatings, listings, listingSaves, listingUses, notifications } from '../schema.ts'
import type { SeedPost } from './posts.ts'
import { DEMO_USER_ID, U } from './users.ts'

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert']

const HOUR = 3_600_000
const MINUTE = 60_000

/** One seeded listing: the post it is, the fields of the form, and whether the post's repo is a GitHub template. */
export interface SeedListing {
  postId: string
  input: ListingInput
  isTemplate?: boolean
}

export const SEED_LISTINGS: readonly SeedListing[] = [
  {
    postId: 'p-01',
    input: {
      title: 'Strict code review prompt',
      category: 'prompts',
      tags: ['code-review', 'claude', 'testing'],
      notes: 'Paste a diff after the prompt. It works best on a diff under 400 lines, and it ends with one verdict.',
    },
  },
  {
    postId: 'p-03',
    input: { title: 'הסבר שגיאות טייפסקריפט בשפה פשוטה', category: 'prompts', tags: ['typescript', 'שגיאות', 'למידה'] },
  },
  {
    postId: 'p-14',
    input: { title: 'DOM examples for a timer or a small widget', category: 'code_snippets', tags: ['dom', 'javascript', 'examples'] },
  },
  {
    postId: 'p-15',
    input: {
      title: 'Safe Postgres migrations with the rollback',
      category: 'prompts',
      tags: ['postgres', 'migrations', 'sql'],
      notes: 'It always shows the down SQL and the lock each statement takes.',
    },
  },
  {
    postId: 'p-19',
    input: { title: 'Vite: fast dev server and build', category: 'scripts_tools', tags: ['vite', 'tooling', 'frontend'] },
  },
  {
    postId: 'p-28',
    input: { title: 'סיכום פגישות: החלטות, שאלות ומשימות', category: 'prompts', tags: ['סיכום', 'פגישות', 'productivity'] },
  },
  {
    postId: 'p-35',
    input: {
      title: 'Pairing rules for a careful assistant',
      category: 'claude_md',
      tags: ['claude-md', 'instructions', 'typescript'],
      notes: 'Long on purpose. Trim the rules you do not need.',
    },
  },
  {
    postId: 'p-43',
    input: { title: 'useDebouncedValue React hook', category: 'code_snippets', tags: ['react', 'hooks', 'typescript'] },
  },
  {
    postId: 'p-44',
    input: { title: 'כרטיס עם מאפיינים לוגיים (עברית ואנגלית)', category: 'ui_components', tags: ['css', 'rtl', 'עיצוב'] },
  },
  {
    postId: 'p-45',
    input: { title: 'Delete merged git branches', category: 'scripts_tools', tags: ['git', 'bash', 'cleanup'] },
  },
  {
    postId: 'p-46',
    input: {
      title: 'TypeScript GitHub Action starter',
      category: 'templates',
      tags: ['github-actions', 'typescript', 'template'],
      notes: 'Use this template, then edit action.yml and src/main.ts.',
    },
    isTemplate: true,
  },
]

/** `[person, hours after the listing]`: a save. */
type SaveSpec = readonly [userId: string, after: number]
/** `[person, hours after the listing, stars, review?]`: a rating, with a review when there is text. */
type RatingSpec = readonly [userId: string, after: number, stars: 1 | 2 | 3 | 4 | 5, review?: string]
/** `[person, hours after the listing, via]`: the first use of the listing by that person. */
type UseSpec = readonly [userId: string, after: number, via: 'copy' | 'github' | 'template']

/** Who saved each listing. */
export const SEED_SAVES: Readonly<Record<string, readonly SaveSpec[]>> = {
  'p-01': [[U.omar, 3], [U.yael, 8], [U.dana, 20], [U.liam, 30], [U.sofia, 50]],
  'p-03': [[U.noam, 5], [U.eli, 12], [U.hila, 40]],
  'p-14': [[U.maya, 6], [U.omar, 10]],
  'p-15': [[U.priya, 4], [U.omar, 9], [U.ben, 25]],
  'p-19': [[U.maya, 2], [U.liam, 14]],
  'p-28': [[U.yael, 6], [U.eli, 18]],
  'p-35': [[U.sofia, 30], [U.chen, 60]],
  'p-43': [[U.dana, 2], [U.maya, 5], [U.ben, 9], [U.tamar, 16], [U.noam, 22], [U.priya, 30]],
  'p-44': [[U.yael, 3], [U.noam, 11], [U.hila, 20], [U.itai, 26]],
  'p-45': [[U.chen, 4], [U.liam, 15]],
  'p-46': [[U.dana, 3], [U.sofia, 10], [U.jonas, 18]],
}

/**
 * Who rated each listing. `p-01` has five (an average shows), `p-15` has exactly two (it shows "New"), `p-35` one, and `p-14`,
 * `p-19` none or one.
 */
export const SEED_RATINGS: Readonly<Record<string, readonly RatingSpec[]>> = {
  'p-01': [
    [U.omar, 4, 5, 'Found a race condition in my retry code on the first try.'],
    [U.yael, 9, 4],
    [U.liam, 31, 5, 'Short and strict. I added one line that asks for a test for every bug it finds.'],
    [U.sofia, 52, 4, 'Good. A little hard on style nits, so I told it to skip those.'],
    [U.dana, 21, 5],
  ],
  'p-03': [
    [U.noam, 6, 5, 'עזר לי להבין שגיאה שחיפשתי שעתיים. עכשיו אני מבקש הסבר לפני תיקון.'],
    [U.hila, 41, 4],
  ],
  'p-14': [[U.omar, 11, 4, 'The countdown example is the one I used for my own timer.']],
  'p-15': [
    [U.priya, 5, 4, 'The lock explanation is the useful part. I check it before every migration.'],
    [U.omar, 10, 5],
  ],
  'p-28': [
    [U.yael, 7, 4],
    [U.eli, 19, 5, 'מושלם לסיכום השבועי של הצוות. שורה אחת לכל פריט, בדיוק כמו שצריך.'],
    [U.tamar, 33, 4, 'עובד טוב גם עם הערות מבולגנות.'],
  ],
  'p-35': [[U.sofia, 31, 3, 'Long, but I trimmed it to a third and it still works.']],
  'p-43': [
    [U.dana, 3, 5, 'Dropped into my search box and it worked as it was.'],
    [U.maya, 6, 5],
    [U.ben, 10, 4, 'Clean. The cleanup on unmount is the part people forget.'],
    [U.priya, 31, 5],
  ],
  'p-44': [
    [U.yael, 4, 5, 'מושלם! עברתי על כל הכרטיסים שלי והחלפתי left ו-right.'],
    [U.hila, 21, 4],
  ],
  'p-45': [[U.chen, 5, 4, 'Saved me ten minutes every Friday.']],
  'p-46': [[U.dana, 4, 4, 'Everything was set up on the first run. I only changed the name.']],
}

/** Who used each listing (copied it, opened its repo or started from its template), once each. */
export const SEED_USES: Readonly<Record<string, readonly UseSpec[]>> = {
  'p-01': [[U.omar, 3, 'copy'], [U.yael, 8, 'copy'], [U.dana, 20, 'copy'], [U.liam, 30, 'copy'], [U.sofia, 50, 'copy'], [U.priya, 70, 'copy']],
  'p-03': [[U.noam, 5, 'copy'], [U.eli, 12, 'copy']],
  'p-14': [[U.omar, 10, 'github'], [U.maya, 6, 'github']],
  'p-15': [[U.priya, 4, 'copy'], [U.omar, 9, 'copy']],
  'p-19': [[U.maya, 2, 'github'], [U.jonas, 8, 'github'], [U.liam, 14, 'github']],
  'p-28': [[U.yael, 6, 'copy'], [U.eli, 18, 'copy'], [U.tamar, 32, 'copy']],
  'p-35': [[U.sofia, 30, 'copy']],
  'p-43': [[U.dana, 2, 'copy'], [U.maya, 5, 'copy'], [U.ben, 9, 'copy'], [U.tamar, 16, 'copy'], [U.noam, 22, 'copy'], [U.priya, 30, 'copy'], [U.eli, 40, 'copy']],
  'p-44': [[U.yael, 3, 'copy'], [U.noam, 11, 'copy'], [U.hila, 20, 'copy']],
  'p-45': [[U.chen, 4, 'copy'], [U.liam, 15, 'copy']],
  'p-46': [[U.dana, 3, 'template'], [U.sofia, 10, 'template']],
}

export interface MarketRows {
  listings: Insert<typeof listings>[]
  listingSaves: Insert<typeof listingSaves>[]
  listingUses: Insert<typeof listingUses>[]
  listingRatings: Insert<typeof listingRatings>[]
  /** Dana's alerts about her own listing (already read, so her unread count does not change). */
  notifications: Insert<typeof notifications>[]
}

/**
 * The market rows for `now`. A listing whose post is not in `postTimes` (an image post, when the seed has no blob store) is left out
 * with everything about it. The listing starts an hour after its post; an action is that many hours after the listing, never after `now`.
 */
export function buildMarket(posts: readonly SeedPost[], postTimes: ReadonlyMap<string, Date>, now: Date): MarketRows {
  const byId = new Map(posts.map((p) => [p.id, p]))
  const rows: MarketRows = { listings: [], listingSaves: [], listingUses: [], listingRatings: [], notifications: [] }
  const limit = (at: number) => new Date(Math.min(at, now.getTime()))
  for (const spec of SEED_LISTINGS) {
    const post = byId.get(spec.postId)
    const postedAt = postTimes.get(spec.postId)
    if (!post || !postedAt) continue
    const input = listingInputSchema.parse(spec.input) // throws on a seed listing the server would refuse
    const listedAt = limit(postedAt.getTime() + HOUR)
    const after = (hours: number) => limit(listedAt.getTime() + hours * HOUR)
    const saves = SEED_SAVES[spec.postId] ?? []
    const ratings = SEED_RATINGS[spec.postId] ?? []
    const uses = SEED_USES[spec.postId] ?? []
    for (const [userId] of [...saves, ...ratings, ...uses]) {
      if (userId === post.authorId) throw new Error(`Seed listing ${spec.postId}: its author cannot save, rate or use it`)
    }
    const content = post.input
    rows.listings.push({
      postId: spec.postId,
      title: input.title,
      titleKey: searchKey(input.title),
      category: input.category,
      tags: input.tags,
      notes: input.notes ?? null,
      isTemplate: spec.isTemplate ?? false,
      searchText: marketSearchText({
        title: input.title,
        tags: input.tags,
        ...(input.notes ? { notes: input.notes } : {}),
        ...(content.caption ? { caption: content.caption } : {}),
        ...(content.type === 'prompt' ? { prompt: content.prompt } : {}),
        ...(content.type === 'code' ? { code: content.code } : {}),
      }),
      listedAt,
      updatedAt: listedAt,
      saveCount: saves.length,
      usedCount: uses.length,
      ratingCount: ratings.length,
      ratingSum: ratings.reduce((sum, [, , stars]) => sum + stars, 0),
      isSeed: true,
    })
    for (const [userId, h] of saves) rows.listingSaves.push({ postId: spec.postId, userId, createdAt: after(h), isSeed: true })
    for (const [userId, h, stars, review] of ratings) {
      rows.listingRatings.push({ postId: spec.postId, userId, stars, ...(review ? { review } : {}), createdAt: after(h), isSeed: true })
    }
    for (const [userId, h, via] of uses) rows.listingUses.push({ postId: spec.postId, userId, firstAt: after(h), via, isSeed: true })
  }

  // Dana's alerts about her listing p-14, already read: who saved it (one grouped alert) and who reviewed it (one each).
  const saved = rows.listingSaves.filter((s) => s.postId === 'p-14')
  const reviewed = rows.listingRatings.filter((r) => r.postId === 'p-14')
  if (saved.length > 0) {
    const times = saved.map((s) => (s.createdAt as Date).getTime())
    const latest = new Date(Math.max(...times))
    rows.notifications.push({
      id: 'n-dana-ms1',
      recipientId: DEMO_USER_ID,
      type: 'listing_saved',
      actorIds: [...saved].reverse().map((s) => s.userId),
      postId: 'p-14',
      groupKey: groupKeyFor('listing_saved', 'p-14'),
      createdAt: new Date(Math.min(...times)),
      updatedAt: latest,
      readAt: limit(latest.getTime() + 45 * MINUTE),
      isSeed: true,
    })
  }
  reviewed.forEach((r, i) => {
    const at = r.createdAt as Date
    rows.notifications.push({
      id: `n-dana-mr${i + 1}`,
      recipientId: DEMO_USER_ID,
      type: 'listing_reviewed',
      actorIds: [r.userId],
      postId: 'p-14',
      createdAt: at,
      updatedAt: at,
      readAt: limit(at.getTime() + 30 * MINUTE),
      isSeed: true,
    })
  })
  return rows
}
