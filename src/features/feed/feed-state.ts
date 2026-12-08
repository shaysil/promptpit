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
  const [anchor, setAnchor] = useState<number>()
  // An empty first page is also something shown: whatever arrives after it is new.
  if (anchor === undefined && head !== undefined) setAnchor(head[0] ? Date.parse(head[0].createdAt) : 0)

  const held = (post: Post) => anchor !== undefined && post.authorId !== me && Date.parse(post.createdAt) > anchor
  return {
    visible: (posts: Post[] | undefined): Post[] => (posts ?? []).filter((post) => !held(post)),
    count: head?.filter(held).length ?? 0,
    reveal: (...lists: (Post[] | undefined)[]) => {
      const newest = lists.flatMap((list) => (list?.[0] ? [Date.parse(list[0].createdAt)] : []))
      setAnchor(Math.max(anchor ?? 0, ...newest))
      window.scrollTo({ top: 0 })
    },
  }
}
