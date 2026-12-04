import { describe, expect, it } from 'vitest'
import type { FriendRequest, Friendship } from '../domain/types.ts'
import { deriveFriendState, pairOf } from './friends.ts'

const req = (id: string, fromId: string, toId: string, status: FriendRequest['status'] = 'pending'): FriendRequest => ({
  id,
  fromId,
  toId,
  status,
  createdAt: '2026-01-01T00:00:00.000Z',
})
const friendship: Friendship = { userA: 'a', userB: 'b', since: '2026-01-01T00:00:00.000Z' }

describe('pairOf', () => {
  it('sorts, whatever the order', () => {
    expect(pairOf('b', 'a')).toEqual({ userA: 'a', userB: 'b' })
    expect(pairOf('a', 'b')).toEqual({ userA: 'a', userB: 'b' })
  })
})

describe('deriveFriendState', () => {
  it('self for the same id, even with data', () => {
    expect(deriveFriendState('a', 'a', { requests: [req('r', 'a', 'a')] })).toEqual({ state: 'self' })
  })
  it('friends for a friendship, from either side', () => {
    expect(deriveFriendState('a', 'b', { friendship, requests: [] })).toEqual({ state: 'friends' })
    expect(deriveFriendState('b', 'a', { friendship, requests: [] })).toEqual({ state: 'friends' })
  })
  it('a friendship for another pair does not count', () => {
    expect(deriveFriendState('a', 'c', { friendship, requests: [] })).toEqual({ state: 'none' })
  })
  it('outgoing for a pending request from the viewer', () => {
    expect(deriveFriendState('a', 'b', { requests: [req('r1', 'a', 'b')] })).toEqual({ state: 'outgoing' })
  })
  it('incoming, with the request id, for a pending request from the other person', () => {
    expect(deriveFriendState('a', 'b', { requests: [req('r1', 'b', 'a')] })).toEqual({ state: 'incoming', requestId: 'r1' })
  })
  it('none when the only requests are declined, cancelled or accepted', () => {
    const requests = [req('r1', 'a', 'b', 'declined'), req('r2', 'b', 'a', 'cancelled'), req('r3', 'a', 'b', 'accepted')]
    expect(deriveFriendState('a', 'b', { requests })).toEqual({ state: 'none' })
    expect(deriveFriendState('a', 'b', { requests: [] })).toEqual({ state: 'none' })
  })
  it('a closed request does not hide a pending one', () => {
    const requests = [req('r1', 'b', 'a', 'declined'), req('r2', 'b', 'a')]
    expect(deriveFriendState('a', 'b', { requests })).toEqual({ state: 'incoming', requestId: 'r2' })
  })
  it('ignores requests between other people', () => {
    expect(deriveFriendState('a', 'b', { requests: [req('r1', 'a', 'c'), req('r2', 'c', 'a'), req('r3', 'c', 'b')] })).toEqual({
      state: 'none',
    })
  })
  it('requests pending in both directions read as incoming, so the viewer can accept', () => {
    const requests = [req('r1', 'a', 'b'), req('r2', 'b', 'a')]
    expect(deriveFriendState('a', 'b', { requests })).toEqual({ state: 'incoming', requestId: 'r2' })
    expect(deriveFriendState('b', 'a', { requests })).toEqual({ state: 'incoming', requestId: 'r1' })
  })
  it('a friendship wins over a stale pending request', () => {
    expect(deriveFriendState('a', 'b', { friendship, requests: [req('r1', 'a', 'b')] })).toEqual({ state: 'friends' })
  })
})
