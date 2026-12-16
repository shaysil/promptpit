import { describe, expect, it } from 'vitest'
import type { Notification } from '../domain/types.ts'
import { addActor, groupKeyFor, removeActor } from './notifications.ts'

const note = (actorIds: string[]): Notification => ({
  id: 'n1',
  recipientId: 'owner',
  type: 'like',
  actorIds,
  postId: 'p1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  groupKey: 'like:p1',
})
const NOW = '2026-02-02T10:00:00.000Z'

describe('groupKeyFor', () => {
  it('groups likes and comments by post', () => {
    expect(groupKeyFor('like', 'p1')).toBe('like:p1')
    expect(groupKeyFor('comment', 'p1')).toBe('comment:p1')
  })
  it('groups listing_saved by listing (the post id), never listing_reviewed', () => {
    expect(groupKeyFor('listing_saved', 'p1')).toBe('listing_saved:p1')
    expect(groupKeyFor('listing_saved')).toBeUndefined()
    expect(groupKeyFor('listing_reviewed', 'p1')).toBeUndefined()
  })
  it('never groups the other types, or a like without a post', () => {
    expect(groupKeyFor('friend_request')).toBeUndefined()
    expect(groupKeyFor('friend_accept')).toBeUndefined()
    expect(groupKeyFor('friend_post', 'p1')).toBeUndefined()
    expect(groupKeyFor('mention', 'p1')).toBeUndefined()
    expect(groupKeyFor('like')).toBeUndefined()
    expect(groupKeyFor('comment', '')).toBeUndefined()
  })
})

describe('addActor', () => {
  it('moves an existing actor to the front, deduplicated, and bumps updatedAt', () => {
    const out = addActor(note(['a', 'b']), 'b', NOW)
    expect(out.actorIds).toEqual(['b', 'a'])
    expect(out.updatedAt).toBe(NOW)
    expect(out.updatedAt).not.toBe('2026-01-01T00:00:00.000Z')
  })
  it('puts a new actor first', () => {
    expect(addActor(note(['a', 'b']), 'c', NOW).actorIds).toEqual(['c', 'a', 'b'])
  })
  it('keeps everything else and does not mutate the input', () => {
    const before = note(['a'])
    const out = addActor(before, 'b', NOW)
    expect(before.actorIds).toEqual(['a'])
    expect(before.updatedAt).toBe('2026-01-01T00:00:00.000Z')
    expect(out).toMatchObject({ id: 'n1', recipientId: 'owner', postId: 'p1', groupKey: 'like:p1', createdAt: before.createdAt })
  })
})

describe('removeActor', () => {
  it('returns null when the last actor is removed', () => {
    expect(removeActor(note(['a']), 'a')).toBeNull()
  })
  it('removes one of several and leaves updatedAt alone', () => {
    const out = removeActor(note(['a', 'b', 'c']), 'b')
    expect(out?.actorIds).toEqual(['a', 'c'])
    expect(out?.updatedAt).toBe('2026-01-01T00:00:00.000Z')
  })
  it('leaves the actors unchanged for a non-member', () => {
    expect(removeActor(note(['a', 'b']), 'z')?.actorIds).toEqual(['a', 'b'])
  })
  it('does not mutate the input', () => {
    const before = note(['a', 'b'])
    removeActor(before, 'a')
    expect(before.actorIds).toEqual(['a', 'b'])
  })
})
