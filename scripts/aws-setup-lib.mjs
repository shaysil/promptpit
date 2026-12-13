// `npm run aws:setup`: sets up the S3 buckets, the IAM user and a zero-spend budget with the AWS CLI v2
// (PLAN AWS.1; design: images-and-mentions, "Development and test buckets"). Pure functions plus `runSetup`, which
// takes an injected `aws` runner and file system, so the unit tests need no AWS account.
//
// Free-tier rule (wins over everything): S3, IAM, Budgets, the Free Tier API, and (PLAN IM.23) one Lambda with its basic
// log group (retention 3 days). No KMS, no versioning, no other CloudWatch feature, no CloudFront, VPC or NAT.
// Secrets: the secret access key goes only to the env file. It is never printed, logged or put in an error message.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readLambdaPolicyTemplate, renderLambdaPolicy } from './infra-s3-lib.mjs'

export const BUDGET_NAME = 'promptpit-zero-spend'
export const POLICY_NAME = 'promptpit-s3'
// The thumbnail Lambda (PLAN IM.23; IM-spec "Thumbnail Lambda"). One function and one role per environment (owner decision
// 2026-12-13): production has promptpit-thumbnails, a --dev run has promptpit-thumbnails-dev. A run never touches the other.
export const LAMBDA_POLICY_NAME = 'promptpit-thumbnails-s3'
export const LAMBDA_ZIP = 'lambda/thumbnails/dist/thumbnails.zip'
export const LAMBDA_RUNTIME = 'nodejs26.x' // the active Node.js LTS on Lambda (deprecation 2029-04-30)
export const LAMBDA_HANDLER = 'index.handler'
export const LAMBDA_MEMORY = 512
export const LAMBDA_TIMEOUT = 15
export const LAMBDA_LOG_DAYS = 3
export const TRIGGER_ID = 'promptpit-thumbnails-media'
export const TRIGGER_PREFIX = 'media/'
// `s3:ObjectCreated:*` and no narrower: the server's copy from uploads/ to media/ fires ObjectCreated:Copy, not Put or Post.
export const TRIGGER_EVENTS = ['s3:ObjectCreated:*']
const BASIC_EXECUTION_ARN = 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'
const PROPAGATION_RETRIES = 8
const PROPAGATION_DELAY_MS = 5000
const GLOBAL_REGION = 'us-east-1' // IAM, STS, Budgets and the Free Tier API are global; they answer here
const BUCKET_RE = /^promptpit-[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$/
const REGION_RE = /^[a-z]{2}(-[a-z]+)+-\d$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000

export const USAGE = `Usage: npm run aws:setup -- --bucket promptpit-<suffix> --email <address> [options]

  --bucket promptpit-<suffix>  required; lowercase letters, digits and dashes; not ending in -dev or -test
  --email <address>            required; the zero-spend budget emails this address
  --dev                        set up <bucket>-dev and <bucket>-test and the promptpit-dev user (.env.local)
                               without --dev: the production bucket and the promptpit-app user (.env.production.local)
  --origin https://...         required without --dev (the CORS origin of the app); refused with --dev
  --region <region>            default eu-central-1
  --profile <name>             AWS CLI profile for every call
  --free-tier-ends YYYY-MM-DD  legacy account only: the end date of the 12-month S3 free offer
  --apply                      do it (the default is a dry run that changes nothing)
  --verify                     read-only check of an existing setup (not with --apply)

The thumbnail Lambda is deployed too, from lambda/thumbnails/dist/thumbnails.zip: run npm run lambda:build first.
One function and role per environment, in --region: --dev makes promptpit-thumbnails-dev (trigger on <bucket>-dev),
production makes promptpit-thumbnails (trigger on <bucket>). A run never touches the other one.`

export class UsageError extends Error {}
/** A failure that stops the run. The message never holds a secret. */
export class SetupError extends Error {}

// --- arguments ---------------------------------------------------------------------------------------------------

const VALUE_FLAGS = new Set(['--bucket', '--email', '--origin', '--region', '--profile', '--free-tier-ends'])
const BOOL_FLAGS = new Set(['--dev', '--apply', '--verify'])

/** Throws `UsageError` for any unknown, missing or inconsistent argument. */
export function parseArgs(argv) {
  const raw = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1
    const name = eq === -1 ? arg : arg.slice(0, eq)
    if (BOOL_FLAGS.has(name) && eq === -1) {
      raw[name] = true
    } else if (VALUE_FLAGS.has(name)) {
      let value
      if (eq !== -1) value = arg.slice(eq + 1)
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) value = argv[++i]
      if (value === undefined || value === '') throw new UsageError(`${name} needs a value.`)
      raw[name] = value
    } else {
      throw new UsageError(`Unknown argument: ${arg}`)
    }
  }
  const dev = raw['--dev'] === true
  const bucket = raw['--bucket']
  if (bucket === undefined) throw new UsageError('--bucket is required.')
  if (!BUCKET_RE.test(bucket)) {
    throw new UsageError('--bucket must look like promptpit-<suffix> (lowercase letters, digits and dashes, 3 to 42 characters after the prefix).')
  }
  if (/-(dev|test)$/.test(bucket)) throw new UsageError('--bucket must not end in -dev or -test; the script adds those.')
  const email = raw['--email']
  if (email === undefined || !EMAIL_RE.test(email)) throw new UsageError('--email is required and must be an email address.')
  let origin = raw['--origin']
  if (dev && origin !== undefined) throw new UsageError('--origin is only for production; remove it with --dev.')
  if (!dev) {
    if (origin === undefined) throw new UsageError('--origin https://<app origin> is required without --dev.')
    let parsed
    try {
      parsed = new URL(origin)
    } catch {
      parsed = null
    }
    if (!parsed || parsed.protocol !== 'https:' || parsed.origin !== origin) {
      throw new UsageError('--origin must be an https origin without a path, for example https://app.example.com')
    }
    origin = parsed.origin
  }
  const region = raw['--region'] ?? 'eu-central-1'
  if (!REGION_RE.test(region)) throw new UsageError('--region must be an AWS region such as eu-central-1.')
  const profile = raw['--profile']
  if (profile !== undefined && profile.startsWith('-')) throw new UsageError('--profile needs a profile name.')
  const freeTierEnds = raw['--free-tier-ends']
  if (freeTierEnds !== undefined && !isRealDate(freeTierEnds)) {
    throw new UsageError('--free-tier-ends must be a date like 2027-03-01.')
  }
  if (raw['--apply'] && raw['--verify']) throw new UsageError('Use --apply or --verify, not both.')
  return {
    bucket,
    email,
    dev,
    origin,
    region,
    profile,
    freeTierEnds,
    mode: raw['--apply'] ? 'apply' : raw['--verify'] ? 'verify' : 'dry',
  }
}

function isRealDate(text) {
  const m = DATE_RE.exec(text)
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.toISOString().slice(0, 10) === text
}

// --- finding the CLI ---------------------------------------------------------------------------------------------

/**
 * `AWS_CLI`, else `aws` on PATH, else the Windows install folders. `probe(cmd)` says whether a command runs;
 * `exists(path)` whether a file exists. Returns the command or null.
 */
export function findAwsCli({ env, platform, probe, exists }) {
  if (env.AWS_CLI) return env.AWS_CLI
  if (probe('aws')) return 'aws'
  if (platform === 'win32') {
    const candidates = []
    if (env.LOCALAPPDATA) candidates.push(`${env.LOCALAPPDATA}\\Programs\\Amazon\\AWSCLIV2\\aws.exe`)
    candidates.push('C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe')
    return candidates.find((path) => exists(path)) ?? null
  }
  return null
}

