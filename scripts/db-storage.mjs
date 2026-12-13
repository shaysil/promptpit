// The blob store of `db:seed` and `db:unseed` (PLAN IM.21): the seed images go to the bucket the environment names, the
// `-dev` bucket for a local run and the production bucket with `--remote` (the same rule as `media:orphans`). With no S3
// settings at all the answer is `null`: the seed then leaves out its image posts and avatars, and the unseed leaves the
// objects of the images it deletes (`npm run media:orphans` removes them). A partly set group, a bucket of the wrong kind
// and `BLOB_STORE=db` are errors, never a quiet fallback. Messages name a variable, never a value.
import { existsSync } from 'node:fs'
import { resolveStorage } from './media-orphans.mjs'

const S3_VARIABLES = ['AWS_REGION', 'S3_BUCKET', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']

/** The environment file of the chosen target only: a remote run never reads the local dev keys. Call before `resolveMigrationTarget`. */
export function loadTargetEnv(argv, loadEnvFile = (file) => process.loadEnvFile(file), exists = existsSync) {
  const remote = argv.includes('--remote')
  const file = remote ? '.env.production.local' : '.env.local'
  if (remote || exists(file)) loadEnvFile(file)
}

/** `{ region, bucket, credentials }` for `S3BlobStore`, or `null` when no S3 variable is set. */
export function resolveSeedStorage(argv, env) {
  const store = env.BLOB_STORE?.trim() || undefined
  if (store !== undefined && store !== 's3') throw new Error('BLOB_STORE is set to something other than s3. The seed images go to S3: unset BLOB_STORE.')
  if (S3_VARIABLES.every((name) => !env[name]?.trim())) return null
  return resolveStorage(argv, env)
}
