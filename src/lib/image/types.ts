// Shared types of the device image pipeline (IM-spec §1). No browser API here: the worker, the main thread and the
// tests all import it.

/**
 * Why an image is refused. `unsupported`: not JPEG, PNG, WebP or GIF (HEIC included), or the browser cannot decode it.
 * `too_large_input`: the file is over 15 MB. `gif_too_large`: an animated GIF over 2 MB. `gif_too_wide`: an animated GIF with a side over 1600 px (the server refuses it too). `too_large_output`: the WebP is
 * still over 1.5 MB after one retry at a lower quality. `no_webp_encoder`: this browser cannot encode WebP (older
 * Safari returns PNG), so no still image can be prepared; the person needs another browser, not another file.
 * `encode_failed`: decode worked but drawing or encoding failed (out of memory, a rejected `convertToBlob`); a retry or
 * a smaller image may work. The caller maps the code to copy.
 */
export type ImageErrorCode =
  | 'unsupported'
  | 'too_large_input'
  | 'gif_too_large'
  | 'gif_too_wide'
  | 'too_large_output'
  | 'no_webp_encoder'
  | 'encode_failed'

export class ImageError extends Error {
  readonly code: ImageErrorCode
  constructor(code: ImageErrorCode) {
    super(code)
    this.name = 'ImageError'
    this.code = code
  }
}

/** What goes to the upload: a WebP (a still image or an avatar) or the original animated GIF. */
export type ProcessedImage = {
  blob: Blob
  mime: 'image/webp' | 'image/gif'
  width: number
  height: number
}

/**
 * A square crop of an avatar, in pixels of the decoded image after its EXIF orientation is applied (the image the
 * person sees): `x` and `y` are the top-left corner, `size` the side.
 */
export type CropBox = { x: number; y: number; size: number }
