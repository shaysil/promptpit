// The seeded social graph (SPEC §8.4): friendships, requests, likes, comments and Dana's alerts. Declared as plain data;
// `buildSocial` turns it into rows with timestamps relative to `now` and counters that match the rows.
import { groupKeyFor } from '../../../shared/rules/notifications.ts'
import { pairOf } from '../../../shared/rules/friends.ts'
import type { comments, friendRequests, friendships, likes, notifications } from '../schema.ts'
import { DANA_ALERT_POST, IMAGE_POST_IDS, mention, SEED_POSTS } from './posts.ts'
import { seedReactionAt } from './reactions.ts'
import { DEMO_USER_ID, U } from './users.ts'

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert']

const HOUR = 3_600_000
const MINUTE = 60_000

/** Friends among the seeded people. Dana has five: maya, omar, yael, liam and tamar. */
export const SEED_FRIEND_PAIRS: ReadonlyArray<readonly [string, string]> = [
  [U.dana, U.maya],
  [U.dana, U.omar],
  [U.dana, U.yael],
  [U.dana, U.liam],
  [U.dana, U.tamar],
  [U.maya, U.omar],
  [U.maya, U.yael],
  [U.maya, U.priya],
  [U.maya, U.jonas],
  [U.omar, U.liam],
  [U.omar, U.noam],
  [U.yael, U.noam],
  [U.yael, U.tamar],
  [U.noam, U.eli],
  [U.noam, U.itai],
  [U.liam, U.jonas],
  [U.liam, U.ben],
  [U.tamar, U.shira],
  [U.tamar, U.hila],
  [U.priya, U.sofia],
  [U.priya, U.chen],
  [U.itai, U.eli],
  [U.itai, U.shira],
  [U.sofia, U.jonas],
  [U.eli, U.hila],
  [U.chen, U.ben],
  [U.jonas, U.ben],
  [U.shira, U.hila],
]

interface SeedRequest {
  id: string
  fromId: string
  toId: string
  status: 'pending' | 'accepted'
  /** Hours before `now`. */
  ago: number
  /** Hours before `now` when it was answered (accepted requests). */
  respondedAgo?: number
}

/** Dana: two incoming (itai, sofia) and one outgoing (chen) pending request. The accepted one is her friendship with maya. */
export const SEED_REQUESTS: readonly SeedRequest[] = [
  { id: 'fr-01', fromId: U.itai, toId: DEMO_USER_ID, status: 'pending', ago: 30 },
  { id: 'fr-02', fromId: U.sofia, toId: DEMO_USER_ID, status: 'pending', ago: 12 },
  { id: 'fr-03', fromId: DEMO_USER_ID, toId: U.chen, status: 'pending', ago: 40 },
  { id: 'fr-04', fromId: U.ben, toId: U.maya, status: 'pending', ago: 70 },
  { id: 'fr-05', fromId: U.hila, toId: U.priya, status: 'pending', ago: 55 },
  { id: 'fr-06', fromId: DEMO_USER_ID, toId: U.maya, status: 'accepted', ago: 400, respondedAgo: 396 },
]

/** Who liked each post, oldest like first. Nobody likes their own post. */
export const SEED_LIKES: Readonly<Record<string, readonly string[]>> = {
  'p-01': [U.omar, U.yael],
  'p-02': [U.maya],
  'p-03': [U.maya, U.noam],
  'p-04': [U.shira, U.liam],
  'p-05': [U.yael, U.eli],
  'p-06': [U.sofia, U.maya],
  'p-07': [U.priya, U.tamar],
  'p-08': [U.noam, U.itai],
  'p-09': [U.maya],
  'p-10': [U.tamar, U.hila],
  'p-11': [U.itai, U.maya],
  'p-12': [U.omar, U.dana],
  'p-13': [U.yael, U.shira],
  'p-14': [U.omar],
  'p-15': [U.priya, U.omar],
  'p-16': [U.ben],
  'p-17': [U.jonas, U.ben],
  'p-18': [U.tamar, U.eli],
  'p-19': [U.maya, U.liam],
  'p-20': [U.jonas, U.dana],
  'p-21': [U.eli, U.shira],
  'p-22': [U.tamar],
  'p-23': [U.sofia],
  'p-24': [U.eli, U.shira],
  'p-25': [U.chen, U.maya],
  [DANA_ALERT_POST]: [U.omar, U.maya],
  'p-27': [U.priya, U.jonas],
  'p-28': [U.yael, U.itai],
  'p-29': [U.chen, U.liam],
  'p-30': [U.omar, U.chen],
  'p-31': [U.dana, U.jonas],
  'p-32': [U.hila, U.sofia],
  'p-33': [U.noam, U.hila],
  'p-34': [U.yael, U.eli],
  'p-35': [U.maya, U.dana, U.priya],
  'p-36': [U.sofia],
  'p-37': [U.maya, U.chen, U.omar],
  'p-38': [U.yael, U.hila],
  'p-39': [U.maya, U.dana],
  'p-40': [U.omar],
  'p-41': [U.dana, U.yael, U.tamar],
  'p-42': [U.chen, U.jonas],
}

