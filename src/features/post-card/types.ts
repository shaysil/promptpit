import type { Post, User } from '@shared/domain/types.ts'

/** What a card or row needs to know about its author. */
export type PostAuthor = Pick<User, 'displayName' | 'handle' | 'githubUsername'>

/** A listing's page puts these in the post card: the market panel above the body, the notes under it, and for a template repository the Use this template link of the repo attachment. */
export interface MarketSlots {
  panel: import('react').ReactNode
  notes?: import('react').ReactNode
  template?: { href: string; onUse?: () => void }
}

export type PromptPost = Extract<Post, { type: 'prompt' }>
