import { Suspense, lazy } from 'react'
import type { RouteHandle } from '@/app/layouts/AppLayout'

// The side columns mount only from 1120 px, so a phone or a tablet never loads them (SPEC §10.2).
const ProfileSummary = lazy(() => import('./ProfileSummary').then((m) => ({ default: m.ProfileSummary })))
const SideColumn = lazy(() => import('./SideColumn').then((m) => ({ default: m.SideColumn })))

/** The home route's handle: the three-column layout and what fills its two side slots from 1120 px (NETWORK §2, §5). */
export const HOME_HANDLE = {
  columns: true,
  start: (
    <Suspense fallback={null}>
      <ProfileSummary />
    </Suspense>
  ),
  end: (
    <Suspense fallback={null}>
      <SideColumn />
    </Suspense>
  ),
} satisfies RouteHandle
