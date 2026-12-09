import { useState } from 'react'
import { useCurrentUser } from '@/data'
import type { Post } from '@/data/types'

/**
 * The "N new posts" pill (SPEC §6.3). The data layer merges polled posts into the cached feed, so the screen holds back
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
    /** Shows what was held and goes to the top. */
    reveal: () => {
      if (head?.[0]) setAnchor(Math.max(anchor ?? 0, Date.parse(head[0].createdAt)))
      window.scrollTo({ top: 0 })
    },
  }
}
