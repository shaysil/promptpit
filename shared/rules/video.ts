// Which addresses are a YouTube or Vimeo video (SPEC §6.4.1, §6.6). One rule for the composer, the post card and the
// link-preview route: an address that names a video is an embedded player, never a link card.
import { isVideoHost } from '../domain/schemas.ts'

export interface VideoRef {
  source: 'youtube' | 'vimeo'
  id: string
  /** The key of an unlisted Vimeo video. */
  hash?: string
}

function parse(value: string): URL | null {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/** The video an address names, or null (also for a channel, playlist or home page on a video host). */
export function parseVideoUrl(value: string): VideoRef | null {
  const url = parse(value)
  if (!url) return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (isVideoHost('youtube', value)) {
    const id =
      url.hostname === 'youtu.be'
        ? parts[0]
        : parts[0] === 'watch'
          ? url.searchParams.get('v')
          : ['shorts', 'live', 'embed'].includes(parts[0] ?? '')
            ? parts[1]
            : undefined
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? { source: 'youtube', id } : null
  }
  if (isVideoHost('vimeo', value)) {
    const [id, next] = parts[0] === 'video' ? parts.slice(1) : parts
    if (!id || !/^\d+$/.test(id)) return null
    const hash = next ?? url.searchParams.get('h') ?? undefined
    return { source: 'vimeo', id, ...(hash && /^[A-Za-z0-9]+$/.test(hash) ? { hash } : {}) }
  }
  return null
}
