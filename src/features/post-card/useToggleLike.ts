import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { DataError, useCurrentUser, useData } from '@/data'

/**
 * Like or unlike (optimistic in the data layer). Every tap shows at once; the data layer sends one request at a time
 * and the last tap wins. Only the tap that starts a request hears of a failure, so a failure gives one toast.
 */
export function useToggleLike(postId: string): () => void {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  return () => {
    if (!me) return
    data.likes.toggle(me.id, postId).catch((error: unknown) => {
      const offline = error instanceof DataError && error.code === 'offline'
      toast.error(t(offline ? 'auth.error.offline' : 'common.actionFailed'))
    })
  }
}
