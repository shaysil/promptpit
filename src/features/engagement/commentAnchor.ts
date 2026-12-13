import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { parseOverlay } from '@/app/overlay'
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
 * there (deleted) does nothing. Under reduced motion the scroll is a jump and the mark does not fade.
 *
 * It acts once per arrival (the path and hash it came with), never again on the same one: an overlay (image viewer, likers,
 * code viewer) keeps the hash while it opens and closes, and must not pull the page or the focus out from under itself.
 * It does not act while an overlay is open, nor when the page was reached with Back or Forward (the router puts the
 * scroll back); a reload, a direct open and a link followed in the app all act.
 */
export function useCommentAnchor(commentIds: readonly string[] | undefined): string | null {
  const { pathname, hash, key, search } = useLocation()
  const navigation = useNavigationType()
  const reduced = useReducedMotion()
  const wanted = commentIdOfHash(hash)
  const present = wanted !== null && (commentIds?.includes(wanted) ?? false)
  const overlay = parseOverlay(search) !== null
  const history = navigation === 'POP' && key !== 'default'
  const arrival = `${pathname}${hash}`
  const handled = useRef<string | null>(null)
  const [marked, setMarked] = useState<string | null>(null)

  useEffect(() => {
    if (!present || wanted === null || handled.current === arrival) return
    if (overlay || history) {
      handled.current = arrival
      return
    }
    // After the shell's own move of focus to <main>, which comes with every page change.
    const first = setTimeout(() => {
      const el = document.getElementById(commentAnchor(wanted))
      if (!el) return
      handled.current = arrival
      el.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
      el.focus({ preventScroll: true })
      setMarked(wanted)
    })
    return () => clearTimeout(first)
  }, [present, wanted, arrival, overlay, history, reduced])

  useEffect(() => {
    if (marked === null) return
    const done = setTimeout(() => setMarked(null), HIGHLIGHT_MS)
    return () => clearTimeout(done)
  }, [marked])

  return marked
}