type SeedComment = [id: string, postId: string, authorId: string, body: string]

/** Oldest first within a post. */
export const SEED_COMMENTS: readonly SeedComment[] = [
  ['c-01', 'p-01', U.omar, 'Stealing this for my next PR. The verdict line is a nice touch.'],
  ['c-02', 'p-01', U.dana, 'Does it work as well on a very large diff?'],
  ['c-03', 'p-01', U.maya, 'Past about 400 lines I split the diff by folder first.'],
  ['c-04', 'p-02', U.maya, 'The double fetch got me too. Strict mode is a good teacher.'],
  ['c-05', 'p-03', U.noam, 'מעולה, גם אני נתקעתי על הודעות כאלה. תודה על הפרומפט!'],
  ['c-06', 'p-03', U.maya, 'Short and safe. I like that it refuses to rewrite the file.'],
  ['c-07', 'p-04', U.liam, 'Nineteen seconds that started everything.'],
  ['c-08', 'p-05', U.yael, 'בדיוק ככה. הבדיקה קודם מכריחה אותך לחשוב מה אתה בונה.'],
  ['c-09', 'p-05', U.eli, 'איזה פרויקט היה? אשמח לראות.'],
  ['c-10', 'p-06', U.sofia, 'Grid plus subgrid changed how I design cards.'],
  ['c-11', 'p-07', U.tamar, 'השאלה אחת בכל פעם היא הטריק. אחרת הוא פשוט מנחש.'],
  ['c-12', 'p-07', U.jonas, 'I add: "ask about accessibility needs" as a required question.'],
  ['c-13', 'p-08', U.noam, 'כל הכבוד! איזו פלטפורמה בחרת לפריסה?'],
  ['c-14', 'p-08', U.itai, 'ההרגשה הראשונה של לינק חי היא מיוחדת. מזל טוב!'],
  ['c-15', 'p-09', U.maya, 'Fractions are the final boss of recipe apps.'],
  ['c-16', 'p-10', U.hila, 'שימושי מאוד, תודה ששיתפת.'],
  ['c-17', 'p-11', U.itai, 'הפרק על משתני סביבה הציל אותי פעם.'],
  ['c-18', 'p-12', U.omar, 'Plan first, code second. Every time.'],
  ['c-19', 'p-12', U.dana, 'Trying this today. Does "go" have to be a magic word?'],
  ['c-20', 'p-13', U.yael, 'אצלי עוזר לצרף את טבלת הריווחים של מערכת העיצוב.'],
  ['c-21', 'p-14', U.omar, 'The countdown example is exactly what I needed too.'],
  ['c-22', 'p-15', U.priya, 'Asking for the lock is smart. I never think of that.'],
  ['c-23', 'p-15', U.ben, 'Add "and tell me how long it will take on 10 million rows".'],
  ['c-24', 'p-16', U.ben, 'Never gonna give up on the build.'],
  ['c-25', 'p-17', U.jonas, 'git stash is also a good friend before a refactor.'],
  ['c-26', 'p-18', U.tamar, 'כיתה ז׳ זה הקהל הכי קשוח שיש. אם הם מבינים, הכול טוב.'],
  ['c-27', 'p-18', U.yael, 'מצוין לתיעוד. אולי גם להוסיף "מה השתנה מאז הגרסה הקודמת"?'],
  ['c-28', 'p-19', U.liam, 'Dev server cold start is the feature I notice most.'],
  ['c-29', 'p-20', U.jonas, `${mention(U.dana)} put the link in an element with overflow-wrap: anywhere. Works on phones too.`],
  ['c-30', 'p-20', U.dana, 'And add a min-width: 0 on the flex child, or it will still push the page.'],
  ['c-31', 'p-21', U.shira, 'איזה כלי השתמשת כדי לבדוק ניגודיות?'],
  ['c-32', 'p-21', U.eli, 'הוספתי את זה לרשימת הבדיקות שלי, תודה.'],
  ['c-33', 'p-22', U.tamar, 'שאלה טיפשית: האם גם כותרות צריכות להיות בסדר עולה? (לא טיפשית, כן.)'],
  ['c-34', 'p-23', U.sofia, 'Better than the cat. Barely.'],
  ['c-35', 'p-24', U.eli, 'תמיד התחלה טובה לשיעור גיט.'],
  ['c-36', 'p-25', U.chen, 'The body that explains why is the part nobody writes. Thank you.'],
  ['c-37', 'p-25', U.maya, 'Saved. Could it also suggest a scope?'],
  [`c-38`, DANA_ALERT_POST, U.liam, 'The bold for changed amounts is brilliant. Does it handle cups to grams?'],
  ['c-39', 'p-27', U.priya, 'One good example beats a page of adjectives. Printing this.'],
  ['c-40', 'p-27', U.dana, 'I do this for every prompt now and the results got way more consistent.'],
  ['c-41', 'p-28', U.itai, 'עשר גרסאות זה בדיוק מה שצריך. האם אפשר לראות גם את הגרסה הראשונה?'],
  ['c-42', 'p-28', U.yael, '"No date" במקום לנחש, זה השינוי הכי חכם פה.'],
  ['c-43', 'p-29', U.liam, 'Eighty lines. I want to be you when I grow up.'],
  ['c-44', 'p-30', U.chen, 'Partial indexes are the most underrated feature in Postgres.'],
  ['c-45', 'p-31', U.dana, 'Starting with the folder map is a great trick.'],
  ['c-46', 'p-31', U.maya, 'It also stops the assistant from inventing files.'],
  ['c-47', 'p-32', U.sofia, 'Asking for design decisions in words is the best use of an assistant.'],
  ['c-48', 'p-33', U.hila, 'כפתור שעובד זה ניצחון. כל יום קטן נחשב.'],
  ['c-49', 'p-35', U.maya, 'Rule 4 should be printed on every monitor.'],
  ['c-50', 'p-35', U.priya, 'I copied the first twenty rules and trimmed the rest. Thanks!'],
  // On the image posts (left out with them when the seed has no blob store). Three comments mention seeded people.
  ['c-51', 'p-37', U.maya, `${mention(U.dana)} this is the table I told you about. Ask for it at the end and the spec stays short.`],
  ['c-52', 'p-37', U.chen, 'The highlighted column is a nice touch.'],
  ['c-53', 'p-38', U.yael, 'איזה יופי, ההערות מעל כל פונקציה עושות סדר.'],
  ['c-54', 'p-39', U.omar, `${mention(U.jonas)} did you test the whole grid with the keyboard only?`],
  ['c-55', 'p-41', U.dana, `Lovely pictures. ${mention(U.hila)}, which one is your favorite?`],
  ['c-56', 'p-42', U.chen, 'Does the animation respect reduced motion?'],
]

