// Content limits and accepted media types (SPEC §6.4.1, §6.9, §13.2). One source of truth for
// schemas, the composer and image processing.

export const LIMITS = {
  caption: 5000,
  prompt: 20000,
  output: 20000,
  model: 60,
  comment: 2000,
  bio: 160,
  images: 4,
  outputImages: 4,
  imageBytes: 10_485_760,
  videoBytes: 52_428_800,
  imageMaxEdge: 2048,
  avatarSize: 512,
} as const

export const ACCEPTED = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  video: ['video/mp4', 'video/webm', 'video/quicktime'],
} as const
