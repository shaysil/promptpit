import type { Auth } from '../../_auth/auth.ts'
import type { Db } from '../../_db/client.ts'

/**
 * What route modules need, as thunks so that importing a module opens no pool and reads no secret (`getDb()` throws
 * under Vitest). Production passes `getDb` and `getAuth`; tests pass the handle from `createTestDb()` and `createAuth`.
 */
export interface RouteDeps {
  db: () => Db
  auth: () => Auth
  now?: () => Date
  /** `GITHUB_TOKEN` for the GitHub routes (PLAN M6.3); production reads it from `serverEnv()`. */
  githubToken?: () => string | undefined
}
