import { Suspense, lazy, useState } from 'react'
import { useData } from '@/data'
import { currentPlatform, isStandalone } from './platform'

// The sheet (Base UI's dialog) loads only on an iPhone or iPad that still owes the offer (SPEC §10.2).
const IosInstallSheetView = lazy(() => import('./IosInstallSheetView'))

/** The one-time install sheet on iPhone and iPad (SPEC §6.13); everywhere else it renders nothing and loads nothing. */
export function IosInstallSheet() {
  const { prefs } = useData()
  const [show] = useState(() => currentPlatform() === 'ios' && !isStandalone() && !prefs.getUi().iosSheetDismissed)
  return show ? (
    <Suspense fallback={null}>
      <IosInstallSheetView />
    </Suspense>
  ) : null
}
