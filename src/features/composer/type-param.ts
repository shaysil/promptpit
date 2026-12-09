import type { PostType } from '@/data'

export const POST_TYPES: readonly PostType[] = ['text', 'video', 'link', 'prompt']

/** `?type=` (SPEC §6.1) as a post type; anything else leaves the composer's own choice. */
export function postTypeParam(value: string | null | undefined): PostType | undefined {
  return POST_TYPES.find((type) => type === value)
}
