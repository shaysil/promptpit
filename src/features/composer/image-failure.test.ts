import { describe, expect, it } from 'vitest'
import { DataError } from '@/data'
import { ImageError, type ImageErrorCode } from '@/lib/image/types'
import { imageFailure } from './image-failure'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'

const text = (tree: unknown, key: string): unknown => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree)

describe('imageFailure', () => {
  it('maps every ImageError code, and only the ones another try can fix offer Retry', () => {
    const codes: Record<ImageErrorCode, [string, boolean]> = {
      unsupported: ['composer.images.fail.unsupported', false],
      too_large_input: ['composer.images.fail.tooLarge', false],
      gif_too_large: ['composer.images.fail.gifTooLarge', false],
      gif_too_wide: ['composer.images.fail.gifTooWide', false],
      too_large_output: ['composer.images.fail.tooLargeOutput', false],
      no_webp_encoder: ['composer.images.fail.noEncoder', false],
      encode_failed: ['composer.images.fail.encodeFailed', true],
    }
    for (const [code, [key, retry]] of Object.entries(codes)) {
      expect(imageFailure(new ImageError(code as ImageErrorCode))).toEqual({ key, retry })
    }
  })

  it('maps the upload reasons and codes, never the server text', () => {
    const quota = new DataError('quota', 'Some server words', 'quota_exceeded')
    expect(imageFailure(quota)).toEqual({ key: 'composer.images.fail.quota', retry: false })
    expect(imageFailure(new DataError('server', 'x', 'uploads_paused'))).toEqual({ key: 'composer.images.fail.paused', retry: false })
    expect(imageFailure(new DataError('invalid', 'x', 'media_invalid'))).toEqual({ key: 'composer.images.fail.refused', retry: false })
    expect(imageFailure(new DataError('server', 'x', 'upload_failed'))).toEqual({ key: 'composer.images.fail.uploadFailed', retry: true })
    expect(imageFailure(new DataError('offline'))).toEqual({ key: 'composer.images.fail.offline', retry: true })
    expect(imageFailure(new DataError('rate_limited'))).toEqual({ key: 'composer.images.fail.rateLimited', retry: true })
    expect(imageFailure(new DataError('unauthenticated'))).toEqual({ key: 'composer.images.fail.signedOut', retry: true })
    expect(imageFailure(new DataError('server'))).toEqual({ key: 'composer.images.fail.generic', retry: true })
    expect(imageFailure(new Error('boom'))).toEqual({ key: 'composer.images.fail.generic', retry: true })
  })

  it('has copy in English and Hebrew for every outcome', () => {
    const keys = [
      'unsupported', 'tooLarge', 'gifTooLarge', 'gifTooWide', 'tooLargeOutput', 'noEncoder', 'encodeFailed', 'quota', 'paused',
      'refused', 'uploadFailed', 'offline', 'rateLimited', 'signedOut', 'generic',
    ]
    for (const key of keys) {
      for (const tree of [en, he]) expect(text(tree, `composer.images.fail.${key}`), key).toEqual(expect.any(String))
    }
  })
})