export interface SocialRows {
  friendRequests: Insert<typeof friendRequests>[]
  friendships: Insert<typeof friendships>[]
  likes: Insert<typeof likes>[]
  comments: Insert<typeof comments>[]
  notifications: Insert<typeof notifications>[]
}

/**
 * Turns the data above into rows. `postTimes` maps a post id to its `createdAt`; a like or comment never predates its
 * post and never lies in the future.
 */
export function buildSocial(postTimes: ReadonlyMap<string, Date>, now: Date): SocialRows {
  const hoursAgo = (h: number) => new Date(now.getTime() - h * HOUR)
  const after = (post: string, minutes: number) => {
    const base = postTimes.get(post)
    if (!base) throw new Error(`Seed social data refers to unknown post ${post}`)
    return new Date(Math.min(base.getTime() + minutes * MINUTE, now.getTime()))
  }

  const likeRows: Insert<typeof likes>[] = []
  const likeTimes = new Map<string, Date[]>()
  // The reaction follows the like's place in the whole list (image posts included), so it is the same with or without a blob store.
  let place = 0
  for (const [postId, userIds] of Object.entries(SEED_LIKES)) {
    const first = place
    place += userIds.length
    if (!postTimes.has(postId) && IMAGE_POST_IDS.has(postId)) continue // its post has no images to show without a blob store
    const times = userIds.map((_, k) => after(postId, 25 + k * 70))
    likeTimes.set(postId, times)
    userIds.forEach((userId, k) => likeRows.push({ postId, userId, reaction: seedReactionAt(first + k), createdAt: times[k], isSeed: true }))
  }

  const commentRows: Insert<typeof comments>[] = []
  const commentIndex = new Map<string, number>()
  const commentTimes = new Map<string, Date[]>()
  for (const [id, postId, authorId, body] of SEED_COMMENTS) {
    if (!postTimes.has(postId) && IMAGE_POST_IDS.has(postId)) continue
    const k = commentIndex.get(postId) ?? 0
    commentIndex.set(postId, k + 1)
    const createdAt = after(postId, 60 + k * 90)
    commentTimes.set(postId, [...(commentTimes.get(postId) ?? []), createdAt])
    commentRows.push({ id, postId, authorId, body, createdAt, isSeed: true })
  }

  const requestRows: Insert<typeof friendRequests>[] = SEED_REQUESTS.map((r) => ({
    id: r.id,
    fromId: r.fromId,
    toId: r.toId,
    status: r.status,
    createdAt: hoursAgo(r.ago),
    ...(r.respondedAgo !== undefined ? { respondedAt: hoursAgo(r.respondedAgo) } : {}),
    isSeed: true,
  }))

  // A friendship that came from an accepted request dates from the answer; the others are spread over the window.
  const pairKey = (x: string, y: string) => {
    const p = pairOf(x, y)
    return `${p.userA}|${p.userB}`
  }
  const acceptedAgo = new Map(
    SEED_REQUESTS.filter((r) => r.status === 'accepted').map((r) => [pairKey(r.fromId, r.toId), r.respondedAgo ?? r.ago]),
  )
  const friendshipRows: Insert<typeof friendships>[] = SEED_FRIEND_PAIRS.map(([a, b], i) => ({
    ...pairOf(a, b),
    since: hoursAgo(acceptedAgo.get(pairKey(a, b)) ?? 480 - i * 12),
    isSeed: true,
  }))

  // Dana's alerts. Like and comment groups are derived from the rows above, so the actors always match them.
  const latest = (times: Date[] | undefined) => times?.at(-1) ?? now
  const newestFirst = (ids: readonly string[]) => [...ids].reverse()
  const danaCommenters = SEED_COMMENTS.filter(([, postId]) => postId === DANA_ALERT_POST).map(([, , authorId]) => authorId)
  const req = (id: string) => {
    const row = requestRows.find((r) => r.id === id)
    if (!row) throw new Error(`Unknown seed request ${id}`)
    return row
  }
  // Dana's other posts (p-09, p-14) have likes and comments too: already-read alerts, so nothing new shows as unread.
  const readAlerts = SEED_POSTS.filter((p) => p.authorId === DEMO_USER_ID && p.id !== DANA_ALERT_POST).flatMap((p, i) =>
    (['like', 'comment'] as const).flatMap((type) => {
      const actors = type === 'like' ? (SEED_LIKES[p.id] ?? []) : SEED_COMMENTS.filter(([, postId]) => postId === p.id).map(([, , authorId]) => authorId)
      if (actors.length === 0) return []
      const times = (type === 'like' ? likeTimes : commentTimes).get(p.id) ?? []
      const row: Insert<typeof notifications> = {
        id: `n-dana-${7 + i * 2 + (type === 'like' ? 0 : 1)}`,
        recipientId: DEMO_USER_ID,
        type,
        actorIds: newestFirst(actors),
        postId: p.id,
        groupKey: groupKeyFor(type, p.id),
        createdAt: times[0] ?? now,
        updatedAt: latest(times),
        readAt: new Date(Math.min(latest(times).getTime() + 45 * MINUTE, now.getTime())),
        isSeed: true,
      }
      return [row]
    }),
  )
  // Dana is mentioned in a comment and in a caption (both already read, so her unread count stays what it was).
  const mentionAlerts: Insert<typeof notifications>[] = []
  {
    // On a post without images, so a seed with no blob store still has a mention alert.
    const at = (commentTimes.get('p-20') ?? [])[0] ?? now
    mentionAlerts.push({ id: 'n-dana-m0', recipientId: DEMO_USER_ID, type: 'mention', actorIds: [U.jonas], postId: 'p-20', commentId: 'c-29', createdAt: at, updatedAt: at, readAt: new Date(Math.min(at.getTime() + 30 * MINUTE, now.getTime())), isSeed: true })
  }
  if (postTimes.has('p-37')) {
    const at = (commentTimes.get('p-37') ?? [])[0] ?? now
    mentionAlerts.push({ id: 'n-dana-m1', recipientId: DEMO_USER_ID, type: 'mention', actorIds: [U.maya], postId: 'p-37', commentId: 'c-51', createdAt: at, updatedAt: at, readAt: new Date(Math.min(at.getTime() + 20 * MINUTE, now.getTime())), isSeed: true })
  }
  if (postTimes.has('p-41')) {
    const at = postTimes.get('p-41') ?? now
    mentionAlerts.push({ id: 'n-dana-m2', recipientId: DEMO_USER_ID, type: 'mention', actorIds: [U.hila], postId: 'p-41', createdAt: at, updatedAt: at, readAt: new Date(Math.min(at.getTime() + 40 * MINUTE, now.getTime())), isSeed: true })
  }
  const notificationRows: Insert<typeof notifications>[] = [
    {
      id: 'n-dana-1',
      recipientId: DEMO_USER_ID,
      type: 'friend_request',
      actorIds: [U.itai],
      requestId: 'fr-01',
      createdAt: req('fr-01').createdAt as Date,
      updatedAt: req('fr-01').createdAt as Date,
      isSeed: true,
    },
    {
      id: 'n-dana-2',
      recipientId: DEMO_USER_ID,
      type: 'friend_request',
      actorIds: [U.sofia],
      requestId: 'fr-02',
      createdAt: req('fr-02').createdAt as Date,
      updatedAt: req('fr-02').createdAt as Date,
      isSeed: true,
    },
    {
      id: 'n-dana-3',
      recipientId: DEMO_USER_ID,
      type: 'like',
      actorIds: newestFirst(SEED_LIKES[DANA_ALERT_POST]),
      postId: DANA_ALERT_POST,
      groupKey: groupKeyFor('like', DANA_ALERT_POST),
      createdAt: likeTimes.get(DANA_ALERT_POST)?.[0] ?? now,
      updatedAt: latest(likeTimes.get(DANA_ALERT_POST)),
      isSeed: true,
    },
    {
      id: 'n-dana-4',
      recipientId: DEMO_USER_ID,
      type: 'comment',
      actorIds: newestFirst(danaCommenters),
      postId: DANA_ALERT_POST,
      groupKey: groupKeyFor('comment', DANA_ALERT_POST),
      createdAt: commentTimes.get(DANA_ALERT_POST)?.[0] ?? now,
      updatedAt: latest(commentTimes.get(DANA_ALERT_POST)),
      isSeed: true,
    },
    // Two already-read ones, so the Alerts page shows both states.
    {
      id: 'n-dana-5',
      recipientId: DEMO_USER_ID,
      type: 'friend_accept',
      actorIds: [U.maya],
      requestId: 'fr-06',
      createdAt: req('fr-06').respondedAt as Date,
      updatedAt: req('fr-06').respondedAt as Date,
      readAt: hoursAgo(380),
      isSeed: true,
    },
    {
      id: 'n-dana-6',
      recipientId: DEMO_USER_ID,
      type: 'friend_post',
      actorIds: [U.omar],
      postId: 'p-19',
      createdAt: postTimes.get('p-19') ?? now,
      updatedAt: postTimes.get('p-19') ?? now,
      readAt: after('p-19', 180),
      isSeed: true,
    },
    ...readAlerts,
    ...mentionAlerts,
  ]

  return {
    friendRequests: requestRows,
    friendships: friendshipRows,
    likes: likeRows,
    comments: commentRows,
    notifications: notificationRows,
  }
}
