import { useEffect } from 'react'

/** Fired on `window` after a post is created, so the feed can scroll to its top (SPEC §6.4.2). */
export const POSTED_EVENT = 'pp:posted'

/** The composer may close (and the feed mount) before the event is heard, so the time is kept as well. */
let postedAt = 0
const RECENT_MS = 3000

export function announcePosted(): void {
  postedAt = Date.now()
  window.dispatchEvent(new Event(POSTED_EVENT))
}

/** For the feed: scroll to the top when a post was just made, whether the feed was already there or mounts next. */
export function useScrollToTopOnPosted(): void {
  useEffect(() => {
    const toTop = () => window.scrollTo({ top: 0 })
    if (Date.now() - postedAt < RECENT_MS) toTop()
    window.addEventListener(POSTED_EVENT, toTop)
    return () => window.removeEventListener(POSTED_EVENT, toTop)
  }, [])
}
