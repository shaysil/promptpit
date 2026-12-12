// `npm run test:s3` helpers (PLAN IM.7): the environment of the live S3 tests. Pure functions, no output of values.
import { parseEnv } from 'node:util'

const KEYS = ['AWS_REGION', 'S3_TEST_BUCKET', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']

export const SETUP_HINT = 'run npm run aws:setup -- --dev'

/**
 * The environment for the `s3` Vitest project: the process environment plus, from the text of `.env.local`, the four
 * variables the live tests need, with `S3_BUCKET` set to the value of `S3_TEST_BUCKET` (the guard in api/_test/guard.ts
 * accepts only a `-test` bucket). Values already set in the process environment win over the file.
 * Throws an Error that names the missing variables, never a value.
 */
export function s3TestEnv(envFileText, baseEnv) {
  const file = parseEnv(envFileText ?? '')
  const env = { ...baseEnv }
  for (const name of KEYS) {
    const value = (baseEnv[name] ?? file[name] ?? '').trim()
    if (value) env[name] = value
  }
  const missing = KEYS.filter((name) => !env[name])
  if (missing.length > 0) throw new Error(`${missing.join(', ')} not set for the S3 tests: ${SETUP_HINT}`)
  env.S3_BUCKET = env.S3_TEST_BUCKET
  return env
}
