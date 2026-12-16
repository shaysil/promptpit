import type { PostType } from '@/data'

/** The types the composer offers. */
export type ComposerType = PostType

export const POST_TYPES: readonly ComposerType[] = ['text', 'image', 'video', 'link', 'prompt', 'code']

/** `?type=` (SPEC §6.1) as a post type; anything else leaves the composer's own choice. */
export function postTypeParam(value: string | null | undefined): PostType | undefined {
  return POST_TYPES.find((type) => type === value)
}
