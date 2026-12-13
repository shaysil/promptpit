// The thumbnail Lambda role policy (IM.5): `infra/s3/iam-lambda-policy.json` with `<bucket>` placeholders.
// IM.23 renders it for the one bucket of the run: production has its own Lambda and role (the production bucket only),
// `--dev` has its own (the `-dev` bucket only). Neither role can reach the other environment's bucket.
import { readFileSync } from 'node:fs'

export const LAMBDA_POLICY_PATH = new URL('../infra/s3/iam-lambda-policy.json', import.meta.url)
const BUCKET_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

export function readLambdaPolicyTemplate() {
  return JSON.parse(readFileSync(LAMBDA_POLICY_PATH, 'utf8'))
}

/** Each resource that names `<bucket>` is repeated once per bucket. No placeholder is left. */
export function renderLambdaPolicy(template, buckets) {
  if (!Array.isArray(buckets) || buckets.length === 0) throw new Error('renderLambdaPolicy needs at least one bucket.')
  for (const bucket of buckets) if (!BUCKET_RE.test(bucket)) throw new Error(`Not a bucket name: ${bucket}`)
  return {
    ...template,
    Statement: template.Statement.map((statement) => {
      const resources = [statement.Resource].flat()
      return { ...statement, Resource: resources.flatMap((r) => buckets.map((bucket) => r.replaceAll('<bucket>', bucket))) }
    }),
  }
}
