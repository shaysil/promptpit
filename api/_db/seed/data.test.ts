// Checks on the seed definitions that need no database (the database behavior is in api/_db/seed.db.test.ts).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { charCount, LIMITS } from '../../../shared/domain/limits.ts'
import { isReaction } from '../../../shared/rules/reactions.ts'
import { avatarSources } from '../../../shared/rules/avatar.ts'
import { MEDIA_LIMITS, sniffImage } from '../../../shared/rules/media.ts'
import { displayLength, MENTION_TOKEN_RE, mentionIds } from '../../../shared/rules/mentions.ts'
import { sendMessageSchema } from '../../../shared/chat-api.ts'
import { messageHasContent } from '../../../shared/rules/chat.ts'
import { handleSchema, linkPreviewSchema, newPostInputSchema } from '../../../shared/domain/schemas.ts'
import { buildSeedRows, hasImages, longestSeedContent } from './index.ts'
import { buildMediaRows, SEED_AVATARS, SEED_IMAGE, SEED_MEDIA_FILES, seedObjects } from './media.ts'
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

  it('mix English and Hebrew names, include Dana, and have no GitHub username or admin role', () => {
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
  it('are 46 (40 without images, 6 with), every one a valid input, with every type present', () => {
    expect(SEED_POSTS).toHaveLength(46)
    expect(SEED_POSTS.filter((p) => !hasImages(p))).toHaveLength(40)
    expect(new Set(SEED_POSTS.map((p) => p.id)).size).toBe(SEED_POSTS.length)
    for (const { input } of SEED_POSTS) {
      expect(newPostInputSchema.safeParse(input).success).toBe(true)
      // The schema rewrites nothing in a seed post: stored and validated values agree. A link preview is the
      // server's own (M7.2: the input schema drops a client preview), so it is checked against the preview schema.
      const { preview, ...rest } = input as typeof input & { preview?: unknown }
      expect(newPostInputSchema.parse(input)).toEqual(rest)
      if (preview !== undefined) expect(linkPreviewSchema.parse(preview)).toEqual(preview)
    }
    const types = new Set(SEED_POSTS.map((p) => p.input.type))
    expect([...types].sort()).toEqual(['code', 'image', 'link', 'prompt', 'text', 'video'])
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

  it('has about 70 likes and 56 comments, none on a missing post or by a stranger, and counters that match', () => {
    expect(rows.likes.length).toBeGreaterThanOrEqual(55)
    expect(rows.likes.length).toBeLessThanOrEqual(85)
    expect(rows.comments).toHaveLength(56)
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

  it('gives about a quarter of the likes a reaction other than like, fixed by index, with at least 3 kinds (UX-spec §9.3)', () => {
    const other = rows.likes.filter((l) => l.reaction !== undefined && l.reaction !== 'like')
    expect(other.length).toBeGreaterThanOrEqual(rows.likes.length * 0.18)
    expect(other.length).toBeLessThanOrEqual(rows.likes.length * 0.32)
    expect(new Set(other.map((l) => l.reaction)).size).toBeGreaterThanOrEqual(3)
    for (const l of other) expect(isReaction(l.reaction)).toBe(true)
    // deterministic: the same rows on another run, and the same reaction for a like with or without the image posts
    const again = buildSeedRows(new Date(NOW.getTime() + 3_600_000))
    const at = (r: typeof rows) => new Map(r.likes.map((l) => [`${l.postId}|${l.userId}`, l.reaction ?? 'like']))
    expect(at(again)).toEqual(at(rows))
    const full = at(rows)
    for (const [k, reaction] of at(buildSeedRows(NOW, false))) expect(full.get(k)).toBe(reaction)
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

  it('gives Dana 5 friends, 2 incoming and 1 outgoing pending request, and 5 unread alerts (4, and the mention in a chat group)', () => {
    const danaFriends = rows.friendships.filter((f) => f.userA === DEMO_USER_ID || f.userB === DEMO_USER_ID)
    expect(danaFriends).toHaveLength(5)
    const pending = rows.friendRequests.filter((r) => r.status === 'pending')
    expect(pending.filter((r) => r.toId === DEMO_USER_ID)).toHaveLength(2)
    expect(pending.filter((r) => r.fromId === DEMO_USER_ID)).toHaveLength(1)
    const unread = rows.notifications.filter((n) => n.recipientId === DEMO_USER_ID && n.readAt === undefined)
    expect(unread).toHaveLength(5)
    expect(unread.filter((n) => n.messageId == null)).toHaveLength(4)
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
  it('is 4 friends (2 English, 2 Hebrew) and one requester, none of them Dana, all seed people', () => {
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

const MEDIA_DIR = new URL('./media/', import.meta.url)
const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(name, MEDIA_DIR)))

describe('the seed images', () => {
  it('are committed files that match the manifest: size, SHA-256, type, dimensions and thumbnail', () => {
    expect(SEED_MEDIA_FILES.length).toBe(Object.keys(SEED_IMAGE).length)
    for (const f of SEED_MEDIA_FILES) {
      const body = bytesOf(f.file)
      expect(body.length, f.id).toBe(f.bytes)
      expect(createHash('sha256').update(body).digest('hex'), f.id).toBe(f.sha256)
      const sniffed = sniffImage(body.slice(0, MEDIA_LIMITS.headBytes))
      expect(sniffed?.format, f.id).toBe(f.mime === 'image/gif' ? 'gif' : 'webp')
      expect([sniffed?.width, sniffed?.height], f.id).toEqual([f.width, f.height])
      expect(Math.max(f.width, f.height), f.id).toBeLessThanOrEqual(MEDIA_LIMITS.maxSide)
      const thumb = bytesOf(f.thumbFile)
      expect(thumb.length, f.id).toBe(f.thumbBytes)
      const t = sniffImage(thumb.slice(0, MEDIA_LIMITS.headBytes))
      expect(t?.format, f.id).toBe('webp')
      expect(t!.width, f.id).toBeLessThanOrEqual(480)
      expect(f.file.endsWith('.webp') || f.file.endsWith('.gif')).toBe(true)
      expect(f.thumbFile).toBe(`thumbs/${f.id}.webp`)
    }
  })

  it('weigh at most 400 KB in all, thumbnails included, and each one is within the upload limits', () => {
    const total = SEED_MEDIA_FILES.reduce((sum, f) => sum + f.bytes + f.thumbBytes, 0)
    expect(total).toBeLessThanOrEqual(400 * 1024)
    for (const f of SEED_MEDIA_FILES) expect(f.bytes, f.id).toBeLessThanOrEqual(f.mime === 'image/gif' ? MEDIA_LIMITS.gifMaxBytes : MEDIA_LIMITS.webpMaxBytes)
  })

  it('make the mix the IM-spec names: 2 output screenshots, 2 app screenshots, a 3-photo post, 1 animated GIF and 3 avatars', () => {
    const imagePosts = SEED_POSTS.filter(hasImages)
    expect(imagePosts).toHaveLength(6)
    const count = (type: string, images?: number) => imagePosts.filter((p) => p.input.type === type && (images === undefined || (p.input as { images?: unknown[] }).images?.length === images)).length
    expect(count('prompt', 1)).toBe(2)
    expect(count('link', 1)).toBe(2)
    expect(count('image', 3)).toBe(1)
    const gif = SEED_MEDIA_FILES.filter((f) => f.mime === 'image/gif')
    expect(gif.map((f) => f.id)).toEqual([SEED_IMAGE.gifChart])
    expect(imagePosts.some((p) => 'images' in p.input && p.input.images?.some((i) => i.mediaId === SEED_IMAGE.gifChart))).toBe(true)
    const avatars = SEED_MEDIA_FILES.filter((f) => Object.values(SEED_AVATARS).includes(f.id))
    expect(avatars).toHaveLength(3)
    for (const a of avatars) expect([a.width, a.height, a.mime]).toEqual([MEDIA_LIMITS.avatarSide, MEDIA_LIMITS.avatarSide, 'image/webp'])
  })

  it('animate the GIF (more than one frame)', () => {
    const body = bytesOf('seed-gif-chart.gif')
    // Each frame starts with a Graphic Control Extension: 21 F9 04.
    let frames = 0
    for (let i = 0; i < body.length - 2; i++) if (body[i] === 0x21 && body[i + 1] === 0xf9 && body[i + 2] === 0x04) frames += 1
    expect(frames).toBeGreaterThan(1)
  })

  it('give every post image a description, in the language of its post, and use every file exactly once', () => {
    const hebrew = (s = '') => /[֐-׿]/.test(s)
    const used: string[] = []
    for (const post of SEED_POSTS.filter(hasImages)) {
      for (const image of (post.input as { images: { mediaId: string; alt?: string }[] }).images) {
        used.push(image.mediaId)
        expect(image.alt, image.mediaId).toBeTruthy()
        expect(charCount(image.alt!)).toBeLessThanOrEqual(MEDIA_LIMITS.altMax)
        expect(hebrew(image.alt), image.mediaId).toBe(hebrew(post.input.caption))
      }
    }
    used.push(...Object.values(SEED_AVATARS))
    expect([...used].sort()).toEqual(SEED_MEDIA_FILES.map((f) => f.id).sort())
  })

  it('build one ready, attached, seed media row per file, owned by the post author or the avatar person', () => {
    const rows = buildSeedRows(NOW)
    expect(rows.media).toHaveLength(SEED_MEDIA_FILES.length)
    expect(rows.postImages).toHaveLength(8)
    const author = new Map(SEED_POSTS.map((p) => [p.id, p.authorId]))
    for (const m of rows.media) {
      expect([m.isSeed, m.status, m.thumb]).toEqual([true, 'ready', 'ready'])
      expect(m.attachedAt).toBeInstanceOf(Date)
      expect((m.attachedAt as Date).getTime()).toBeLessThanOrEqual(NOW.getTime())
    }
    for (const pi of rows.postImages) expect(rows.media.find((m) => m.id === pi.mediaId)?.ownerId).toBe(author.get(pi.postId))
    for (const [userId, mediaId] of Object.entries(SEED_AVATARS)) {
      expect(rows.media.find((m) => m.id === mediaId)).toMatchObject({ ownerId: userId, kind: 'avatar' })
      expect(rows.profiles.find((p) => p.userId === userId)?.avatarMediaId).toBe(mediaId)
    }
  })

  it('leave out every image row, image post and avatar, and their likes, comments and alerts, with withMedia false', () => {
    const rows = buildSeedRows(NOW, false)
    expect(rows.media).toEqual([])
    expect(rows.postImages).toEqual([])
    expect(rows.posts).toHaveLength(SEED_POSTS.filter((p) => !hasImages(p)).length)
    expect(rows.profiles.every((p) => p.avatarMediaId === undefined)).toBe(true)
    const ids = new Set(rows.posts.map((p) => p.id))
    expect(rows.comments).toHaveLength(50)
    for (const row of [...rows.comments, ...rows.likes, ...rows.notifications.filter((n) => n.postId)]) expect(ids.has(row.postId as string)).toBe(true)
    expect(rows.mentions.every((m) => m.sourceType !== 'post' || ids.has(m.sourceId))).toBe(true)
  })

  it('list the original and the thumbnail of each image for the blob store, and refuse a wrong post list', () => {
    const objects = seedObjects(SEED_MEDIA_FILES.map((f) => f.id))
    expect(objects.map((o) => o.key).sort()).toEqual(SEED_MEDIA_FILES.flatMap((f) => [`media/${f.id}`, `thumbs/${f.id}.webp`]).sort())
    expect(objects.find((o) => o.key === 'thumbs/seed-gif-chart.webp')?.contentType).toBe('image/webp')
    expect(objects.find((o) => o.key === 'media/seed-gif-chart')?.contentType).toBe('image/gif')
    expect(seedObjects([])).toEqual([])
    // A file no post and no avatar uses is a mistake in the seed data.
    expect(() => buildMediaRows(SEED_POSTS.filter((p) => !hasImages(p)), new Map(), NOW)).toThrow(/used by no post/)
  })

  it('give the three avatar people an /api/data/media avatar before their GitHub one and initials', () => {
    for (const [userId, mediaId] of Object.entries(SEED_AVATARS)) {
      expect(SEED_USERS.some((p) => p.id === userId)).toBe(true)
      expect(avatarSources({ avatarMediaId: mediaId })).toEqual({ src: `/api/data/media/${mediaId}` })
      expect(avatarSources({ avatarMediaId: mediaId, githubUsername: 'octocat' }).fallbackSrc).toMatch(/github\.com\/octocat/)
    }
  })
})

describe('the seed mentions', () => {
  const texts = () => [
    ...SEED_POSTS.map((p) => ({ where: `post ${p.id}`, authorId: p.authorId, text: p.input.caption ?? '', limit: 'caption' as const })),
    ...SEED_COMMENTS.map(([id, , authorId, body]) => ({ where: `comment ${id}`, authorId, text: body, limit: 'comment' as const })),
  ]
  const people = new Map(SEED_USERS.map((p) => [p.id, p.handle]))

  it('are tokens of seeded people only, in valid token form, and name Dana and others', () => {
    const tokens = texts().flatMap((t) => mentionIds(t.text).map((id) => ({ ...t, id })))
    expect(tokens.length).toBeGreaterThanOrEqual(6)
    for (const t of tokens) {
      expect(people.has(t.id), `${t.where} mentions ${t.id}`).toBe(true)
      expect(t.id, t.where).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    }
    expect(tokens.some((t) => t.id === DEMO_USER_ID)).toBe(true)
    expect(new Set(tokens.map((t) => t.id)).size).toBeGreaterThanOrEqual(4)
    // No text has an angle-bracket mention that did not parse (a typo would show as raw text).
    for (const t of texts()) expect((t.text.match(/<@/g) ?? []).length, t.where).toBe([...t.text.matchAll(MENTION_TOKEN_RE)].length)
  })

  it('keep every text within its limit once the tokens show as @handle, and never mention the author themself', () => {
    const handleOf = (id: string) => people.get(id)
    for (const t of texts()) {
      expect(displayLength(t.text, handleOf), t.where).toBeLessThanOrEqual(t.limit === 'caption' ? LIMITS.caption : LIMITS.comment)
      expect(mentionIds(t.text), t.where).not.toContain(t.authorId)
      expect(mentionIds(t.text).length, t.where).toBeLessThanOrEqual(10)
    }
  })

  it('give every seed person an id that is a mention token id (26 Crockford characters)', () => {
    for (const p of SEED_USERS) expect(p.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })
})

describe('the seed chats (RC.21)', () => {
  const rows = buildSeedRows(NOW)
  const SEED_IDS = new Set(SEED_USERS.map((u) => u.id))

  it('are 3 direct chats and a group of 5, between seed people and the demo student', () => {
    expect(rows.conversations.filter((c) => c.kind === 'direct')).toHaveLength(3)
    expect(rows.conversations.filter((c) => c.kind === 'group')).toHaveLength(1)
    const group = rows.conversations.find((c) => c.kind === 'group')
    expect(rows.conversationMembers.filter((m) => m.conversationId === group?.id)).toHaveLength(5)
    expect(rows.conversationMembers.every((m) => SEED_IDS.has(m.userId) && m.isSeed === true)).toBe(true)
    expect(rows.conversationMembers.some((m) => m.userId === DEMO_USER_ID)).toBe(true)
    expect(rows.conversations.every((c) => c.isSeed === true)).toBe(true)
  })

  it('use ids that are unique, 26 Crockford characters, and older than any id made now (messages keep their time order)', () => {
    for (const list of [rows.conversations, rows.conversationMembers, rows.messages]) {
      const ids = list.map((r) => r.id as string)
      expect(new Set(ids).size).toBe(ids.length)
      for (const id of ids) expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    }
    // The seed ids start `00` and a ULID made now starts `01` (the second character decides), so a new message sorts after every seed one.
    for (const m of rows.messages) expect((m.id as string) < '01').toBe(true)
  })

  it('leave Dana with unread messages in three conversations, and nothing unread for the others', () => {
    const unreadOf = (userId: string) =>
      rows.conversationMembers
        .filter((m) => m.userId === userId)
        .map((seat) => rows.messages.filter((m) => m.conversationId === seat.conversationId && m.authorId !== userId && m.system == null && (seat.lastReadMessageId == null || (m.id as string) > seat.lastReadMessageId)).length)
    expect(unreadOf(DEMO_USER_ID).filter((n) => n > 0)).toHaveLength(3)
    for (const id of SEED_IDS) if (id !== DEMO_USER_ID) expect(unreadOf(id).every((n) => n === 0), id).toBe(true)
  })

  it('hold one code block, one shared post (an existing post without images) and one mention of Dana', () => {
    expect(rows.messages.filter((m) => m.codeText != null)).toHaveLength(1)
    const shared = rows.messages.filter((m) => m.sharedPostId != null)
    expect(shared).toHaveLength(1)
    const post = SEED_POSTS.find((p) => p.id === shared[0].sharedPostId)
    expect(post && !hasImages(post)).toBe(true)
    const mentioned = rows.mentions.filter((m) => m.sourceType === 'message')
    expect(mentioned).toHaveLength(1)
    expect(mentioned[0].userId).toBe(DEMO_USER_ID)
    const alerts = rows.notifications.filter((n) => n.messageId != null)
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({ recipientId: DEMO_USER_ID, type: 'mention', messageId: mentioned[0].sourceId, isSeed: true })
    expect(alerts[0].readAt).toBeUndefined()
  })

  it('pass the server\'s own send rules: every message is what sendMessageSchema takes, and holds something', () => {
    for (const m of rows.messages.filter((m) => m.system == null)) {
      const input = {
        clientId: m.clientId,
        ...(m.body != null ? { body: m.body } : {}),
        ...(m.codeText != null ? { code: { text: m.codeText, ...(m.codeLabel ? { label: m.codeLabel } : {}) } } : {}),
        ...(m.sharedPostId != null ? { sharedPostId: m.sharedPostId } : {}),
      }
      const parsed = sendMessageSchema.safeParse(input)
      expect(parsed.success, m.id as string).toBe(true)
      expect(messageHasContent(input), m.id as string).toBe(true)
    }
    const systems = rows.messages.filter((m) => m.system != null)
    expect(systems).toHaveLength(1)
    expect(systems[0].authorId).toBeNull()
    expect([systems[0].body, systems[0].codeText, systems[0].sharedPostId]).toEqual([undefined, undefined, undefined])
  })

  it('give the same rows (ids and values) for any `now`, except the times', () => {
    const later = buildSeedRows(new Date(NOW.getTime() + 86_400_000))
    expect(later.messages.map((m) => m.id)).toEqual(rows.messages.map((m) => m.id))
    expect(later.conversationMembers.map((m) => m.lastReadMessageId)).toEqual(rows.conversationMembers.map((m) => m.lastReadMessageId))
  })
})

describe('the seed market (MK.16)', () => {
  const rows = buildSeedRows(NOW)
  const hebrew = (s = '') => /[֐-׿]/.test(s)
  const authorOf = new Map(SEED_POSTS.map((p) => [p.id, p.authorId]))

  it('lists 11 posts: 3 new Code posts, 1 template repository, and prompt and project posts with Hebrew and English titles and tags', () => {
    expect(rows.listings).toHaveLength(11)
    const types = rows.listings.map((l) => SEED_POSTS.find((p) => p.id === l.postId)?.input.type)
    expect(types.filter((t) => t === 'code')).toHaveLength(3)
    expect(rows.listings.filter((l) => l.category === 'templates')).toHaveLength(1)
    expect(rows.listings.filter((l) => l.isTemplate)).toHaveLength(1)
    expect(rows.listings.find((l) => l.isTemplate)?.postId).toBe('p-46')
    expect(rows.listings.some((l) => hebrew(l.title))).toBe(true)
    expect(rows.listings.some((l) => !hebrew(l.title))).toBe(true)
    expect(rows.listings.some((l) => l.tags?.some((t) => hebrew(t)))).toBe(true)
    expect(rows.listings.every((l) => l.isSeed === true)).toBe(true)
  })

  it('has valid code posts (code kept as written: tabs, a Hebrew comment, a trailing newline) and a template post that names its repo', () => {
    const codes = SEED_POSTS.flatMap((p) => (p.input.type === 'code' ? [p.input] : []))
    expect(codes).toHaveLength(3)
    expect(codes.some((c) => c.code.includes('\t'))).toBe(true)
    expect(codes.some((c) => hebrew(c.code))).toBe(true)
    expect(codes.every((c) => c.code.endsWith('\n') && charCount(c.code) <= LIMITS.code)).toBe(true)
    const template = SEED_POSTS.find((p) => p.id === 'p-46')?.input
    expect(template).toMatchObject({ type: 'link', url: 'https://github.com/actions/typescript-action', repo: { owner: 'actions', name: 'typescript-action' } })
  })

  it('has counters that equal the rows, no action by the author, and every action after the listing and before now', () => {
    const listedAt = new Map(rows.listings.map((l) => [l.postId, (l.listedAt as Date).getTime()]))
    for (const l of rows.listings) {
      const of = <T extends { postId: string }>(table: T[]) => table.filter((r) => r.postId === l.postId)
      expect(l.saveCount, l.postId).toBe(of(rows.listingSaves).length)
      expect(l.usedCount, l.postId).toBe(of(rows.listingUses).length)
      expect(l.ratingCount, l.postId).toBe(of(rows.listingRatings).length)
      expect(l.ratingSum, l.postId).toBe(of(rows.listingRatings).reduce((sum, r) => sum + r.stars, 0))
    }
    const all = [
      ...rows.listingSaves.map((r) => ({ ...r, at: r.createdAt as Date })),
      ...rows.listingRatings.map((r) => ({ ...r, at: r.createdAt as Date })),
      ...rows.listingUses.map((r) => ({ ...r, at: r.firstAt as Date })),
    ]
    for (const r of all) {
      expect(r.userId, r.postId).not.toBe(authorOf.get(r.postId))
      expect(r.at.getTime()).toBeGreaterThanOrEqual(listedAt.get(r.postId) as number)
      expect(r.at.getTime()).toBeLessThanOrEqual(NOW.getTime())
      expect(r.isSeed).toBe(true)
    }
    // One row for each person and listing.
    for (const table of [rows.listingSaves, rows.listingRatings, rows.listingUses]) {
      expect(new Set(table.map((r) => `${r.postId}|${r.userId}`)).size).toBe(table.length)
    }
  })

  it('has listings with 2 ratings (they show "New"), one with at least 5, one with none, and reviews in both languages', () => {
    expect(rows.listings.filter((l) => l.ratingCount === 2).length).toBeGreaterThanOrEqual(1)
    expect(rows.listings.some((l) => (l.ratingCount ?? 0) >= 5)).toBe(true)
    expect(rows.listings.some((l) => l.ratingCount === 0)).toBe(true)
    const reviews = rows.listingRatings.flatMap((r) => (r.review ? [r.review] : []))
    expect(reviews.some(hebrew)).toBe(true)
    expect(reviews.some((r) => !hebrew(r))).toBe(true)
    expect(rows.listingRatings.some((r) => !r.review)).toBe(true)
    for (const r of rows.listingRatings) expect([1, 2, 3, 4, 5]).toContain(r.stars)
  })

  it('spreads the saves over the last 30 days, so Popular in the market has something to show', () => {
    const recent = rows.listingSaves.filter((s) => (s.createdAt as Date).getTime() > NOW.getTime() - 30 * DAY)
    expect(recent).toHaveLength(rows.listingSaves.length)
    expect(new Set(recent.map((s) => s.postId)).size).toBeGreaterThanOrEqual(3)
  })

  it('leaves out nothing without images: no listed post has images, so a seed with no blob store has all 11', () => {
    expect(buildSeedRows(NOW, false).listings).toHaveLength(11)
  })

  it('gives Dana only read alerts about her listing', () => {
    const mine = rows.notifications.filter((n) => n.type === 'listing_saved' || n.type === 'listing_reviewed')
    expect(mine.map((n) => n.type).sort()).toEqual(['listing_reviewed', 'listing_saved'])
    expect(mine.every((n) => n.recipientId === DEMO_USER_ID && n.readAt !== undefined && n.postId === 'p-14')).toBe(true)
    const saved = mine.find((n) => n.type === 'listing_saved')
    expect([...(saved?.actorIds ?? [])].sort()).toEqual(rows.listingSaves.filter((s) => s.postId === 'p-14').map((s) => s.userId).sort())
  })
})
