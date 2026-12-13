// The thumbnail Lambda role policy (IM.5): `infra/s3/iam-lambda-policy.json` with `<bucket>` placeholders.
// IM.23 renders it for the one bucket of the run: production has its own Lambda and role (the production bucket only),
// `--dev` has its own (the `-dev` bucket only). Neither role can reach the other environment's bucket.
import { readFileSync } from 'node:fs'

export const LAMBDA_POLICY_PATH = new URL('../infra/s3/iam-lambda-policy.json', import.meta.url)
const BUCKET_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

export function readLambdaPolicyTemplate() {
  return JSON.parse(readFileSync(LAMBDA_POLICY_PATH, 'utf8'))
}

/** Each resource that names `<bucket>` gets the one bucket. Exactly one bucket (a string): no placeholder is left. */
export function renderLambdaPolicy(template, bucket) {
  if (typeof bucket !== 'string') throw new Error('renderLambdaPolicy takes exactly one bucket name (a string).')
  if (!BUCKET_RE.test(bucket)) throw new Error(`Not a bucket name: ${bucket}`)
  return {
    ...template,
    Statement: template.Statement.map((statement) => ({
      ...statement,
      Resource: [statement.Resource].flat().map((r) => r.replaceAll('<bucket>', bucket)),
    })),
  }
}
