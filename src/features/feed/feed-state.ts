import { useState, useSyncExternalStore } from 'react'
import { useCurrentUser } from '@/data'
import type { Post } from '@/data/types'

/** CLEAN-PASS §4: from 1024 px the shelves are one row of 3; below, they scroll sideways. */
const DESKTOP_QUERY = '(min-width: 1024px)'

function subscribe(onChange: () => void): () => void {
  const list = window.matchMedia(DESKTOP_QUERY)
  list.addEventListener('change', onChange)
  return () => list.removeEventListener('change', onChange)
}

export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(DESKTOP_QUERY).matches)
}

/**
 * The "New posts" pill (SPEC §6.3). The data layer merges polled posts into the cached feed, so the screen holds back
 * the ones by others that are newer than what it first showed (`head`, the newest-first list). Your own show at once.
 * Times are the server's, so a wrong device clock changes nothing.
 */
export function useNewPosts(head: Post[] | undefined) {
  const me = useCurrentUser()?.id
  const [anchor, setAnchor] = useState<string>()
  const newest = head?.[0]?.createdAt
  if (anchor === undefined && newest !== undefined) setAnchor(newest)

  const held = (post: Post) => anchor !== undefined && post.authorId !== me && post.createdAt > anchor
  return {
    visible: (posts: Post[] | undefined): Post[] => (posts ?? []).filter((post) => !held(post)),
    count: head?.filter(held).length ?? 0,
    reveal: (...lists: (Post[] | undefined)[]) => {
      const latest = lists.flatMap((list) => list?.[0]?.createdAt ?? []).sort().at(-1)
      if (latest !== undefined) setAnchor(latest)
      window.scrollTo({ top: 0 })
    },
  }
}
