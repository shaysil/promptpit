import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { DataError, useCurrentUser, useData } from '@/data'

/** Like or unlike (optimistic in the data layer). A tap while the last one is still on its way does nothing. */
export function useToggleLike(postId: string): () => void {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const busy = useRef(false)
  return () => {
    if (!me || busy.current) return
    busy.current = true
    data.likes
      .toggle(me.id, postId)
      .catch((error: unknown) => {
        const offline = error instanceof DataError && error.code === 'offline'
        toast.error(t(offline ? 'auth.error.offline' : 'common.actionFailed'))
      })
      .finally(() => {
        busy.current = false
      })
  }
}