/** The runner for the real CLI: spawn with an argument array, never a shell string. */
export function createSpawnRunner(command) {
  return async (args) => {
    return new Promise((resolve) => {
      let child
      try {
        child = spawn(command, args, { env: { ...process.env, AWS_PAGER: '' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      } catch (error) {
        resolve({ code: 127, stdout: '', stderr: `Could not run the AWS CLI (${error.code ?? 'error'}).` })
        return
      }
      const out = []
      const err = []
      child.stdout.on('data', (chunk) => out.push(chunk))
      child.stderr.on('data', (chunk) => err.push(chunk))
      child.on('error', (error) => resolve({ code: 127, stdout: '', stderr: `Could not run the AWS CLI (${error.code ?? 'error'}).` }))
      child.on('close', (code) =>
        resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }),
      )
    })
  }
}

export function probeCommand(command) {
  const result = spawnSync(command, ['--version'], { stdio: 'ignore', windowsHide: true })
  return result.status === 0
}

// --- file system -------------------------------------------------------------------------------------------------

/** Env files live in `cwd`; documents for the CLI go to `tmpDir` (default: the OS temp folder). */
export function createNodeFs({ cwd, tmpDir = tmpdir() }) {
  return {
    readEnv(name) {
      try {
        return readFileSync(join(cwd, name), 'utf8')
      } catch (error) {
        if (error && error.code === 'ENOENT') return null
        throw error
      }
    },
    /** Writes a temp file next to the target, then renames it over the target, so a failure never leaves half a file. */
    writeEnv(name, text) {
      const target = join(cwd, name)
      const temp = `${target}.tmp-${process.pid}`
      try {
        writeFileSync(temp, text, { mode: 0o600 })
        renameSync(temp, target)
      } catch (error) {
        rmSync(temp, { force: true })
        throw error
      }
    },
    writeTemp(name, content) {
      mkdirSync(tmpDir, { recursive: true })
      const folder = mkdtempSync(join(tmpDir, 'aws-setup-'))
      const path = join(folder, name)
      writeFileSync(path, content, { mode: 0o600 })
      return path
    },
    removeTemp(path) {
      const folder = join(path, '..')
      rmSync(folder, { recursive: true, force: true })
    },
    exists: (path) => existsSync(path),
    /** SHA-256 of a file in base64: the form Lambda reports as `CodeSha256`. */
    sha256Base64: (path) => createHash('sha256').update(readFileSync(path)).digest('base64'),
  }
}

// --- env file ----------------------------------------------------------------------------------------------------

/** Replaces the keys in `updates`, keeps every other line, appends missing keys, ends with a newline. */
export function mergeEnv(text, updates) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text === '' ? [] : text.split(/\r?\n/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  const pending = new Map(Object.entries(updates))
  const out = []
  for (const line of lines) {
    const key = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1]
    if (key !== undefined && key in updates) {
      if (pending.has(key)) {
        out.push(`${key}=${updates[key]}`)
        pending.delete(key)
      } // else: a duplicate of a replaced key is dropped
    } else {
      out.push(line)
    }
  }
  for (const [key, value] of pending) out.push(`${key}=${value}`)
  return out.join(eol) + eol
}

/** The value of `key` in an env file text, or undefined. Quotes around the value are removed. */
export function readEnvValue(text, key) {
  if (text === null || text === undefined) return undefined
  let value
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line)
    if (m && m[1] === key) value = m[2].trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return value === '' ? undefined : value
}

// --- documents ---------------------------------------------------------------------------------------------------

/** `bucketPlan(options)`: the buckets (with roles), the IAM user, the env file and the variables it gets. */
export function bucketPlan(options) {
  const { bucket, dev, region } = options
  const buckets = dev
    ? [
        { name: `${bucket}-dev`, role: 'dev' },
        { name: `${bucket}-test`, role: 'test' },
      ]
    : [{ name: bucket, role: 'prod' }]
  return {
    buckets,
    user: dev ? 'promptpit-dev' : 'promptpit-app',
    envFile: dev ? '.env.local' : '.env.production.local',
    vars: dev
      ? { AWS_REGION: region, S3_BUCKET: `${bucket}-dev`, S3_TEST_BUCKET: `${bucket}-test` }
      : { AWS_REGION: region, S3_BUCKET: bucket },
    region,
  }
}

export function lifecycleConfig(role) {
  const rules = [
    { ID: 'expire-unattached', Status: 'Enabled', Filter: { Tag: { Key: 'state', Value: 'unattached' } }, Expiration: { Days: 1 } },
    // The staging prefix the browser POSTs to (`uploads/<id>`): `complete` copies a checked object to media/ and deletes it; an
    // abandoned or refused one expires here after a day, tagged or not.
    { ID: 'expire-uploads', Status: 'Enabled', Filter: { Prefix: 'uploads/' }, Expiration: { Days: 1 } },
    { ID: 'abort-multipart', Status: 'Enabled', Filter: { Prefix: '' }, AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 } },
  ]
  if (role === 'test') rules.push({ ID: 'expire-all', Status: 'Enabled', Filter: { Prefix: '' }, Expiration: { Days: 1 } })
  return { Rules: rules }
}

/** POST from the app origin only. `-test` has none (null). */
export function corsConfig(role, origin) {
  if (role === 'test') return null
  const origins = role === 'dev' ? ['http://localhost:5173', 'http://localhost:5174'] : [origin]
  return { CORSRules: [{ AllowedOrigins: origins, AllowedMethods: ['POST'], AllowedHeaders: ['*'], MaxAgeSeconds: 3000 }] }
}

const OBJECT_ACTIONS = ['s3:PutObject', 's3:GetObject', 's3:DeleteObject', 's3:PutObjectTagging', 's3:GetObjectTagging']

/**
 * Least privilege: object access under uploads/ (the presigned POST target: the signer needs PutObject and PutObjectTagging;
 * `complete` reads, copies from and deletes there), media/ (the copy's destination, and reads) and thumbs/ (and test/ on
 * -test), list limited by prefix. IAM cannot tell a copy from a POST, so media/ keeps PutObject; what keeps the browser off
 * media/ is that the signed POST policy names the exact key `uploads/<id>`.
 */
export function userPolicy(plan) {
  const objectArns = []
  const listStatements = []
  for (const { name, role } of plan.buckets) {
    objectArns.push(`arn:aws:s3:::${name}/uploads/*`, `arn:aws:s3:::${name}/media/*`, `arn:aws:s3:::${name}/thumbs/*`)
    // uploads/* too: S3 answers 403 instead of 404 for a missing key when the caller may not list its prefix, and the
    // server's checks on a staging key (not arrived yet, a lost copy race) rely on the 404.
    const prefixes = ['media/*', 'thumbs/*', 'uploads/*']
    if (role === 'test') {
      objectArns.push(`arn:aws:s3:::${name}/test/*`)
      prefixes.push('test/*')
    }
    listStatements.push({
      Sid: `List${listStatements.length + 1}`,
      Effect: 'Allow',
      Action: 's3:ListBucket',
      Resource: `arn:aws:s3:::${name}`,
      Condition: { StringLike: { 's3:prefix': prefixes } },
    })
  }
  return {
    Version: '2012-10-17',
    Statement: [{ Sid: 'Objects', Effect: 'Allow', Action: OBJECT_ACTIONS, Resource: objectArns }, ...listStatements],
  }
}

const budgetDocs = (email) => ({
  budget: {
    BudgetName: BUDGET_NAME,
    BudgetType: 'COST',
    TimeUnit: 'MONTHLY',
    BudgetLimit: { Amount: '0.01', Unit: 'USD' },
    // Credits and refunds are not netted off: use paid from credits still alerts (owner rule: free tier only).
    CostTypes: { IncludeCredit: false, IncludeRefund: false },
  },
  notifications: [
    {
      Notification: { NotificationType: 'ACTUAL', ComparisonOperator: 'GREATER_THAN', Threshold: 100, ThresholdType: 'PERCENTAGE' },
      Subscribers: [{ SubscriptionType: 'EMAIL', Address: email }],
    },
  ],
})

