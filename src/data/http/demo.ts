// Local-development demo tools (SPEC §6.11). M2.12 adds the routes and wires these; until then every method rejects
// without a request, which is also what a build with the tools disabled does.
import { DataError } from '@shared/domain/errors.ts'
import type { DemoRepo } from '../repos'

export function createDemo(enabled: boolean): DemoRepo {
  const unavailable = async (): Promise<never> => {
    throw new DataError('not_found', 'Demo tools are not available')
  }
  return { enabled, actAs: unavailable, simulateActivity: unavailable, reset: unavailable }
}
