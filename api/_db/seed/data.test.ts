// Checks on the seed definitions that need no database (the database behavior is in api/_db/seed.db.test.ts).
import { describe, expect, it } from 'vitest'
import { charCount } from '../../../shared/domain/limits.ts'
import { handleSchema, linkPreviewSchema, newPostInputSchema } from '../../../shared/domain/schemas.ts'
import { buildSeedRows, longestSeedContent } from './index.ts'
import { DANA_ALERT_POST, SEED_POSTS, longPrompt, longUrl } from './posts.ts'
import { SEED_REPOS } from './repos.ts'
import { SEED_COMMENTS, SEED_LIKES } from './social.ts'
import { DEMO_USER_ID, SEED_USERS } from './users.ts'
import { WELCOME_PACKAGE } from './welcome.ts'

const NOW = new Date('2026-12-07T12:00:00.000Z')
const DAY = 86_400_000

describe('SEED_REPOS', () => {
  it('has at least 2 pages, 1 homepage, 1 none and 1 frame-blocked, each with a recorded note', () => {
    const count = (e: string) => SEED_REPOS.filter((r) => r.expect === e).length
    expect(count('pages')).toBeGreaterThanOrEqual(2)
    expect(count('homepage')).toBeGreaterThanOrEqual(1)
    expect(count('none')).toBeGreaterThanOrEqual(1)
    expect(count('frame-blocked')).toBeGreaterThanOrEqual(1)
    for (const repo of SEED_REPOS) expect(repo.note).toMatch(/2026-12-07/)
  })

  it('has a canonical RepoRef with a snapshot for each, and a live url exactly when one is expected', () => {
    for (const { owner, name, expect: kind, ref } of SEED_REPOS) {
      expect(ref).toMatchObject({ owner, name, url: `https://github.com/${owner}/${name}` })
      expect(ref.snapshot?.stars).toBeGreaterThan(0)
      expect(ref.liveUrl !== undefined).toBe(kind !== 'none')
      if (kind === 'pages') expect(ref.liveUrlSource).toBe('pages')
      if (kind === 'homepage' || kind === 'frame-blocked') expect(ref.liveUrlSource).toBe('homepage')
    }
  })

  it('stores every homepage live URL as https, as the server resolves it (FIX.SWEEP, SPEC §6.5.2)', () => {
    const homepages = SEED_REPOS.filter((r) => r.ref.liveUrlSource === 'homepage')
    expect(homepages.length).toBeGreaterThanOrEqual(1)
    for (const { ref } of homepages) expect(new URL(ref.liveUrl!).protocol).toBe('https:')
  })
})

describe('the seed people', () => {
  it('are 16, with unique ids, handles and emails, and handles that satisfy handleSchema', () => {
    const rows = buildSeedRows(NOW)
    expect(SEED_USERS).toHaveLength(16)
    expect(new Set(SEED_USERS.map((p) => p.id)).size).toBe(16)
    expect(new Set(rows.users.map((u) => u.email)).size).toBe(16)
    for (const p of SEED_USERS) expect(handleSchema.parse(p.handle)).toBe(p.handle)
    expect(rows.users.every((u) => u.email.endsWith('@seed.promptpit.invalid'))).toBe(true)
  })

  it('mix English and Hebrew names, include u-dana, and have no GitHub username or admin role', () => {
    expect(SEED_USERS.filter((p) => p.locale === 'he').length).toBeGreaterThanOrEqual(5)
    expect(SEED_USERS.filter((p) => p.locale === 'en').length).toBeGreaterThanOrEqual(5)
    for (const p of SEED_USERS) expect(/[֐-׿]/.test(p.name)).toBe(p.locale === 'he')
    expect(SEED_USERS.find((p) => p.id === DEMO_USER_ID)).toMatchObject({ name: 'Dana Levi', locale: 'en' })
    const rows = buildSeedRows(NOW)
    expect(rows.profiles.every((p) => p.githubUsername === undefined && p.isSeed === true)).toBe(true)
    expect(rows.users.every((u) => u.role === undefined)).toBe(true)
  })
})