// --- the thumbnail Lambda documents ------------------------------------------------------------------------------

/** The buckets that get the trigger: production, or -dev. Never -test (there `thumb` stays 'none'). */
export const triggerBuckets = (plan) => plan.buckets.filter((b) => b.role !== 'test').map((b) => b.name)

export const lambdaTrustPolicy = () => ({
  Version: '2012-10-17',
  Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
})

/** The names of this run's Lambda, role and log group, the bucket it serves and the other environment's bucket. */
export function lambdaNames(options) {
  const fn = options.dev ? 'promptpit-thumbnails-dev' : 'promptpit-thumbnails'
  return {
    fn,
    role: `${fn}-role`,
    logGroup: `/aws/lambda/${fn}`,
    bucket: options.dev ? `${options.bucket}-dev` : options.bucket,
    otherBucket: options.dev ? options.bucket : `${options.bucket}-dev`,
  }
}

/** `infra/s3/iam-lambda-policy.json` for the one bucket this run's Lambda serves (never the other environment's). */
export const lambdaRolePolicy = (options) => renderLambdaPolicy(readLambdaPolicyTemplate(), lambdaNames(options).bucket)

export const lambdaArns = (options, account) => {
  const n = lambdaNames(options)
  return {
    role: `arn:aws:iam::${account}:role/${n.role}`,
    fn: `arn:aws:lambda:${options.region}:${account}:function:${n.fn}`,
  }
}

/** A permission statement exactly as `add-permission` makes it for this bucket and account. */
export const permissionOk = (s, bucket, account) =>
  s !== undefined &&
  s.Effect === 'Allow' &&
  s.Principal?.Service === 's3.amazonaws.com' &&
  s.Action === 'lambda:InvokeFunction' &&
  s.Condition?.ArnLike?.['AWS:SourceArn'] === `arn:aws:s3:::${bucket}` &&
  s.Condition?.StringEquals?.['AWS:SourceAccount'] === account

const removePermissionHint = (options, fn, sid) =>
  `aws lambda remove-permission --function-name ${fn} --statement-id ${sid}${options.profile ? ` --profile ${options.profile}` : ''} --region ${options.region}`

export const permissionId = (bucket) => `s3-invoke-${bucket}`

export const triggerConfig = (functionArn) => ({
  Id: TRIGGER_ID,
  LambdaFunctionArn: functionArn,
  Events: TRIGGER_EVENTS,
  Filter: { Key: { FilterRules: [{ Name: 'prefix', Value: TRIGGER_PREFIX }] } },
})

/** S3 answers the rule name as "Prefix" and accepts "prefix": compare without the case. */
function triggerOk(entry, functionArn) {
  const rules = entry?.Filter?.Key?.FilterRules ?? []
  return (
    entry?.LambdaFunctionArn === functionArn &&
    sameJson([...(entry.Events ?? [])].sort(), TRIGGER_EVENTS) &&
    rules.length === 1 &&
    String(rules[0].Name).toLowerCase() === 'prefix' &&
    rules[0].Value === TRIGGER_PREFIX
  )
}

/** The bucket's notification settings with ours in place of any older entry for this function. Other entries stay. */
export function mergeNotification(existing, functionArn) {
  const others = (existing?.LambdaFunctionConfigurations ?? []).filter((c) => c.Id !== TRIGGER_ID && c.LambdaFunctionArn !== functionArn)
  return { ...existing, LambdaFunctionConfigurations: [...others, triggerConfig(functionArn)] }
}

// --- running the CLI ---------------------------------------------------------------------------------------------

/** A document argument: written to a temp file and passed as `file://<path>`. */
const doc = (name, json) => ({ doc: name, json })
const isDoc = (arg) => typeof arg === 'object' && arg !== null && 'doc' in arg

function describeArgs(args, profile) {
  const shown = args.map((arg) => (isDoc(arg) ? `file://<${arg.doc}>` : /\s/.test(arg) ? JSON.stringify(arg) : arg))
  if (profile) shown.push('--profile', profile)
  return `aws ${shown.join(' ')}`
}

const INVALID_CHOICE = 'InvalidChoice'
const UPDATE_CLI = 'Update the AWS CLI v2 (this command needs a newer version).'

function errorCodeOf(stderr) {
  const code = /An error occurred \(([^)]+)\)/.exec(stderr)?.[1]
  if (code) return code
  return /Invalid choice/i.test(stderr) ? INVALID_CHOICE : null
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const firstLine = (text) => text.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? ''

function makeContext(options, deps) {
  const secrets = []
  const redact = (line) => secrets.reduce((text, secret) => text.split(secret).join('[redacted]'), String(line))
  const ctx = {
    options,
    deps,
    secrets,
    out: (line = '') => deps.stdout(redact(line)),
    err: (line = '') => deps.stderr(redact(line)),
    redact,
    /**
     * Runs one aws command. Returns `{ ok, code, data, detail, text }`. `code` is the AWS error code when it fails
     * ('InvalidChoice' for an old CLI, 'Unknown' otherwise); `detail` is then the first stderr line, redacted.
     */
    async run(args) {
      const temp = []
      try {
        const final = args.map((arg) => {
          if (!isDoc(arg)) return arg
          const path = deps.fs.writeTemp(arg.doc, JSON.stringify(arg.json))
          temp.push(path)
          return `file://${path}`
        })
        if (options.profile) final.push('--profile', options.profile)
        final.push('--output', 'json')
        const result = await deps.aws(final)
        let data = null
        if (result.code === 0 && result.stdout.trim() !== '') {
          try {
            data = JSON.parse(result.stdout)
          } catch {
            data = null
          }
        }
        return {
          ok: result.code === 0,
          code: result.code === 0 ? null : (errorCodeOf(result.stderr) ?? 'Unknown'),
          detail: result.code === 0 ? '' : redact(firstLine(result.stderr)),
          text: result.code === 0 ? result.stdout.trim() : '',
          data,
        }
      } finally {
        for (const path of temp) deps.fs.removeTemp(path)
      }
    },
  }
  return ctx
}

const s3 = (options, op, ...rest) => ['s3api', op, ...rest, '--region', options.region]
const global = (service, op, ...rest) => [service, op, ...rest, '--region', GLOBAL_REGION]
const regional = (options, service, op, ...rest) => [service, op, ...rest, '--region', options.region]

/** What to show for a failed call: the AWS code, or the first stderr line when there is no code. */
function describeError(result) {
  if (result.code === INVALID_CHOICE) return UPDATE_CLI
  if (result.code === 'Unknown' && result.detail) return result.detail
  return result.code ?? 'Unknown'
}

function stepFailed(step, result) {
  if (result.code === INVALID_CHOICE) return new SetupError(UPDATE_CLI)
  return new SetupError(`Step "${step}" failed: ${describeError(result)}`)
}

// --- the free check ----------------------------------------------------------------------------------------------

const NO_FREE_S3 = 'This account has no free S3. Images use the Neon store instead (design: DbBlobStore).'

function todayUtc(now) {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
}

function money(value) {
  if (value && typeof value === 'object' && 'amount' in value) return `${value.amount}${value.unit ? ` ${value.unit}` : ''}`
  return String(value)
}

