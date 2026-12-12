// Test-process environment guard (PLAN M2.3 fix round 1). Tests never reach a shared database, whatever opt-ins
// are lying around in the shell or an env file.
//
// The dev bridge (vite/api-dev-plugin.ts, M2.6) never copies `VERCEL` or `RENDER` out of an env file: a `VERCEL=1` or `RENDER=true` there would switch
// off serverEnv()'s refusal of a non-local DATABASE_URL (it treats both as the deployed, intended-remote case).
// Only the real process environment can say it is deployed. Pinned by vite/api-dev-plugin.test.ts.
import { ConfigError, isLocalDbUrl } from '../_lib/env.ts'

/**
 * Throws when `DATABASE_URL` is set to a non-local database, or when `S3_BUCKET` is set to anything but a `-test` bucket
 * (IM-spec Constraints: a test never writes to the dev or production bucket; the `s3` project sets `S3_BUCKET` to the
 * `-test` bucket). Otherwise removes `VERCEL`, `RENDER` and `PP_ALLOW_REMOTE_DB`
 * so no code under test can take the "deployed" or "opted in to remote" branches. The message never contains the URL.
 */
export function guardTestEnv(env: Record<string, string | undefined> = process.env): void {
  const url = env.DATABASE_URL?.trim()
  if (url && !isLocalDbUrl(url)) {
    throw new ConfigError(
      'DATABASE_URL is set to a non-local database. Tests only run against the local container, whatever PP_ALLOW_REMOTE_DB says. Unset DATABASE_URL for test runs.',
    )
  }
  const bucket = env.S3_BUCKET?.trim()
  if (bucket && !bucket.endsWith('-test')) {
    throw new ConfigError('S3_BUCKET must be a -test bucket under tests. Tests never use the dev or production bucket.')
  }
  delete env.VERCEL
  delete env.RENDER
  delete env.PP_ALLOW_REMOTE_DB
}