describe('the seed posts', () => {
  it('are about 36, every one a valid input, with no image post and every other type present', () => {
    expect(SEED_POSTS.length).toBeGreaterThanOrEqual(34)
    expect(SEED_POSTS.length).toBeLessThanOrEqual(38)
    expect(new Set(SEED_POSTS.map((p) => p.id)).size).toBe(SEED_POSTS.length)
    for (const { input } of SEED_POSTS) {
      expect(input.type).not.toBe('image')
      expect(newPostInputSchema.safeParse(input).success).toBe(true)
      // The schema rewrites nothing in a seed post: stored and validated values agree. A link preview is the
      // server's own (M7.2: the input schema drops a client preview), so it is checked against the preview schema.
      const { preview, ...rest } = input as typeof input & { preview?: unknown }
      expect(newPostInputSchema.parse(input)).toEqual(rest)
      if (preview !== undefined) expect(linkPreviewSchema.parse(preview)).toEqual(preview)
    }
    const types = new Set(SEED_POSTS.map((p) => p.input.type))
    expect([...types].sort()).toEqual(['link', 'prompt', 'text', 'video'])
    const sources = new Set(SEED_POSTS.flatMap((p) => (p.input.type === 'video' ? [p.input.video.source] : [])))
    expect([...sources].sort()).toEqual(['vimeo', 'youtube'])
  })

  it('cover both languages, including a Hebrew caption over an English prompt', () => {
    const hebrew = (s = '') => /[֐-׿]/.test(s)
    expect(SEED_POSTS.some((p) => hebrew(p.input.caption))).toBe(true)
    expect(SEED_POSTS.some((p) => p.input.caption && !hebrew(p.input.caption))).toBe(true)
    expect(SEED_POSTS.some((p) => p.input.type === 'prompt' && hebrew(p.input.caption) && !hebrew(p.input.prompt))).toBe(true)
  })

  it('include a 6,000-character prompt and a 300-character unbroken URL', () => {
    expect(charCount(longPrompt())).toBe(6000)
    expect(longUrl()).toHaveLength(300)
    expect(longUrl()).not.toMatch(/\s/)
    expect(longestSeedContent()).toEqual({ promptChars: 6000, urlChars: 300 })
  })

  it('include prompt and link posts with a RepoRef snapshot', () => {
    const withRepo = SEED_POSTS.flatMap((p) => ((p.input.type === 'prompt' || p.input.type === 'link') && p.input.repo ? [p.input] : []))
    expect(withRepo.some((i) => i.type === 'prompt')).toBe(true)
    expect(withRepo.some((i) => i.type === 'link')).toBe(true)
    expect(withRepo.every((i) => i.repo?.snapshot !== undefined)).toBe(true)
  })

  it('are spread over the 21 days before now, oldest first', () => {
    const rows = buildSeedRows(NOW)
    const times = rows.posts.map((p) => (p.createdAt as Date).getTime())
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(new Set(times).size).toBe(times.length)
    expect(Math.min(...times)).toBeGreaterThan(NOW.getTime() - 21 * DAY)
    expect(Math.max(...times)).toBeLessThan(NOW.getTime())
    expect(NOW.getTime() - Math.min(...times)).toBeGreaterThan(19 * DAY)
  })
})