/** Returns `{ legacyEnds }`: the date to record for a legacy account, else null. Throws `SetupError` to stop. */
async function freeCheck(ctx) {
  const { options, deps } = ctx
  const state = await ctx.run(global('freetier', 'get-account-plan-state'))
  if (state.code === INVALID_CHOICE) throw new SetupError(UPDATE_CLI)
  if (state.ok && state.data?.accountPlanType === 'FREE' && state.data?.accountPlanStatus === 'ACTIVE') {
    const credits = state.data.accountPlanRemainingCredits
    const ends = String(state.data.accountPlanExpirationDate ?? 'unknown').slice(0, 10)
    ctx.out(`Free check: Free plan is active. Credits left: ${credits === undefined ? 'unknown' : money(credits)}. Plan ends: ${ends}.`)
    return { legacyEnds: null }
  }
  const stop = (reason, hint = '') => {
    ctx.err(`Free check: ${reason}`)
    return new SetupError(hint ? `${NO_FREE_S3} ${hint}` : NO_FREE_S3)
  }
  const ends = options.freeTierEnds
  if (ends === undefined) throw stop('the account is not on an active Free plan, and --free-tier-ends is not given.')
  const today = todayUtc(deps.now)
  const endMs = Date.parse(`${ends}T00:00:00Z`)
  if (!(endMs > today)) throw stop(`--free-tier-ends ${ends} is not in the future.`)
  const usage = await ctx.run(global('freetier', 'get-free-tier-usage'))
  if (usage.code === INVALID_CHOICE) throw new SetupError(UPDATE_CLI)
  const offers = usage.ok && Array.isArray(usage.data?.freeTierUsages) ? usage.data.freeTierUsages : []
  const s3Offer = offers.some(
    (item) => /\b(s3|simple storage)\b/i.test(String(item.service ?? '')) && item.freeTierType === '12 Months Free',
  )
  if (!s3Offer) {
    throw stop(
      'the Free Tier API lists no Amazon S3 offer of type 12 Months Free.',
      'The Free Tier API lists an offer only after it has usage. Check S3 in the Billing console under Free Tier.',
    )
  }
  const days = Math.round((endMs - today) / DAY_MS)
  ctx.out(`Free check: legacy account with the 12 months S3 offer. Offer ends: ${ends} (${days} days).`)
  if (days < 30) {
    ctx.out(`Warning: the free S3 offer ends in ${days} days (${ends}). Move the images to another store before then.`)
  }
  return { legacyEnds: ends }
}

// --- reading the current state -----------------------------------------------------------------------------------

async function gatherState(ctx, plan, account, envText) {
  const { options } = ctx
  const buckets = {}
  for (const { name } of plan.buckets) {
    const head = await ctx.run(s3(options, 'head-bucket', '--bucket', name))
    if (head.ok) {
      const found = head.data?.BucketRegion
      if (found && found !== options.region) throw new SetupError(`Bucket ${name} is in ${found}, not ${options.region}. Pass --region ${found}.`)
      buckets[name] = 'exists'
    } else if (head.code === '301') {
      throw new SetupError(`Bucket ${name} is in another region than ${options.region}. Pass --region <its region>.`)
    } else if (head.code === '404' || head.code === 'NoSuchBucket' || head.code === 'NotFound') buckets[name] = 'new'
    else if (head.code === '403' || head.code === 'AccessDenied') {
      throw new SetupError(
        `No access to bucket ${name} (403). Another account owns that name, so choose another suffix. ` +
          `Or a service control policy blocks S3 in ${options.region} (for example an AWS Project that allows one region only): ` +
          'pass --region <the allowed region>, or use a profile of the account that owns the bucket.',
      )
    }
    else throw stepFailed(`head-bucket ${name}`, head)
  }
  const user = await ctx.run(global('iam', 'get-user', '--user-name', plan.user))
  if (!user.ok && user.code !== 'NoSuchEntity') throw stepFailed('get-user', user)
  const userExists = user.ok
  let keys = []
  if (userExists) {
    const listed = await ctx.run(global('iam', 'list-access-keys', '--user-name', plan.user))
    if (!listed.ok) throw stepFailed('list-access-keys', listed)
    keys = listed.data?.AccessKeyMetadata ?? []
  }
  const envKeyId = readEnvValue(envText, 'AWS_ACCESS_KEY_ID')
  const envSecret = readEnvValue(envText, 'AWS_SECRET_ACCESS_KEY')
  const keep = envKeyId !== undefined && envSecret !== undefined && keys.some((k) => k.AccessKeyId === envKeyId && k.Status === 'Active')
  if (!keep && keys.length >= 2) {
    throw new SetupError(`${plan.user} has 2 access keys. Delete the unused one in the IAM console, then run again.`)
  }
  const budget = await ctx.run(global('budgets', 'describe-budget', '--account-id', account, '--budget-name', BUDGET_NAME))
  if (!budget.ok && budget.code !== 'NotFoundException') throw stepFailed('describe-budget', budget)
  const foreignKeyId = !keep && envKeyId !== undefined && !keys.some((k) => k.AccessKeyId === envKeyId) ? envKeyId : null
  const lambda = await gatherLambdaState(ctx, plan, buckets)
  return { buckets, userExists, keep, keyId: keep ? envKeyId : null, foreignKeyId, budgetExists: budget.ok, lambda }
}

