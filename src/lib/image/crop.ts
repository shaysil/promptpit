import type { CropBox } from './types.ts'

/**
 * Keeps a crop box inside a `width` x `height` image. `zoom` is the cropper's zoom: 1 shows the whole short side, 2
 * half of it, so the box can be no larger than `min(width, height) / zoom` (and no smaller than 1 px). The corner is
 * then moved so the box does not leave the image. A `zoom` below 1 or not finite counts as 1. The result is on whole
 * pixels. An empty image gives a 0 box.
 */
export function clampCrop(box: CropBox, width: number, height: number, zoom: number): CropBox {
  if (!(width >= 1) || !(height >= 1)) return { x: 0, y: 0, size: 0 }
  const z = Number.isFinite(zoom) && zoom > 1 ? zoom : 1
  const maxSize = Math.max(1, Math.floor(Math.min(width, height) / z))
  const wanted = Number.isFinite(box.size) ? Math.round(box.size) : maxSize
  const size = Math.min(maxSize, Math.max(1, wanted))
  const x = Math.min(width - size, Math.max(0, Math.round(Number.isFinite(box.x) ? box.x : 0)))
  const y = Math.min(height - size, Math.max(0, Math.round(Number.isFinite(box.y) ? box.y : 0)))
  return { x, y, size }
}

/** The largest square in the middle of the image: the avatar crop when the person has not chosen one. */
export function centerCrop(width: number, height: number): CropBox {
  return clampCrop({ x: (width - height) / 2, y: (height - width) / 2, size: Math.min(width, height) }, width, height, 1)
}
