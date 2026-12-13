// Why an image in the composer could not be prepared or uploaded, as copy (IM-spec §1). The reason or the code is mapped, never the
// text of an error: the server's words are not shown.
import { DataError } from '@/data'
import { ImageError } from '@/lib/image/types'

export type ImageFailureKey =
  | 'composer.images.fail.unsupported'
  | 'composer.images.fail.tooLarge'
  | 'composer.images.fail.gifTooLarge'
  | 'composer.images.fail.gifTooWide'
  | 'composer.images.fail.tooLargeOutput'
  | 'composer.images.fail.noEncoder'
  | 'composer.images.fail.encodeFailed'
  | 'composer.images.fail.quota'
  | 'composer.images.fail.paused'
  | 'composer.images.fail.refused'
  | 'composer.images.fail.uploadFailed'
  | 'composer.images.fail.offline'
  | 'composer.images.fail.rateLimited'
  | 'composer.images.fail.signedOut'
  | 'composer.images.fail.generic'

/** `retry`: trying the same image again can work (a refused format or size cannot change, so it only offers Remove). */
export interface ImageFailure {
  key: ImageFailureKey
  retry: boolean
}

const BY_IMAGE_CODE: Record<ImageError['code'], ImageFailure> = {
  unsupported: { key: 'composer.images.fail.unsupported', retry: false },
  too_large_input: { key: 'composer.images.fail.tooLarge', retry: false },
  gif_too_large: { key: 'composer.images.fail.gifTooLarge', retry: false },
  gif_too_wide: { key: 'composer.images.fail.gifTooWide', retry: false },
  too_large_output: { key: 'composer.images.fail.tooLargeOutput', retry: false },
  no_webp_encoder: { key: 'composer.images.fail.noEncoder', retry: false },
  encode_failed: { key: 'composer.images.fail.encodeFailed', retry: true },
}

export function imageFailure(error: unknown): ImageFailure {
  if (error instanceof ImageError) return BY_IMAGE_CODE[error.code]
  if (error instanceof DataError) {
    switch (error.reason) {
      case 'quota_exceeded':
        return { key: 'composer.images.fail.quota', retry: false }
      case 'uploads_paused':
        return { key: 'composer.images.fail.paused', retry: false }
      case 'media_invalid':
        return { key: 'composer.images.fail.refused', retry: false }
      case 'upload_failed':
        return { key: 'composer.images.fail.uploadFailed', retry: true }
    }
    switch (error.code) {
      case 'offline':
        return { key: 'composer.images.fail.offline', retry: true }
      case 'rate_limited':
        return { key: 'composer.images.fail.rateLimited', retry: true }
      case 'unauthenticated':
        return { key: 'composer.images.fail.signedOut', retry: true }
    }
  }
  return { key: 'composer.images.fail.generic', retry: true }
}
