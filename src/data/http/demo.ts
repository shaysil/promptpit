// Local-development demo tools (SPEC §6.11, PLAN M2.12) over POST /api/data/dev/*. The server answers those only when
// it runs locally against a local database. layer.ts builds `createDemo` only in a dev build (`import.meta.env.DEV`),
// so a production bundle has neither this code nor the dev paths; there every method rejects without a request.
import { DataError } from '@shared/domain/errors.ts'
import type { DemoRepo } from '../repos'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

/** The dev routes. Exported for tests; a production build drops this with createDemo. */
export const DEV_PATHS = {
  actAs: '/api/data/dev/act-as',
  simulate: '/api/data/dev/simulate',
  reset: '/api/data/dev/reset',
} as const

/** The tools switched off: every method rejects `not_found`, with no request. */
export function createDisabledDemo(): DemoRepo {
  const unavailable = async (): Promise<never> => {
    throw new DataError('not_found', 'Demo tools are not available')
  }
  return { enabled: false, actAs: unavailable, simulateActivity: unavailable, reset: unavailable }
}

export function createDemo(ctx: HttpContext, enabled: boolean): DemoRepo {
  if (!enabled) return createDisabledDemo()
  /** Seeded content changed under every cached read except who is signed in. */
  const refreshAll = () => void ctx.queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== keys.session[0] })
  return {
    enabled: true,
    async actAs(userId) {
      await ctx.call('POST', DEV_PATHS.actAs, wire.anything, { userId })
      await ctx.session.switched()
    },
    async simulateActivity(targetUserId) {
      const { actions } = await ctx.call('POST', DEV_PATHS.simulate, wire.simulateResult, { targetUserId })
      refreshAll()
      return actions
    },
    async reset() {
      await ctx.call('POST', DEV_PATHS.reset, wire.resetResult, {})
      refreshAll()
    },
  }
}
