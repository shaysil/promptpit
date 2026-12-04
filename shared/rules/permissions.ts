// Who may change what (SPEC §6.4.4, §6.12). The server enforces these; the UI uses them to decide what to show.
import type { Comment, Post, User } from '../domain/types.ts'

type Actor = Pick<User, 'id' | 'role'>

/** Authors edit their own posts. Nobody else, not even the admin. */
export function canEditPost(actor: Actor, post: Post): boolean {
  return actor.id === post.authorId
}

/** The author or an admin. */
export function canDeletePost(actor: Actor, post: Post): boolean {
  return actor.id === post.authorId || actor.role === 'admin'
}

export function canEditComment(actor: Actor, c: Comment): boolean {
  return actor.id === c.authorId
}

export function canDeleteComment(actor: Actor, c: Comment): boolean {
  return actor.id === c.authorId || actor.role === 'admin'
}
