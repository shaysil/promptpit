import { describe, expect, it } from 'vitest'
import {
  adminPasswordBodySchema,
  alertPrefsPatchSchema,
  friendRequestInputSchema,
  likeBodySchema,
  type FeedPageWire,
  type LikeResult,
  type LikeState,
  type LikersWire,
  notificationsQueryParamsSchema,
  suggestionsQueryParamsSchema,
  commentInputSchema,
  commentsQueryParamsSchema,
  DATA_ROUTES,
  feedQueryParamsSchema,
  pageQueryParamsSchema,
  PASSWORD_MAX,
  uploadRequestSchema,
  type NotificationWire,
} from './data-api.ts'

describe('data-api', () => {
  it('builds the M2.9 paths and checks their inputs', () => {
    expect(DATA_ROUTES.userByHandle('a/b')).toBe('/api/data/users/by-handle/a%2Fb')
    expect(DATA_ROUTES.userFriendIds('u')).toBe('/api/data/users/u/friend-ids')
    expect(DATA_ROUTES.friendRequestTo('u 1')).toBe('/api/data/friends/requests/to/u%201')
    expect(DATA_ROUTES.friendSuggestions()).toBe('/api/data/friends/suggestions')
    expect(DATA_ROUTES.notifications(5)).toBe('/api/data/notifications?limit=5')
    expect(notificationsQueryParamsSchema.parse({})).toEqual({ limit: 50 })
    expect(notificationsQueryParamsSchema.safeParse({ limit: '101' }).success).toBe(false)
    expect(suggestionsQueryParamsSchema.parse({})).toEqual({ limit: 5 })
    expect(suggestionsQueryParamsSchema.safeParse({ limit: '51' }).success).toBe(false)
    expect(friendRequestInputSchema.safeParse({ toId: 'u', fromId: 'x' }).success).toBe(false)
    expect(alertPrefsPatchSchema.parse({ like: false })).toEqual({ like: false })
    expect(alertPrefsPatchSchema.safeParse({ userId: 'x' }).success).toBe(false)
  })

  it('builds the M2.7 paths under /api/data', () => {
    expect(DATA_ROUTES.me()).toBe('/api/data/me')
    expect(DATA_ROUTES.onboarding()).toBe('/api/data/me/onboarding')
    expect(DATA_ROUTES.adminAccounts()).toBe('/api/data/admin/accounts')
    expect(DATA_ROUTES.adminPassword('01ABC')).toBe('/api/data/admin/accounts/01ABC/password')
    expect(DATA_ROUTES.adminPassword('a/b c')).toBe('/api/data/admin/accounts/a%2Fb%20c/password')
    expect(DATA_ROUTES.adminBlock('a/b c')).toBe('/api/data/admin/accounts/a%2Fb%20c/block')
    expect(DATA_ROUTES.adminUnblock('01ABC')).toBe('/api/data/admin/accounts/01ABC/unblock')
  })

  it('builds the M2.8 paths, encoding ids and leaving out empty query values', () => {
    expect(DATA_ROUTES.feed()).toBe('/api/data/feed')
    expect(DATA_ROUTES.feed({ tab: 'friends', filter: 'prompts', limit: 10, before: 'a_b-c' })).toBe(
      '/api/data/feed?tab=friends&filter=prompts&limit=10&before=a_b-c',
    )
    expect(DATA_ROUTES.userPosts('u 1', { limit: 5 })).toBe('/api/data/users/u%201/posts?limit=5')
    expect(DATA_ROUTES.posts()).toBe('/api/data/posts')
    expect(DATA_ROUTES.post('01A/B')).toBe('/api/data/posts/01A%2FB')
    expect(DATA_ROUTES.postRepo('p')).toBe('/api/data/posts/p/repo')
    expect(DATA_ROUTES.models()).toBe('/api/data/models')
    expect(DATA_ROUTES.postComments('p')).toBe('/api/data/posts/p/comments')
    expect(DATA_ROUTES.postComments('p', 2)).toBe('/api/data/posts/p/comments?latest=2')
    expect(DATA_ROUTES.comment('c')).toBe('/api/data/comments/c')
    expect(DATA_ROUTES.postLike('p')).toBe('/api/data/posts/p/like')
    expect(DATA_ROUTES.postLikers('p')).toBe('/api/data/posts/p/likers')
  })

  it('builds the M6 proxy paths under /api/data, encoding the query', () => {
    expect(DATA_ROUTES.githubRepo('mdn', 'dom-examples')).toBe('/api/data/github/repo?owner=mdn&repo=dom-examples')
    expect(DATA_ROUTES.githubTree('o', 'r', 'main')).toBe('/api/data/github/tree?owner=o&repo=r&ref=main')
    expect(DATA_ROUTES.githubTree('o', 'r', 'feat/x', 'src/a b')).toBe('/api/data/github/tree?owner=o&repo=r&ref=feat%2Fx&path=src%2Fa+b')
    expect(DATA_ROUTES.githubFile('o', 'r', 'main', 'a&b.ts')).toBe('/api/data/github/file?owner=o&repo=r&ref=main&path=a%26b.ts')
    expect(DATA_ROUTES.githubReadme('o', 'r')).toBe('/api/data/github/readme?owner=o&repo=r')
    expect(DATA_ROUTES.embedCheck('https://x.dev/?a=1')).toBe('/api/data/embed-check?url=https%3A%2F%2Fx.dev%2F%3Fa%3D1')
    expect(DATA_ROUTES.linkPreview('https://x.dev/')).toBe('/api/data/link-preview?url=https%3A%2F%2Fx.dev%2F')
  })

  it('parses the feed query: defaults, ranges, digits only, no unknown keys', () => {
    expect(feedQueryParamsSchema.parse({})).toEqual({ tab: 'everyone', filter: 'all', limit: 10 })
    expect(feedQueryParamsSchema.parse({ tab: 'friends', filter: 'projects', limit: '50', before: 'abc' })).toEqual({
      tab: 'friends',
      filter: 'projects',
      limit: 50,
      before: 'abc',
    })
    for (const bad of [{ limit: '0' }, { limit: '51' }, { limit: '1e1' }, { limit: ' 5' }, { limit: '-1' }, { tab: 'x' }, { before: '' }, { before: 'x'.repeat(301) }, { extra: '1' }]) {
      expect(feedQueryParamsSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    }
    expect(pageQueryParamsSchema.parse({ limit: '3' })).toEqual({ limit: 3 })
    expect(commentsQueryParamsSchema.parse({})).toEqual({})
    expect(commentsQueryParamsSchema.parse({ latest: '2' })).toEqual({ latest: 2 })
    expect(commentsQueryParamsSchema.safeParse({ latest: '0' }).success).toBe(false)
  })

  it('the comment body is trimmed, 1 to 2,000 code points, and has no other keys', () => {
    expect(commentInputSchema.parse({ body: '  hi  ' })).toEqual({ body: 'hi' })
    expect(commentInputSchema.safeParse({ body: '😀'.repeat(2000) }).success).toBe(true)
    expect(commentInputSchema.safeParse({ body: '😀'.repeat(2001) }).success).toBe(false)
    expect(commentInputSchema.safeParse({ body: '  ' }).success).toBe(false)
    expect(commentInputSchema.safeParse({ body: 'x', authorId: 'u' }).success).toBe(false)
  })

  it('the admin password body takes 8 to 128 characters and nothing else', () => {
    expect(adminPasswordBodySchema.safeParse({ newPassword: '12345678' }).success).toBe(true)
    expect(adminPasswordBodySchema.safeParse({ newPassword: 'x'.repeat(PASSWORD_MAX) }).success).toBe(true)
    expect(adminPasswordBodySchema.safeParse({ newPassword: '1234567' }).success).toBe(false)
    expect(adminPasswordBodySchema.safeParse({ newPassword: 'x'.repeat(PASSWORD_MAX + 1) }).success).toBe(false)
    expect(adminPasswordBodySchema.safeParse({ newPassword: '12345678', userId: 'x' }).success).toBe(false)
    expect(adminPasswordBodySchema.safeParse({}).success).toBe(false)
  })
})

describe('media wire (IM.9)', () => {
  it('builds the media paths', () => {
    expect(DATA_ROUTES.mediaUploads()).toBe('/api/data/media/uploads')
    expect(DATA_ROUTES.mediaCohort()).toBe('/api/data/media/cohort')
    expect(DATA_ROUTES.mediaComplete('m 1')).toBe('/api/data/media/m%201/complete')
    expect(DATA_ROUTES.media('m1')).toBe('/api/data/media/m1')
    expect(DATA_ROUTES.media('m1', 'thumb')).toBe('/api/data/media/m1?v=thumb')
  })

  it('checks the upload request shape (the limits are checkUpload, on the server)', () => {
    const ok = { kind: 'post', mime: 'image/webp', bytes: 1000, width: 800, height: 600 }
    expect(uploadRequestSchema.parse(ok)).toEqual(ok)
    // A chat image is a kind of its own (RC.8): same caps and quota, read by the members of the conversation.
    expect(uploadRequestSchema.parse({ ...ok, kind: 'message' })).toEqual({ ...ok, kind: 'message' })
    for (const bad of [
      { ...ok, kind: 'banner' },
      { ...ok, mime: 'image/png' },
      { ...ok, mime: 'image/svg+xml' },
      { ...ok, bytes: 0 },
      { ...ok, bytes: 1.5 },
      { ...ok, width: '800' },
      { ...ok, extra: 1 },
    ]) {
      expect(uploadRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('MK.3 additions', () => {
  it('lets the alert prefs patch the two market alerts', () => {
    expect(alertPrefsPatchSchema.parse({ listing_saved: false, listing_reviewed: true })).toEqual({ listing_saved: false, listing_reviewed: true })
    expect(alertPrefsPatchSchema.safeParse({ listing_saved: 'no' }).success).toBe(false)
  })

  it('NotificationWire may carry the stars of a rating alert', () => {
    const wire: NotificationWire = {
      id: 'n',
      recipientId: 'u',
      type: 'listing_reviewed',
      actorIds: ['a'],
      postId: 'p',
      stars: 4,
      quote: 'Great',
      createdAt: 't',
      updatedAt: 't',
    }
    expect(wire.stars).toBe(4)
  })
})

describe('UX.1 reactions wire (UX-spec §9.1)', () => {
  it('likeBodySchema accepts {} and a reaction, refuses an unknown reaction, an empty one and an unknown key', () => {
    expect(likeBodySchema.parse({})).toEqual({})
    expect(likeBodySchema.parse({ reaction: 'fire' })).toEqual({ reaction: 'fire' })
    for (const bad of [{ reaction: 'love' }, { reaction: '' }, { reaction: null }, { x: 1 }, { reaction: 'fire', x: 1 }]) {
      expect(likeBodySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    }
  })

  it('a LikeResult without a reaction is still valid, and may carry reaction and topReactions', () => {
    const old: LikeResult = { liked: true, likeCount: 3 }
    const next: LikeResult = { liked: true, likeCount: 3, reaction: 'fire', topReactions: ['like', 'fire'] }
    expect(old.reaction).toBeUndefined()
    expect(next.topReactions).toEqual(['like', 'fire'])
  })

  it('the like state, the likers and the feed page carry reactions', () => {
    const state: LikeState = { liked: true, reaction: 'wow' }
    const likers: LikersWire = {
      items: [{ user: { id: 'u' } as LikersWire['items'][number]['user'], reaction: 'fire' }],
      counts: { fire: 1 },
    }
    const page = { reactionOf: { p1: 'fire' } } as Pick<FeedPageWire, 'reactionOf'>
    expect(state.reaction).toBe('wow')
    expect(likers.items[0]?.reaction).toBe('fire')
    expect(page.reactionOf.p1).toBe('fire')
  })

  it('NotificationWire may carry a reaction or mixed', () => {
    const base = { id: 'n', recipientId: 'u', type: 'like' as const, actorIds: ['a'], postId: 'p', createdAt: 't', updatedAt: 't' }
    const one: NotificationWire = { ...base, reaction: 'fire' }
    const mixed: NotificationWire = { ...base, reaction: 'mixed' }
    expect([one.reaction, mixed.reaction]).toEqual(['fire', 'mixed'])
  })
})
