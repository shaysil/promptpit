import { useCurrentUser, useData, type Reaction } from '@/data'
import { useLikeFailure } from './useToggleLike'

/**
 * Sets or replaces the person's reaction to a post (UX-spec §9.4). It shows at once; choosing the one the person has changes
 * nothing. The last choice wins, one request at a time, and a failure gives one toast.
 */
export function useReact(postId: string): (reaction: Reaction) => void {
  const data = useData()
  const me = useCurrentUser()
  const failed = useLikeFailure()
  return (reaction) => {
    if (!me) return
    data.likes.react(me.id, postId, reaction).catch(failed)
  }
}
