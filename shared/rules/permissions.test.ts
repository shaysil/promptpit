import { describe, expect, it } from 'vitest'
import type { Comment, Post } from '../domain/types.ts'
import { canDeleteComment, canDeletePost, canEditComment, canEditPost } from './permissions.ts'

const member = { id: 'maya', role: 'member' } as const
const other = { id: 'omar', role: 'member' } as const
const admin = { id: 'root', role: 'admin' } as const

const post: Post = { id: 'p1', authorId: 'maya', type: 'text', caption: 'hi', createdAt: 'x', likeCount: 0, commentCount: 0 }
const comment: Comment = { id: 'c1', postId: 'p1', authorId: 'maya', body: 'hi', createdAt: 'x' }

describe('post permissions', () => {
  it('the author can edit and delete', () => {
    expect(canEditPost(member, post)).toBe(true)
    expect(canDeletePost(member, post)).toBe(true)
  })
  it('another member can do neither', () => {
    expect(canEditPost(other, post)).toBe(false)
    expect(canDeletePost(other, post)).toBe(false)
  })
  it("an admin can delete but not edit another member's post", () => {
    expect(canDeletePost(admin, post)).toBe(true)
    expect(canEditPost(admin, post)).toBe(false)
  })
  it('an admin can edit and delete their own post', () => {
    const own = { ...post, authorId: 'root' }
    expect(canEditPost(admin, own)).toBe(true)
    expect(canDeletePost(admin, own)).toBe(true)
  })
})

describe('comment permissions', () => {
  it('the author can edit and delete', () => {
    expect(canEditComment(member, comment)).toBe(true)
    expect(canDeleteComment(member, comment)).toBe(true)
  })
  it("a member can't delete or edit another member's comment", () => {
    expect(canDeleteComment(other, comment)).toBe(false)
    expect(canEditComment(other, comment)).toBe(false)
  })
  it("an admin can delete but not edit another member's comment", () => {
    expect(canDeleteComment(admin, comment)).toBe(true)
    expect(canEditComment(admin, comment)).toBe(false)
  })
})
