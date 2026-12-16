import type { PostType } from '@/data'

/** The types the composer offers. The Code type joins it with its form (MK.11). */
export type ComposerType = Exclude<PostType, 'code'>

export const POST_TYPES: readonly ComposerType[] = ['text', 'image', 'video', 'link', 'prompt']

/** `?type=` (SPEC §6.1) as a post type; anything else leaves the composer's own choice. */
export function postTypeParam(value: string | null | undefined): PostType | undefined {
  return POST_TYPES.find((type) => type === value)
}
