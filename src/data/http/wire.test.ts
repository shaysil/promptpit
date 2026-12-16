// The wire schemas for reactions (UX-spec §9.1): the new fields are checked, the old answers still parse.
import { describe, expect, it } from 'vitest'
import * as wire from './wire'

const user = { id: 'u1', handle: 'maya', displayName: 'Maya', role: 'member', locale: 'en', createdAt: '2026-12-01T10:00:00.000Z' }
const textPost = { id: 'p1', authorId: 'u1', type: 'text', caption: 'hi', createdAt: '2026-12-01T10:00:00.000Z', likeCount: 3, commentCount: 0 }
const page = { items: [textPost], hasMore: false, nextCursor: null, likedIds: ['p1'], latestComments: {}, latestLiker: {}, authors: { u1: user } }

describe('reactions on the wire', () => {
  it('likeResult parses without a reaction, with one, and refuses an unknown one', () => {
    expect(wire.likeResult.parse({ liked: true, likeCount: 3 })).toEqual({ liked: true, likeCount: 3 })
    expect(wire.likeResult.parse({ liked: true, likeCount: 3, reaction: 'fire', topReactions: ['like', 'fire'] })).toMatchObject({
      reaction: 'fire',
      topReactions: ['like', 'fire'],
    })
    expect(wire.likeResult.safeParse({ liked: true, likeCount: 3, reaction: 'love' }).success).toBe(false)
    expect(wire.likeResult.safeParse({ liked: true, likeCount: 3, topReactions: ['like', 'fire', 'wow', 'laugh'] }).success).toBe(false)
  })

  it('the like state parses with and without a reaction, and refuses an unknown one', () => {
    expect(wire.liked.parse({ liked: false })).toEqual({ liked: false })
    expect(wire.liked.parse({ liked: true, reaction: 'wow' })).toMatchObject({ reaction: 'wow' })
    expect(wire.liked.safeParse({ liked: true, reaction: 'love' }).success).toBe(false)
  })

  it('a post carries at most 3 valid top reactions', () => {
    expect(wire.post.parse({ ...textPost, topReactions: ['like', 'fire'] })).toMatchObject({ topReactions: ['like', 'fire'] })
    expect(wire.post.parse(textPost)).not.toHaveProperty('topReactions')
    expect(wire.post.safeParse({ ...textPost, topReactions: ['love'] }).success).toBe(false)
    expect(wire.post.safeParse({ ...textPost, topReactions: ['like', 'fire', 'wow', 'laugh'] }).success).toBe(false)
  })

  it('the feed page and the post carry reactionOf, and default it to {} when it is absent', () => {
    expect(wire.feedPage.parse(page).reactionOf).toEqual({})
    expect(wire.feedPage.parse({ ...page, reactionOf: { p1: 'fire' } }).reactionOf).toEqual({ p1: 'fire' })
    expect(wire.feedPage.safeParse({ ...page, reactionOf: { p1: 'love' } }).success).toBe(false)
    expect(wire.postWire.parse({ ...textPost, latestLiker: {}, reactionOf: { p1: 'wow' } })).toMatchObject({ reactionOf: { p1: 'wow' } })
  })

  it('an alert row carries a reaction, mixed, or nothing', () => {
    const row = { id: 'n1', recipientId: 'u1', type: 'like', actorIds: ['u2'], postId: 'p1', createdAt: 't', updatedAt: 't' }
    expect(wire.notifications.parse([row])[0]).not.toHaveProperty('reaction')
    expect(wire.notifications.parse([{ ...row, reaction: 'fire' }])[0]).toMatchObject({ reaction: 'fire' })
    expect(wire.notifications.parse([{ ...row, reaction: 'mixed' }])[0]).toMatchObject({ reaction: 'mixed' })
    expect(wire.notifications.safeParse([{ ...row, reaction: 'love' }]).success).toBe(false)
  })
})