const parsePolicy = (text) => {
  if (typeof text !== 'string') return text ?? null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The role trusts only the Lambda service (the document `lambdaTrustPolicy` makes). */
function trustOk(document) {
  const statements = listOf(document?.Statement)
  return (
    statements.length === 1 &&
    statements[0].Effect === 'Allow' &&
    sameJson(listOf(statements[0].Principal?.Service), ['lambda.amazonaws.com']) &&
    sameJson(listOf(statements[0].Action), ['sts:AssumeRole'])
  )
}

/** Does the deployed function already have the settings this script sets? (The code is compared by hash.) */
function settingsMatch(config, roleArn) {
  return (
    config.Runtime === LAMBDA_RUNTIME &&
    config.Handler === LAMBDA_HANDLER &&
    config.Role === roleArn &&
    config.MemorySize === LAMBDA_MEMORY &&
    config.Timeout === LAMBDA_TIMEOUT
  )
}
/** Same zip (SHA-256, base64, as Lambda reports it) and the arm64 architecture, so there is no code to update. */
const codeMatches = (config, zipHash) => zipHash !== null && config.CodeSha256 === zipHash && sameJson(config.Architectures, ['arm64'])

/** The Lambda role, function, permissions, log group and bucket notifications that exist now. Reads only. */
async function gatherLambdaState(ctx, plan, buckets) {
  const { options } = ctx
  const n = lambdaNames(options)
  const role = await ctx.run(global('iam', 'get-role', '--role-name', n.role))
  if (!role.ok && role.code !== 'NoSuchEntity') throw stepFailed('get-role', role)
  const fn = await ctx.run(regional(options, 'lambda', 'get-function-configuration', '--function-name', n.fn))
  if (!fn.ok && fn.code !== 'ResourceNotFoundException') throw stepFailed('get-function-configuration', fn)
  const permissions = new Map()
  if (fn.ok) {
    const policy = await ctx.run(regional(options, 'lambda', 'get-policy', '--function-name', n.fn))
    if (policy.ok) {
      for (const statement of parsePolicy(policy.data?.Policy)?.Statement ?? []) permissions.set(statement.Sid, statement)
    } else if (policy.code !== 'ResourceNotFoundException') throw stepFailed('get-policy', policy)
  }
  // What the role has now, so each IAM write is skipped when it would change nothing (a new role has nothing to read).
  const roleState = { trust: false, policy: false, logsPolicy: false }
  if (role.ok) {
    roleState.trust = trustOk(role.data?.Role?.AssumeRolePolicyDocument)
    const pol = await ctx.run(global('iam', 'get-role-policy', '--role-name', n.role, '--policy-name', LAMBDA_POLICY_NAME))
    if (!pol.ok && pol.code !== 'NoSuchEntity') throw stepFailed('get-role-policy', pol)
    roleState.policy = pol.ok && sameJson(normalizePolicy(pol.data?.PolicyDocument), normalizePolicy(lambdaRolePolicy(options)))
    const attached = await ctx.run(global('iam', 'list-attached-role-policies', '--role-name', n.role))
    if (!attached.ok) throw stepFailed('list-attached-role-policies', attached)
    roleState.logsPolicy = (attached.data?.AttachedPolicies ?? []).some((p) => p.PolicyArn === BASIC_EXECUTION_ARN)
  }
  const groups = await ctx.run(regional(options, 'logs', 'describe-log-groups', '--log-group-name-prefix', n.logGroup))
  if (!groups.ok) throw stepFailed('describe-log-groups', groups)
  const group = (groups.data?.logGroups ?? []).find((g) => g.logGroupName === n.logGroup)
  const logGroup = group !== undefined
  const retentionOk = group?.retentionInDays === LAMBDA_LOG_DAYS
  const notifications = {}
  for (const bucket of triggerBuckets(plan)) {
    if (buckets[bucket] !== 'exists') {
      notifications[bucket] = {}
      continue
    }
    const got = await ctx.run(s3(options, 'get-bucket-notification-configuration', '--bucket', bucket))
    if (!got.ok) throw stepFailed(`get-bucket-notification-configuration ${bucket}`, got)
    notifications[bucket] = got.data ?? {}
  }
  return { roleExists: role.ok, roleState, functionExists: fn.ok, config: fn.ok ? (fn.data ?? {}) : null, permissions, logGroup, retentionOk, notifications }
}

// --- the write steps ---------------------------------------------------------------------------------------------

function buildActions(ctx, plan, state, legacyEnds) {
  const { options } = ctx
  const actions = []
  const add = (step, args, extra = {}) => actions.push({ step, args, ...extra })
  const created = { keyId: null, secret: null }

  for (const { name } of plan.buckets) {
    if (state.buckets[name] === 'exists') continue
    const location = options.region === 'us-east-1' ? [] : ['--create-bucket-configuration', `LocationConstraint=${options.region}`]
    add(`create-bucket ${name}`, s3(options, 'create-bucket', '--bucket', name, ...location), {
      tolerate: { BucketAlreadyOwnedByYou: true },
      taken: 'BucketAlreadyExists',
    })
  }
  for (const { name, role } of plan.buckets) {
    add(
      `put-public-access-block ${name}`,
      s3(
        options,
        'put-public-access-block',
        '--bucket',
        name,
        '--public-access-block-configuration',
        'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true',
      ),
    )
    add(
      `put-bucket-ownership-controls ${name}`,
      s3(options, 'put-bucket-ownership-controls', '--bucket', name, '--ownership-controls', doc('ownership.json', { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] })),
    )
    add(
      `put-bucket-encryption ${name}`,
      s3(
        options,
        'put-bucket-encryption',
        '--bucket',
        name,
        '--server-side-encryption-configuration',
        doc('encryption.json', { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }] }),
      ),
    )
    add(
      `put-bucket-lifecycle-configuration ${name}`,
      s3(options, 'put-bucket-lifecycle-configuration', '--bucket', name, '--lifecycle-configuration', doc('lifecycle.json', lifecycleConfig(role))),
    )
    const cors = corsConfig(role, options.origin)
    if (cors) add(`put-bucket-cors ${name}`, s3(options, 'put-bucket-cors', '--bucket', name, '--cors-configuration', doc('cors.json', cors)))
    else add(`delete-bucket-cors ${name}`, s3(options, 'delete-bucket-cors', '--bucket', name))
  }
  if (!state.userExists) {
    add(`create-user ${plan.user}`, global('iam', 'create-user', '--user-name', plan.user), { tolerate: { EntityAlreadyExists: true } })
  }
  add(
    `put-user-policy ${plan.user}`,
    global('iam', 'put-user-policy', '--user-name', plan.user, '--policy-name', POLICY_NAME, '--policy-document', doc('policy.json', userPolicy(plan))),
  )
  if (!state.keep) {
    add(`create-access-key ${plan.user}`, global('iam', 'create-access-key', '--user-name', plan.user), {
      onSuccess(data) {
        const key = data?.AccessKey
        if (!key?.AccessKeyId || !key?.SecretAccessKey) {
          throw new SetupError('Step "create-access-key" returned no key. The output is not shown, to keep the secret out of the log.')
        }
        created.keyId = key.AccessKeyId
        ctx.newKeyId = key.AccessKeyId
        created.secret = key.SecretAccessKey
        ctx.secrets.push(key.SecretAccessKey)
      },
    })
  }
  // The env file comes right after the key, so a later failure cannot lose the new secret.
  const names = [...Object.keys(plan.vars), ...(state.keep ? [] : ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']), ...(legacyEnds ? ['AWS_FREE_TIER_ENDS'] : [])]
  add(`write ${plan.envFile}`, null, {
    display: `write ${plan.envFile}: ${names.join(', ')} (values not shown)`,
    names,
    write() {
      const updates = { ...plan.vars }
      if (!state.keep) {
        updates.AWS_ACCESS_KEY_ID = created.keyId
        updates.AWS_SECRET_ACCESS_KEY = created.secret
      }
      if (legacyEnds) updates.AWS_FREE_TIER_ENDS = legacyEnds
      try {
        const before = ctx.deps.fs.readEnv(plan.envFile) ?? ''
        ctx.deps.fs.writeEnv(plan.envFile, mergeEnv(before, updates))
      } catch (error) {
        const reason = `Could not write ${plan.envFile} (${error?.code ?? 'Unknown'}).`
        // The key exists in AWS but its secret was never saved: the owner must delete it, or the 2-key limit blocks the next run.
        if (created.keyId) {
          throw new SetupError(`${reason} Delete access key ****${created.keyId.slice(-4)} of ${plan.user} in the IAM console, then run again.`)
        }
        throw new SetupError(reason)
      }
    },
  })
  if (!state.budgetExists) {
    const docs = budgetDocs(options.email)
    add(
      `create-budget ${BUDGET_NAME}`,
      ['budgets', 'create-budget', '--account-id', ctx.account, '--budget', doc('budget.json', docs.budget), '--notifications-with-subscribers', doc('notifications.json', docs.notifications), '--region', GLOBAL_REGION],
      { tolerate: { DuplicateRecordException: true } },
    )
  }
  addLambdaActions(ctx, plan, state, add)
  return actions
}

/** Step 6 (PLAN IM.23): role, function, log group, S3 permission and bucket trigger. */
function addLambdaActions(ctx, plan, state, add) {
  const { options } = ctx
  const n = lambdaNames(options)
  const arns = lambdaArns(options, ctx.account)
  const lambda = state.lambda
  const zip = `fileb://${ctx.deps.lambdaZip ?? LAMBDA_ZIP}`
  const trust = doc('trust.json', lambdaTrustPolicy())
  // Each IAM write is made only when the live value differs (a new role differs in every part).
  if (!lambda.roleExists) {
    add(
      `create-role ${n.role}`,
      global('iam', 'create-role', '--role-name', n.role, '--assume-role-policy-document', trust, '--description', 'Thumbnail Lambda of PromptPit'),
      { tolerate: { EntityAlreadyExists: true } },
    )
  } else if (!lambda.roleState.trust) {
    add(`update-assume-role-policy ${n.role}`, global('iam', 'update-assume-role-policy', '--role-name', n.role, '--policy-document', trust))
  }
  if (!lambda.roleState.policy) {
    add(
      `put-role-policy ${n.role}`,
      global('iam', 'put-role-policy', '--role-name', n.role, '--policy-name', LAMBDA_POLICY_NAME, '--policy-document', doc('lambda-policy.json', lambdaRolePolicy(options))),
    )
  }
  if (!lambda.roleState.logsPolicy) {
    add(`attach-role-policy ${n.role}`, global('iam', 'attach-role-policy', '--role-name', n.role, '--policy-arn', BASIC_EXECUTION_ARN))
  }
  const wait = (condition) => regional(options, 'lambda', 'wait', condition, '--function-name', n.fn)
  if (lambda.functionExists) {
    // Skip what is already done: the zip hash equals CodeSha256, the settings equal ours.
    if (!codeMatches(lambda.config, ctx.zipHash)) {
      add(
        `update-function-code ${n.fn}`,
        regional(options, 'lambda', 'update-function-code', '--function-name', n.fn, '--zip-file', zip, '--architectures', 'arm64'),
      )
      add(`wait function-updated-v2 ${n.fn}`, wait('function-updated-v2'))
    }
    if (!settingsMatch(lambda.config, arns.role)) {
      add(
        `update-function-configuration ${n.fn}`,
        regional(options, 'lambda', 'update-function-configuration', '--function-name', n.fn, '--runtime', LAMBDA_RUNTIME, '--handler', LAMBDA_HANDLER, '--role', arns.role, '--memory-size', String(LAMBDA_MEMORY), '--timeout', String(LAMBDA_TIMEOUT)),
      )
      add(`wait function-updated-v2 ${n.fn} (settings)`, wait('function-updated-v2'))
    }
  } else {
    // A role made a moment ago is not always assumable yet: Lambda answers InvalidParameterValueException until it is.
    add(
      `create-function ${n.fn}`,
      regional(options, 'lambda', 'create-function', '--function-name', n.fn, '--runtime', LAMBDA_RUNTIME, '--architectures', 'arm64', '--handler', LAMBDA_HANDLER, '--role', arns.role, '--memory-size', String(LAMBDA_MEMORY), '--timeout', String(LAMBDA_TIMEOUT), '--zip-file', zip),
      // Only when this run made the role, and only for the propagation message: any other bad parameter fails at once.
      lambda.roleExists ? {} : { retry: { code: 'InvalidParameterValueException', detail: /cannot be assumed by Lambda/i, times: PROPAGATION_RETRIES, delayMs: PROPAGATION_DELAY_MS } },
    )
    add(`wait function-active-v2 ${n.fn}`, wait('function-active-v2'))
  }
  if (!lambda.logGroup) {
    add(`create-log-group ${n.logGroup}`, regional(options, 'logs', 'create-log-group', '--log-group-name', n.logGroup), { tolerate: { ResourceAlreadyExistsException: true } })
  }
  if (!lambda.retentionOk) {
    add(`put-retention-policy ${n.logGroup}`, regional(options, 'logs', 'put-retention-policy', '--log-group-name', n.logGroup, '--retention-in-days', String(LAMBDA_LOG_DAYS)))
  }
  for (const bucket of triggerBuckets(plan)) {
    const existingPermission = lambda.permissions.get(permissionId(bucket))
    if (existingPermission !== undefined && !permissionOk(existingPermission, bucket, ctx.account)) {
      throw new SetupError(
        `Lambda permission ${permissionId(bucket)} exists but is not limited to ${bucket} of this account. Run ${removePermissionHint(options, n.fn, permissionId(bucket))}, then run again with --apply.`,
      )
    }
    if (existingPermission === undefined) {
      add(
        `add-permission ${permissionId(bucket)}`,
        regional(options, 'lambda', 'add-permission', '--function-name', n.fn, '--statement-id', permissionId(bucket), '--action', 'lambda:InvokeFunction', '--principal', 's3.amazonaws.com', '--source-arn', `arn:aws:s3:::${bucket}`, '--source-account', ctx.account),
        { tolerate: { ResourceConflictException: true } },
      )
    }
    const existing = lambda.notifications[bucket] ?? {}
    if (!isTriggerSet(existing, arns.fn)) {
      add(
        `put-bucket-notification-configuration ${bucket}`,
        s3(options, 'put-bucket-notification-configuration', '--bucket', bucket, '--notification-configuration', doc('notification.json', mergeNotification(existing, arns.fn))),
      )
    }
  }
}

/** Exactly one entry for our function, and it is correct. */
const isTriggerSet = (config, functionArn) => {
  const mine = (config?.LambdaFunctionConfigurations ?? []).filter((c) => c.LambdaFunctionArn === functionArn)
  return mine.length === 1 && triggerOk(mine[0], functionArn)
}

async function performAction(ctx, action) {
  if (action.write) {
    action.write()
    return
  }
  let result = await ctx.run(action.args)
  const retry = action.retry
  for (let n = 0; retry && !result.ok && result.code === retry.code && retry.detail.test(result.detail) && n < retry.times; n++) {
    ctx.out(`waiting for the new role to be ready (try ${n + 2} of ${retry.times + 1})`)
    await (ctx.deps.sleep ?? sleep)(retry.delayMs)
    result = await ctx.run(action.args)
  }
  if (result.ok) {
    if (action.onSuccess) action.onSuccess(result.data)
    return
  }
  if (action.taken && result.code === action.taken) throw new SetupError('That bucket name is taken. Choose another suffix.')
  if (action.tolerate?.[result.code]) return
  throw stepFailed(action.step, result)
}

// --- dry run and apply -------------------------------------------------------------------------------------------

async function planAndRun(ctx, plan, legacyEnds) {
  const { options } = ctx
  const n = lambdaNames(options)
  const zip = ctx.deps.lambdaZip ?? LAMBDA_ZIP
  // Before any write: the Lambda needs the built zip, and a half-finished setup is worse than none.
  if (!ctx.deps.fs.exists(zip)) throw new SetupError(`The Lambda zip is missing: ${zip}. Run npm run lambda:build, then run again.`)
  ctx.zipHash = ctx.deps.fs.sha256Base64(zip)
  const envText = ctx.deps.fs.readEnv(plan.envFile)
  const state = await gatherState(ctx, plan, ctx.account, envText)
  const apply = options.mode === 'apply'
  ctx.out(apply ? `Applying to ${plan.envFile === '.env.local' ? 'the dev and test buckets' : 'the production bucket'} in ${options.region}.` : 'Dry run: nothing is changed. Run again with --apply to do the steps below.')
  for (const { name } of plan.buckets) ctx.out(`Bucket ${name}: ${state.buckets[name] === 'exists' ? 'exists, will update settings' : 'new'}`)
  ctx.out(`IAM user ${plan.user}: ${state.userExists ? 'exists, will update its policy' : 'new'}`)
  ctx.out(`Access key: ${state.keep ? `keep ****${state.keyId.slice(-4)} (from ${plan.envFile})` : 'a new key will be created and written to the env file'}`)
  ctx.out(`Budget ${BUDGET_NAME}: ${state.budgetExists ? 'exists' : 'new'}`)
  if (state.foreignKeyId) {
    ctx.out(`Replacing AWS_ACCESS_KEY_ID ****${state.foreignKeyId.slice(-4)}, which is not a key of ${plan.user}.`)
  }
  const lambda = state.lambda
  ctx.out(`Lambda role ${n.role}: ${!lambda.roleExists ? 'new' : Object.values(lambda.roleState).every(Boolean) ? 'exists, unchanged' : 'exists, will update what differs'}`)
  if (!lambda.functionExists) ctx.out(`Lambda ${n.fn} in ${options.region}: new (code from ${zip})`)
  else {
    const code = codeMatches(lambda.config, ctx.zipHash) ? 'code unchanged' : 'will update its code'
    const settings = settingsMatch(lambda.config, lambdaArns(options, ctx.account).role) ? 'settings unchanged' : 'will update its settings'
    ctx.out(`Lambda ${n.fn} in ${options.region}: exists, ${code}, ${settings}`)
  }
  ctx.out(`Log group ${n.logGroup}: ${lambda.logGroup ? 'exists' : 'new'}, retention ${LAMBDA_LOG_DAYS} days`)
  const fnArn = lambdaArns(options, ctx.account).fn
  for (const bucket of triggerBuckets(plan)) {
    ctx.out(`Trigger on ${bucket} (${TRIGGER_EVENTS.join(', ')}, prefix ${TRIGGER_PREFIX}): ${isTriggerSet(lambda.notifications[bucket], fnArn) ? 'exists' : 'new'}`)
  }
  if (!state.keep) {
    // The CLI saves each command's output, secret included, in ~/.aws/cli/history when cli_history is enabled.
    const history = await ctx.run(['configure', 'get', 'cli_history'])
    if (history.ok && history.text === 'enabled') {
      const message = 'AWS CLI history is on, so the new secret would be saved to ~/.aws/cli/history. Run aws configure set cli_history disabled, then run again.'
      if (apply) throw new SetupError(message)
      ctx.out(`Warning: ${message}`)
    }
  }
  const actions = buildActions(ctx, plan, state, legacyEnds)
  if (!apply) {
    ctx.out('')
    ctx.out('Steps that --apply would run, in order:')
    actions.forEach((action, i) => ctx.out(`${String(i + 1).padStart(2)}. ${action.display ?? describeArgs(action.args, options.profile)}`))
    return
  }
  for (const action of actions) {
    await performAction(ctx, action)
    ctx.out(`done: ${action.step}`)
  }
  const envAction = actions.find((a) => a.write)
  ctx.out('')
  ctx.out(`Updated ${plan.envFile}: ${envAction.names.join(', ')} (values not shown).`)
  if (ctx.newKeyId) ctx.out(`New access key id: ****${ctx.newKeyId.slice(-4)} (the secret is in ${plan.envFile} only).`)
  if (!options.dev) ctx.out('Add AWS_REGION, S3_BUCKET, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY to the Render dashboard.')
  ctx.out('Next: npm run aws:setup -- <same arguments> --verify')
}

// --- verify ------------------------------------------------------------------------------------------------------

const sortDeep = (value) => {
  if (Array.isArray(value)) return value.map(sortDeep).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortDeep(value[k])]))
  return value
}
const normalizePolicy = (policy) => {
  const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v])
  const statements = (policy?.Statement ? list(policy.Statement) : []).map((s) => ({
    ...s,
    Action: list(s.Action),
    Resource: list(s.Resource),
    ...(s.Condition ? { Condition: sortDeep(Object.fromEntries(Object.entries(s.Condition).map(([op, c]) => [op, Object.fromEntries(Object.entries(c).map(([k, v]) => [k, list(v)]))]))) } : {}),
  }))
  return sortDeep({ Version: policy?.Version, Statement: statements })
}
const sameJson = (a, b) => JSON.stringify(sortDeep(a)) === JSON.stringify(sortDeep(b))

