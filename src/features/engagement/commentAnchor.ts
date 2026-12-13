import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { useReducedMotion } from '@/lib/useReducedMotion'

/** The element id of a comment: the hash `#c-<id>` of a mention alert's link names it (IM-spec §5, §6). */
export const commentAnchor = (commentId: string): string => `c-${commentId}`

/** How long the comment a mention alert opened stays marked. */
export const HIGHLIGHT_MS = 2000

/** The comment id a hash names (`#c-<id>`); anything else, or an undecodable hash, names none. */
export function commentIdOfHash(hash: string): string | null {
  let id: string
  try {
    id = decodeURIComponent(hash.slice(1))
  } catch {
    return null
  }
  return id.startsWith('c-') && id.length > 2 ? id.slice(2) : null
}

/**
 * `/p/:postId#c-<commentId>` (IM-spec §6): once that comment is in the list, scrolls it to the middle, moves the focus
 * to it (so a keyboard or screen-reader user starts there) and returns its id for `HIGHLIGHT_MS`. A comment that is not
 * there (deleted) does nothing. Under reduced motion the scroll is a jump and the mark does not fade. It runs again for
 * every navigation to a hash (`key`), also to the same one.
 */
export function useCommentAnchor(commentIds: readonly string[] | undefined): string | null {
  const { hash, key } = useLocation()
  const reduced = useReducedMotion()
  const wanted = commentIdOfHash(hash)
  const present = wanted !== null && (commentIds?.includes(wanted) ?? false)
  const [marked, setMarked] = useState<string | null>(null)

  useEffect(() => {
    if (!present || wanted === null) return
    // After the shell's own move of focus to <main>, which comes with every page change.
    const first = setTimeout(() => {
      const el = document.getElementById(commentAnchor(wanted))
      if (!el) return
      el.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
      el.focus({ preventScroll: true })
      setMarked(wanted)
    })
    return () => clearTimeout(first)
  }, [present, wanted, key, reduced])

  useEffect(() => {
    if (marked === null) return
    const done = setTimeout(() => setMarked(null), HIGHLIGHT_MS)
    return () => clearTimeout(done)
  }, [marked])

  return marked
}
