// Types for the plain-JS Lambda files, so the root typecheck (tsconfig.node.json) needs no installed sharp.
export const THUMB_WIDTH: number
export const THUMB_QUALITY: number

/** The slice of sharp's API the tests use. */
export type SharpLike = (
  input: Buffer,
  options?: { animated?: boolean },
) => {
  metadata(): Promise<{ format?: string; width?: number; height?: number; pages?: number; exif?: Buffer; icc?: Buffer }>
}

export function loadSharp(importSharp?: () => Promise<{ default: unknown }>): Promise<SharpLike>
export function makeThumbnail(buf: Uint8Array, mime: string): Promise<{ body: Buffer; width: number; height: number }>