function ruleOk(rules, expected) {
  const found = rules.find((r) => r.ID === expected.ID)
  if (!found || found.Status !== 'Enabled') return false
  const tag = found.Filter?.Tag ?? found.Filter?.And?.Tags?.[0]
  if (expected.Filter.Tag) {
    if (tag?.Key !== expected.Filter.Tag.Key || tag?.Value !== expected.Filter.Tag.Value) return false
  } else if (tag || (found.Filter?.Prefix ?? '') !== (expected.Filter.Prefix ?? '')) return false
  if (expected.Expiration && found.Expiration?.Days !== expected.Expiration.Days) return false
  if (expected.AbortIncompleteMultipartUpload && found.AbortIncompleteMultipartUpload?.DaysAfterInitiation !== expected.AbortIncompleteMultipartUpload.DaysAfterInitiation) return false
  return true
}

async function verify(ctx, plan) {
  const { options } = ctx
  let failures = 0
  const report = (ok, what) => {
    if (!ok) failures++
    ctx.out(`${ok ? 'ok' : 'FAIL'} ${what}`)
  }
  const read = async (what, args) => {
    const r = await ctx.run(args)
    if (!r.ok) report(false, `${what} (${describeError(r)})`)
    return r
  }
  for (const { name, role } of plan.buckets) {
    const b = ['--bucket', name]
    const pab = await read(`${name}: public access block`, s3(options, 'get-public-access-block', ...b))
    if (pab.ok) {
      const c = pab.data?.PublicAccessBlockConfiguration ?? {}
      report(c.BlockPublicAcls === true && c.IgnorePublicAcls === true && c.BlockPublicPolicy === true && c.RestrictPublicBuckets === true, `${name}: public access block, all four on`)
    }
    const own = await read(`${name}: ownership`, s3(options, 'get-bucket-ownership-controls', ...b))
    if (own.ok) report(own.data?.OwnershipControls?.Rules?.[0]?.ObjectOwnership === 'BucketOwnerEnforced', `${name}: ownership is BucketOwnerEnforced`)
    const enc = await read(`${name}: encryption`, s3(options, 'get-bucket-encryption', ...b))
    if (enc.ok) report(enc.data?.ServerSideEncryptionConfiguration?.Rules?.[0]?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm === 'AES256', `${name}: encryption is SSE-S3 (AES256)`)
    const ver = await read(`${name}: versioning`, s3(options, 'get-bucket-versioning', ...b))
    if (ver.ok) report(ver.data?.Status !== 'Enabled', `${name}: versioning is not Enabled`)
    const life = await read(`${name}: lifecycle`, s3(options, 'get-bucket-lifecycle-configuration', ...b))
    if (life.ok) {
      const rules = life.data?.Rules ?? []
      for (const expected of lifecycleConfig(role).Rules) report(ruleOk(rules, expected), `${name}: lifecycle rule ${expected.ID}`)
      if (role !== 'test') report(!rules.some((r) => r.ID === 'expire-all'), `${name}: no expire-all rule`)
    }
    const cors = await ctx.run(s3(options, 'get-bucket-cors', ...b))
    const expectedCors = corsConfig(role, options.origin)
    if (expectedCors === null) report(!cors.ok && cors.code === 'NoSuchCORSConfiguration', `${name}: no CORS`)
    else if (!cors.ok) report(false, `${name}: CORS (${cors.code})`)
    else report(sameJson(cors.data?.CORSRules?.map(({ ID: _id, ExposeHeaders: _e, ...rule }) => rule), expectedCors.CORSRules), `${name}: CORS`)
  }
  const pol = await read(`${plan.user}: policy ${POLICY_NAME}`, global('iam', 'get-user-policy', '--user-name', plan.user, '--policy-name', POLICY_NAME))
  if (pol.ok) report(sameJson(normalizePolicy(pol.data?.PolicyDocument), normalizePolicy(userPolicy(plan))), `${plan.user}: policy ${POLICY_NAME} matches`)
  const envText = ctx.deps.fs.readEnv(plan.envFile)
  const keys = await read(`${plan.user}: access keys`, global('iam', 'list-access-keys', '--user-name', plan.user))
  if (keys.ok) {
    const envKeyId = readEnvValue(envText, 'AWS_ACCESS_KEY_ID')
    report(envKeyId !== undefined && (keys.data?.AccessKeyMetadata ?? []).some((k) => k.AccessKeyId === envKeyId && k.Status === 'Active'), `${plan.user}: an active access key matches AWS_ACCESS_KEY_ID in ${plan.envFile}`)
  }
  const budget = await read(`budget ${BUDGET_NAME}`, global('budgets', 'describe-budget', '--account-id', ctx.account, '--budget-name', BUDGET_NAME))
  if (budget.ok) report(true, `budget ${BUDGET_NAME} exists`)
  for (const [name, value] of Object.entries(plan.vars)) {
    report(readEnvValue(envText, name) === value, `${name} in ${plan.envFile} matches`)
  }
  await verifyLambda(ctx, plan, report, read)
  if (failures > 0) throw new SetupError(`${failures} check${failures === 1 ? '' : 's'} failed.`)
}

