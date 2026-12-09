import type { RouteHandle } from '@/app/layouts/AppLayout'
import { ProfileSummary } from './ProfileSummary'
import { SideColumn } from './SideColumn'

/** The home route's handle: the three-column layout and what fills its two side slots from 1120 px (NETWORK §2, §5). */
export const HOME_HANDLE = { columns: true, start: <ProfileSummary />, end: <SideColumn /> } satisfies RouteHandle
