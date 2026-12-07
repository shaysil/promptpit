import type { Post, User } from '@shared/domain/types.ts'

/** What a card or row needs to know about its author. */
export type PostAuthor = Pick<User, 'displayName' | 'handle' | 'githubUsername'>

export type PromptPost = Extract<Post, { type: 'prompt' }>