/** Can this policy resource name `bucket`? Any wildcard in the bucket part (before the first `/`) counts, and so does `*`. */
function reachesBucket(resource, bucket) {
  const r = String(resource)
  const prefix = 'arn:aws:s3:::'
  if (!r.startsWith(prefix)) return /[*?]/.test(r)
  const part = r.slice(prefix.length).split('/')[0]
  return /[*?]/.test(part) || part === bucket
}

const listOf = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v])

/** The thumbnail Lambda: role, function settings, log retention, S3 permission and the bucket triggers. Reads only. */
async function verifyLambda(ctx, plan, report, read) {
  const { options } = ctx
  const n = lambdaNames(options)
  const arns = lambdaArns(options, ctx.account)
  const role = await read(`Lambda role ${n.role}`, global('iam', 'get-role', '--role-name', n.role))
  if (role.ok) {
    report(trustOk(role.data?.Role?.AssumeRolePolicyDocument), `Lambda role ${n.role}: only lambda.amazonaws.com may assume it`)
  }
  const pol = await read(`Lambda role policy ${LAMBDA_POLICY_NAME}`, global('iam', 'get-role-policy', '--role-name', n.role, '--policy-name', LAMBDA_POLICY_NAME))
  if (pol.ok) {
    report(sameJson(normalizePolicy(pol.data?.PolicyDocument), normalizePolicy(lambdaRolePolicy(options))), `Lambda role policy ${LAMBDA_POLICY_NAME} matches`)
    const reaches = listOf(pol.data?.PolicyDocument?.Statement).some(
      (st) => st.NotResource !== undefined || listOf(st.Resource).some((r) => reachesBucket(r, n.otherBucket)),
    )
    report(!reaches, `Lambda role policy: no access to ${n.otherBucket}`)
  }
  const inline = await read('Lambda role inline policies', global('iam', 'list-role-policies', '--role-name', n.role))
  if (inline.ok) report(sameJson(inline.data?.PolicyNames, [LAMBDA_POLICY_NAME]), `Lambda role: only the inline policy ${LAMBDA_POLICY_NAME}`)
  const attached = await read('Lambda role managed policies', global('iam', 'list-attached-role-policies', '--role-name', n.role))
  if (attached.ok) {
    report(sameJson((attached.data?.AttachedPolicies ?? []).map((p) => p.PolicyArn), [BASIC_EXECUTION_ARN]), `Lambda role has only AWSLambdaBasicExecutionRole attached`)
  }
  const fn = await read(`Lambda ${n.fn}`, regional(options, 'lambda', 'get-function-configuration', '--function-name', n.fn))
  if (fn.ok) {
    const c = fn.data ?? {}
    report(c.PackageType === 'Zip', `Lambda ${n.fn}: package type is Zip`)
    report(c.Runtime === LAMBDA_RUNTIME, `Lambda ${n.fn}: runtime is ${LAMBDA_RUNTIME}`)
    report(sameJson(c.Architectures, ['arm64']), `Lambda ${n.fn}: architecture is arm64`)
    report(c.MemorySize === LAMBDA_MEMORY, `Lambda ${n.fn}: memory is ${LAMBDA_MEMORY} MB`)
    report(c.Timeout === LAMBDA_TIMEOUT, `Lambda ${n.fn}: timeout is ${LAMBDA_TIMEOUT} s`)
    report(c.Handler === LAMBDA_HANDLER, `Lambda ${n.fn}: handler is ${LAMBDA_HANDLER}`)
    report(c.Role === arns.role, `Lambda ${n.fn}: runs as ${n.role}`)
    // Not a pass or fail: the zip may be newer than the deployed code on purpose.
    const zip = ctx.deps.lambdaZip ?? LAMBDA_ZIP
    if (ctx.deps.fs.exists(zip) && c.CodeSha256) {
      const same = ctx.deps.fs.sha256Base64(zip) === c.CodeSha256
      ctx.out(`info Lambda ${n.fn}: deployed code ${same ? 'matches' : 'differs from'} ${zip}`)
    }
  }
  const groups = await read(`log group ${n.logGroup}`, regional(options, 'logs', 'describe-log-groups', '--log-group-name-prefix', n.logGroup))
  if (groups.ok) {
    const group = (groups.data?.logGroups ?? []).find((g) => g.logGroupName === n.logGroup)
    report(group?.retentionInDays === LAMBDA_LOG_DAYS, `log group ${n.logGroup}: retention is ${LAMBDA_LOG_DAYS} days`)
  }
  const policy = await ctx.run(regional(options, 'lambda', 'get-policy', '--function-name', n.fn))
  if (!policy.ok && policy.code !== 'ResourceNotFoundException') report(false, `Lambda permissions (${describeError(policy)})`)
  const statements = policy.ok ? (parsePolicy(policy.data?.Policy)?.Statement ?? []) : []
  for (const bucket of triggerBuckets(plan)) {
    const sid = permissionId(bucket)
    const s = statements.find((statement) => statement.Sid === sid)
    const ok = permissionOk(s, bucket, ctx.account)
    report(ok, `Lambda permission ${sid}: only ${bucket} of this account may invoke it`)
    // --apply keeps a statement with this id, so the owner removes the wrong one first.
    if (!ok && s !== undefined) ctx.out(`  Fix: ${removePermissionHint(options, n.fn, sid)}, then run with --apply.`)
  }
  for (const { name, role: bucketRole } of plan.buckets) {
    const got = await read(`${name}: notifications`, s3(options, 'get-bucket-notification-configuration', '--bucket', name))
    if (!got.ok) continue
    const entries = got.data?.LambdaFunctionConfigurations ?? []
    const mine = entries.filter((c) => c.LambdaFunctionArn === arns.fn)
    // -test has none: not our Id, and not a function of either environment (promptpit-thumbnails, promptpit-thumbnails-dev).
    const thumbnail = (c) => c.Id === TRIGGER_ID || String(c.LambdaFunctionArn).includes(':function:promptpit-thumbnails')
    if (bucketRole === 'test') report(!entries.some(thumbnail), `${name}: no thumbnail trigger`)
    else report(mine.length === 1 && triggerOk(mine[0], arns.fn), `${name}: trigger is ${TRIGGER_EVENTS.join(', ')} on prefix ${TRIGGER_PREFIX} only`)
  }
}

