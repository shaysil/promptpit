import type { RouteHandle } from '@/app/layouts/AppLayout'
import { Deferred } from '@/components/Deferred'
import { once } from '@/lib/deferred'

// The side columns mount only from 1120 px, so a phone or a tablet never loads them (SPEC §10.2). They sit above the
// page's error boundary, so a chunk that cannot load leaves its column empty (`Deferred`) and never the error screen.
const loadProfileSummary = once(() => import('./ProfileSummary').then((m) => ({ default: m.ProfileSummary })))
const loadSideColumn = once(() => import('./SideColumn').then((m) => ({ default: m.SideColumn })))

/** The home route's handle: the three-column layout and what fills its two side slots from 1120 px (NETWORK §2, §5). */
export const HOME_HANDLE = {
  columns: true,
  start: <Deferred load={loadProfileSummary} />,
  end: <Deferred load={loadSideColumn} />,
} satisfies RouteHandle
