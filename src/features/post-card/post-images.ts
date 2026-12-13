import type { Post, PostImageView } from '@shared/domain/types.ts'

/**
 * The images of a post as a reader gets them (size and type next to the media id), in display order. A post without
 * images, or one from a source that did not send the sizes, has none: the grid needs the size to reserve its space.
 */
export function imagesOf(post: Post): PostImageView[] {
  if (!('images' in post) || !post.images) return []
  return post.images.filter((image): image is PostImageView => typeof (image as Partial<PostImageView>).width === 'number')
}