describe('the seed social graph', () => {
  const rows = buildSeedRows(NOW)

  it('has about 60 likes and 50 comments, none on a missing post or by a stranger, and counters that match', () => {
    expect(rows.likes.length).toBeGreaterThanOrEqual(55)
    expect(rows.likes.length).toBeLessThanOrEqual(75)
    expect(rows.comments).toHaveLength(50)
    const postIds = new Set(SEED_POSTS.map((p) => p.id))
    const people = new Set(SEED_USERS.map((p) => p.id))
    for (const [postId, likers] of Object.entries(SEED_LIKES)) {
      expect(postIds.has(postId)).toBe(true)
      expect(new Set(likers).size).toBe(likers.length)
      for (const id of likers) expect(people.has(id)).toBe(true)
      // nobody likes their own post
      expect(likers).not.toContain(SEED_POSTS.find((p) => p.id === postId)?.authorId)
    }
    for (const [, postId, authorId] of SEED_COMMENTS) {
      expect(postIds.has(postId)).toBe(true)
      expect(people.has(authorId)).toBe(true)
    }
    for (const post of rows.posts) {
      expect(post.likeCount).toBe(rows.likes.filter((l) => l.postId === post.id).length)
      expect(post.commentCount).toBe(rows.comments.filter((c) => c.postId === post.id).length)
    }
  })

  it('never has a like or comment before its post, or in the future', () => {
    const created = new Map(rows.posts.map((p) => [p.id, (p.createdAt as Date).getTime()]))
    for (const l of rows.likes) {
      expect((l.createdAt as Date).getTime()).toBeGreaterThan(created.get(l.postId) as number)
      expect((l.createdAt as Date).getTime()).toBeLessThanOrEqual(NOW.getTime())
    }
    for (const c of rows.comments) {
      expect((c.createdAt as Date).getTime()).toBeGreaterThan(created.get(c.postId) as number)
      expect((c.createdAt as Date).getTime()).toBeLessThanOrEqual(NOW.getTime())
    }
  })

  it('gives Dana 5 friends, 2 incoming and 1 outgoing pending request, and 4 unread alerts', () => {
    const danaFriends = rows.friendships.filter((f) => f.userA === DEMO_USER_ID || f.userB === DEMO_USER_ID)
    expect(danaFriends).toHaveLength(5)
    const pending = rows.friendRequests.filter((r) => r.status === 'pending')
    expect(pending.filter((r) => r.toId === DEMO_USER_ID)).toHaveLength(2)
    expect(pending.filter((r) => r.fromId === DEMO_USER_ID)).toHaveLength(1)
    const unread = rows.notifications.filter((n) => n.recipientId === DEMO_USER_ID && n.readAt === undefined)
    expect(unread).toHaveLength(4)
    expect(rows.notifications.some((n) => n.recipientId === DEMO_USER_ID && n.readAt !== undefined)).toBe(true)
  })

  it('stores every friendship smaller id first and every row as seed content', () => {
    for (const f of rows.friendships) expect(f.userA < f.userB).toBe(true)
    for (const list of [rows.profiles, rows.posts, rows.comments, rows.likes, rows.friendRequests, rows.friendships, rows.notifications]) {
      expect(list.every((r) => r.isSeed === true)).toBe(true)
    }
  })

  it("derives Dana's like and comment alerts from the rows (same actors, newest first)", () => {
    const alerts = rows.notifications.filter((n) => n.type === 'like' || n.type === 'comment')
    expect(alerts.length).toBeGreaterThanOrEqual(2)
    for (const n of alerts) {
      const postId = n.postId as string
      expect(n.groupKey).toBe(`${n.type}:${postId}`)
      const actors = n.type === 'like' ? rows.likes.filter((l) => l.postId === postId).map((l) => l.userId) : rows.comments.filter((c) => c.postId === postId).map((c) => c.authorId)
      expect(n.actorIds).toEqual(actors.reverse())
    }
  })

  it("gives every like and comment on Dana's posts an alert, and only the newest post's alerts are unread", () => {
    const danaPosts = rows.posts.filter((p) => p.authorId === DEMO_USER_ID).map((p) => p.id)
    expect(danaPosts.length).toBeGreaterThanOrEqual(3)
    for (const type of ['like', 'comment'] as const) {
      const source = type === 'like' ? rows.likes : rows.comments
      for (const postId of danaPosts) {
        const hasRows = source.some((r) => r.postId === postId)
        const alert = rows.notifications.find((n) => n.recipientId === DEMO_USER_ID && n.type === type && n.postId === postId)
        expect(alert !== undefined, `${type} alert for ${postId}`).toBe(hasRows)
        if (alert && postId !== DANA_ALERT_POST) expect(alert.readAt).toBeInstanceOf(Date)
        if (alert) expect((alert.readAt as Date | undefined ?? new Date(0)).getTime()).toBeLessThanOrEqual(NOW.getTime())
      }
    }
  })

  it('has no pending friend request between two people who are already friends', () => {
    const friends = new Set(rows.friendships.map((f) => `${f.userA}|${f.userB}`))
    for (const r of rows.friendRequests.filter((r) => r.status === 'pending')) {
      const [a, b] = [r.fromId, r.toId].sort((x, y) => (x < y ? -1 : 1))
      expect(friends.has(`${a}|${b}`), `request ${r.id}`).toBe(false)
    }
  })

  it('creates every person inside the 21 days before now and before any of their content', () => {
    const oldestPost = Math.min(...rows.posts.map((p) => (p.createdAt as Date).getTime()))
    for (const u of rows.users) {
      const joined = (u.createdAt as Date).getTime()
      expect(joined).toBeGreaterThanOrEqual(NOW.getTime() - 21 * DAY)
      expect(joined).toBeLessThanOrEqual(oldestPost)
    }
  })
})

describe('WELCOME_PACKAGE', () => {
  it('is 4 friends (2 English, 2 Hebrew) and one requester, none of them u-dana, all seed people', () => {
    const byId = new Map(SEED_USERS.map((p) => [p.id, p]))
    expect(WELCOME_PACKAGE.friends).toHaveLength(4)
    expect(WELCOME_PACKAGE.friends.filter((id) => byId.get(id)?.locale === 'en')).toHaveLength(2)
    expect(WELCOME_PACKAGE.friends.filter((id) => byId.get(id)?.locale === 'he')).toHaveLength(2)
    expect(byId.has(WELCOME_PACKAGE.requestFrom)).toBe(true)
    const everyone = [...WELCOME_PACKAGE.friends, WELCOME_PACKAGE.requestFrom]
    expect(new Set(everyone).size).toBe(5)
    expect(everyone).not.toContain(DEMO_USER_ID)
  })
})
