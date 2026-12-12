import type { PostType } from '@/data'

/** The types the composer offers: every post type but `image`, which has no composer until IM.14. */
export type ComposerType = Exclude<PostType, 'image'>

export const POST_TYPES: readonly ComposerType[] = ['text', 'video', 'link', 'prompt']

/** `?type=` (SPEC §6.1) as a post type; anything else leaves the composer's own choice. */
export function postTypeParam(value: string | null | undefined): PostType | undefined {
  return POST_TYPES.find((type) => type === value)
}
