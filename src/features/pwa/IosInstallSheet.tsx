import { useEffect, useState } from 'react'
import { useData } from '@/data'
import { once } from '@/lib/deferred'
import { useDeferredModule } from '@/lib/useDeferred'
import { currentPlatform, isStandalone } from './platform'

// The sheet (Base UI's dialog) loads only on an iPhone or iPad that still owes the offer (SPEC §10.2).
const loadView = once(() => import('./IosInstallSheetView'))

/** The one-time install sheet on iPhone and iPad (SPEC §6.13); everywhere else it renders nothing and loads nothing. */
export function IosInstallSheet() {
  const { prefs } = useData()
  const [show] = useState(() => currentPlatform() === 'ios' && !isStandalone() && !prefs.getUi().iosSheetDismissed)
  // A failed load only leaves the offer for the next visit.
  const { module, request } = useDeferredModule(loadView)
  useEffect(() => {
    if (show) request()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show])
  const View = module?.default
  return show && View ? <View /> : null
}
