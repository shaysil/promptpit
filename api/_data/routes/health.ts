// Health check (PLAN RD.3, SPEC §8.8): Render calls GET /api/data/health to decide whether the service is up. No
// session and no database access, so the check never wakes Neon. Server-only.
import { json } from '../../_lib/http.ts'
import type { Route } from '../router.ts'

export function healthRoutes(): Route[] {
  return [{ method: 'GET', path: '/health', handler: async () => json({ ok: true }, { noStore: true }) }]
}
