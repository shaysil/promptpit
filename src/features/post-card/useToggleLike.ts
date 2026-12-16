import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { DataError, useCurrentUser, useData } from '@/data'

/** The failure of a like or a reaction: one toast, "offline" when the person is. */
export function useLikeFailure(): (error: unknown) => void {
  const { t } = useTranslation()
  return (error) => {
    const offline = error instanceof DataError && error.code === 'offline'
    toast.error(t(offline ? 'auth.error.offline' : 'common.actionFailed'))
  }
}

/**
 * Like or take the reaction away (optimistic in the data layer): a tap sets `like` when there is no reaction and removes any
 * reaction else. Every tap shows at once; the data layer sends one request at a time and the last tap wins. Only the tap
 * that starts a request hears of a failure, so a failure gives one toast.
 */
export function useToggleLike(postId: string): () => void {
  const data = useData()
  const me = useCurrentUser()
  const failed = useLikeFailure()
  return () => {
    if (!me) return
    data.likes.toggle(me.id, postId).catch(failed)
  }
}
