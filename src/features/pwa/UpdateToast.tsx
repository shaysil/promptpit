import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { useRegisterSW } from 'virtual:pwa-register/react'

/** Checks for a new version this often while the app stays open (an installed app can run for days). */
const UPDATE_CHECK_MS = 60 * 60 * 1000

/**
 * Registers the service worker (SPEC §6.13, prompt mode) and, when a new version is waiting, shows the toast "A new
 * version is ready" with Reload, its one action. Reload activates the waiting worker and reloads the page. The toast
 * stays until it is used or closed; nothing reloads by itself, so nothing being typed is lost.
 */
export function UpdateToast() {
  const { t } = useTranslation()
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return
      setInterval(() => {
        if (navigator.onLine) void registration.update().catch(() => undefined)
      }, UPDATE_CHECK_MS)
    },
  })

  useEffect(() => {
    if (!needRefresh) return
    const id = toast(t('pwa.updateReady'), {
      duration: Infinity,
      action: { label: t('pwa.reload'), onClick: () => void updateServiceWorker(true) },
      classNames: { actionButton: 'bg-brand! text-brand-foreground! rounded-pill!' },
    })
    return () => void toast.dismiss(id)
  }, [needRefresh, t, updateServiceWorker])

  return null
}