// --- entry -------------------------------------------------------------------------------------------------------

/**
 * Runs the whole setup. `deps`: `aws(args) -> { code, stdout, stderr }`, `fs` (see `createNodeFs`), `now`, `stdout`,
 * `stderr`. Returns the exit code (0 or 1).
 */
export async function runSetup(options, deps) {
  const ctx = makeContext(options, deps)
  try {
    const identity = await ctx.run(global('sts', 'get-caller-identity'))
    if (!identity.ok || !identity.data?.Account) throw new SetupError('Run aws configure (or pass --profile).')
    ctx.account = identity.data.Account
    ctx.out(`Signed in as ${identity.data.Arn ?? 'an AWS user'}`)
    if (String(identity.data.Arn ?? '').endsWith(':root')) {
      ctx.out('Warning: you are signed in as the account root user. Use an IAM admin user instead.')
    }
    const { legacyEnds } = await freeCheck(ctx)
    const plan = bucketPlan(options)
    if (options.mode === 'verify') await verify(ctx, plan)
    else await planAndRun(ctx, plan, legacyEnds)
    return 0
  } catch (error) {
    if (error instanceof SetupError) {
      ctx.err(error.message)
      return 1
    }
    ctx.err(`aws:setup failed: ${error instanceof Error ? error.constructor.name : 'unknown error'}`)
    return 1
  }
}
