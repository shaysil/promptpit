// Test-process environment guard (PLAN M2.3 fix round 1). Tests never reach a shared database, whatever opt-ins
// are lying around in the shell or an env file.
//
// The dev bridge (vite/api-dev-plugin.ts, M2.6) never copies `VERCEL` or `RENDER` out of an env file: a `VERCEL=1` or `RENDER=true` there would switch
// off serverEnv()'s refusal of a non-local DATABASE_URL (it treats both as the deployed, intended-remote case).
// Only the real process environment can say it is deployed. Pinned by vite/api-dev-plugin.test.ts.
import { ConfigError, isLocalDbUrl } from '../_lib/env.ts'

/**
 * Throws when `DATABASE_URL` is set to a non-local database; otherwise removes `VERCEL`, `RENDER` and `PP_ALLOW_REMOTE_DB`
 * so no code under test can take the "deployed" or "opted in to remote" branches. The message never contains the URL.
 */
export function guardTestEnv(env: Record<string, string | undefined> = process.env): void {
  const url = env.DATABASE_URL?.trim()
  if (url && !isLocalDbUrl(url)) {
    throw new ConfigError(
      'DATABASE_URL is set to a non-local database. Tests only run against the local container, whatever PP_ALLOW_REMOTE_DB says. Unset DATABASE_URL for test runs.',
    )
  }
  delete env.VERCEL
  delete env.RENDER
  delete env.PP_ALLOW_REMOTE_DB
}
