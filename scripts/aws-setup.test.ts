import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  bucketPlan,
  corsConfig,
  createNodeFs,
  findAwsCli,
  lifecycleConfig,
  mergeEnv,
  parseArgs,
  runSetup,
  userPolicy,
  // @ts-expect-error plain .mjs without declarations
} from './aws-setup-lib.mjs'
// @ts-expect-error plain .mjs without declarations
import { readLambdaPolicyTemplate, renderLambdaPolicy } from './infra-s3-lib.mjs'

type Result = { code: number; stdout: string; stderr: string }
type Handler = (args: string[]) => Result | object
type Call = { key: string; args: string[]; docs: Record<string, unknown> }

const SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYSECRETKEY'
const KEY_ID = 'AKIAIOSFODNN7ABCD'
const ACCOUNT = '123456789012'

const fail = (code: string, operation = 'Something', message = 'nope'): Result => ({
  code: 254,
  stdout: '',
  stderr: `\nAn error occurred (${code}) when calling the ${operation} operation: ${message}`,
})
const NOT_ASSUMABLE = 'The role defined for the function cannot be assumed by Lambda.'

/** The first two words of an aws command are the service and the operation. */
const keyOf = (args: string[]) => `${args[0]} ${args[1]}`

const READ_ONLY = new Set([
  'sts get-caller-identity',
  'freetier get-account-plan-state',
  'freetier get-free-tier-usage',
  's3api head-bucket',
  'iam get-user',
  'iam list-access-keys',
  'budgets describe-budget',
  'configure get',
  'iam get-role',
  'iam get-role-policy',
  'iam list-attached-role-policies',
  'lambda get-function-configuration',
  'lambda get-policy',
  'logs describe-log-groups',
  's3api get-bucket-notification-configuration',
])

/** An account with nothing set up, on the Free plan. */
function emptyAccount(): Record<string, Handler> {
  return {
    'sts get-caller-identity': () => ({ Account: ACCOUNT, Arn: `arn:aws:iam::${ACCOUNT}:user/owner` }),
    'freetier get-account-plan-state': () => ({
      accountPlanType: 'FREE',
      accountPlanStatus: 'ACTIVE',
      accountPlanRemainingCredits: { amount: 100, unit: 'USD' },
      accountPlanExpirationDate: '2027-06-11T00:00:00Z',
    }),
    's3api head-bucket': () => fail('404', 'HeadBucket'),
    'iam get-user': () => fail('NoSuchEntity', 'GetUser'),
    'iam list-access-keys': () => ({ AccessKeyMetadata: [] }),
    'budgets describe-budget': () => fail('NotFoundException', 'DescribeBudget'),
    'iam get-role': () => fail('NoSuchEntity', 'GetRole'),
    'lambda get-function-configuration': () => fail('ResourceNotFoundException', 'GetFunctionConfiguration'),
    'lambda get-policy': () => fail('ResourceNotFoundException', 'GetPolicy'),
    'logs describe-log-groups': () => ({ logGroups: [] }),
    's3api get-bucket-notification-configuration': () => ({}),
    'iam create-access-key': () => ({
      AccessKey: { AccessKeyId: KEY_ID, SecretAccessKey: SECRET, Status: 'Active' },
    }),
  }
}

let dir: string
let tempDocs: string
let calls: Call[]
let stdout: string[]
let stderr: string[]
let written: Map<string, string>
let zipPresent: boolean
let zipHash: string
let sleeps: number[]
const ZIP = 'lambda/thumbnails/dist/thumbnails.zip'
const ZIP_HASH = 'c29tZS16aXAtaGFzaA=='

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aws-setup-test-'))
  tempDocs = join(dir, 'tmp')
  mkdirSync(tempDocs)
  calls = []
  stdout = []
  stderr = []
  written = new Map()
  zipPresent = true
  zipHash = ZIP_HASH
  sleeps = []
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** A runner that records each call, resolves `file://` documents to their content, and answers from `handlers`. */
function deps(handlers: Record<string, Handler>, now = new Date('2026-12-11T10:00:00Z')) {
  const real = createNodeFs({ cwd: dir, tmpDir: tempDocs })
  const fs = {
    ...real,
    exists: (path: string) => (path === ZIP ? zipPresent : real.exists(path)),
    sha256Base64: (path: string) => (path === ZIP ? zipHash : real.sha256Base64(path)),
    writeTemp(name: string, content: string) {
      const path = real.writeTemp(name, content)
      written.set(path, content)
      return path
    },
  }
  return {
    fs,
    now,
    lambdaZip: ZIP,
    sleep: async (ms: number) => {
      sleeps.push(ms)
    },
    stdout: (line: string) => stdout.push(line),
    stderr: (line: string) => stderr.push(line),
    async aws(args: string[]): Promise<Result> {
      const docs: Record<string, unknown> = {}
      for (const arg of args) {
        if (arg.startsWith('file://')) docs[arg] = JSON.parse(written.get(arg.slice('file://'.length)) ?? 'null')
      }
      const key = keyOf(args)
      calls.push({ key, args, docs })
      const handler = handlers[key]
      const answer = handler ? handler(args) : {}
      if (typeof (answer as Result).code === 'number') return answer as Result
      return { code: 0, stdout: JSON.stringify(answer), stderr: '' }
    },
  }
}

const dev = (extra: object = {}) =>
  parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'me@example.com', ...Object.entries(extra).flat().map(String)])

const prod = (extra: string[] = []) =>
  parseArgs(['--bucket', 'promptpit-abc', '--email', 'me@example.com', '--origin', 'https://app.example.com', ...extra])

const docsOf = (key: string) => calls.filter((c) => c.key === key).map((c) => Object.values(c.docs)[0])
const keys = () => calls.map((c) => c.key)

describe('parseArgs', () => {
  const base = ['--bucket', 'promptpit-abc', '--email', 'me@example.com']

  it('parses a dev dry run with defaults', () => {
    expect(parseArgs(['--dev', ...base])).toMatchObject({
      bucket: 'promptpit-abc',
      email: 'me@example.com',
      dev: true,
      region: 'eu-central-1',
      mode: 'dry',
    })
  })

  it('accepts --flag=value, --profile, --free-tier-ends and the apply and verify modes', () => {
    expect(parseArgs(['--dev', '--bucket=promptpit-abc', '--email=a@b.co', '--profile', 'me', '--apply'])).toMatchObject({
      profile: 'me',
      mode: 'apply',
    })
    expect(parseArgs(['--dev', ...base, '--verify', '--free-tier-ends', '2027-01-31'])).toMatchObject({
      mode: 'verify',
      freeTierEnds: '2027-01-31',
    })
  })

  it('checks the bucket name', () => {
    for (const bad of ['abc', 'promptpit-', 'promptpit-a', 'promptpit-ab', 'promptpit-ABC', 'promptpit-abc-', 'promptpit-a_b', `promptpit-${'a'.repeat(43)}`]) {
      expect(() => parseArgs(['--dev', '--bucket', bad, '--email', 'me@example.com'])).toThrow(/bucket/i)
    }
    expect(() => parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'me@example.com'])).not.toThrow()
    expect(() => parseArgs(['--dev', '--bucket', `promptpit-${'a'.repeat(42)}`, '--email', 'me@example.com'])).not.toThrow()
  })

  it('refuses a bucket that ends in -dev or -test', () => {
    expect(() => parseArgs(['--dev', '--bucket', 'promptpit-abc-dev', '--email', 'me@example.com'])).toThrow(/-dev|-test/)
    expect(() => parseArgs(['--dev', '--bucket', 'promptpit-abc-test', '--email', 'me@example.com'])).toThrow(/-dev|-test/)
  })

  it('needs --bucket and --email', () => {
    expect(() => parseArgs(['--dev', '--email', 'me@example.com'])).toThrow(/--bucket/)
    expect(() => parseArgs(['--dev', '--bucket', 'promptpit-abc'])).toThrow(/--email/)
    expect(() => parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'not-an-address'])).toThrow(/--email/)
  })

  it('needs --origin without --dev and refuses it with --dev', () => {
    expect(() => parseArgs(base)).toThrow(/--origin/)
    expect(() => parseArgs([...base, '--origin', 'http://app.example.com'])).toThrow(/--origin/)
    expect(() => parseArgs([...base, '--origin', 'https://app.example.com/path'])).toThrow(/--origin/)
    expect(parseArgs([...base, '--origin', 'https://app.example.com'])).toMatchObject({ dev: false, origin: 'https://app.example.com' })
    expect(() => parseArgs(['--dev', ...base, '--origin', 'https://app.example.com'])).toThrow(/--origin/)
  })

  it('refuses --apply together with --verify', () => {
    expect(() => parseArgs(['--dev', ...base, '--apply', '--verify'])).toThrow(/--apply/)
  })

  it('refuses unknown arguments, missing values and bad dates', () => {
    expect(() => parseArgs(['--dev', ...base, '--nope'])).toThrow(/--nope/)
    expect(() => parseArgs(['--dev', ...base, 'stray'])).toThrow(/stray/)
    expect(() => parseArgs(['--dev', ...base, '--region'])).toThrow(/--region/)
    expect(() => parseArgs(['--dev', ...base, '--free-tier-ends', '2027-13-40'])).toThrow(/--free-tier-ends/)
    expect(() => parseArgs(['--dev', ...base, '--region', 'Mars'])).toThrow(/--region/)
  })
})

describe('findAwsCli', () => {
  const none = { env: {}, platform: 'linux', probe: () => false, exists: () => false }

  it('prefers AWS_CLI, then PATH, then the Windows install folders', () => {
    expect(findAwsCli({ ...none, env: { AWS_CLI: '/x/aws' } })).toBe('/x/aws')
    expect(findAwsCli({ ...none, probe: (c: string) => c === 'aws' })).toBe('aws')
    const win = { ...none, platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' } }
    const local = 'C:\\Users\\me\\AppData\\Local\\Programs\\Amazon\\AWSCLIV2\\aws.exe'
    expect(findAwsCli({ ...win, exists: (p: string) => p === local })).toBe(local)
    const pf = 'C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe'
    expect(findAwsCli({ ...win, exists: (p: string) => p === pf })).toBe(pf)
  })

  it('returns null when nothing is found, and ignores the Windows folders elsewhere', () => {
    expect(findAwsCli(none)).toBeNull()
    expect(findAwsCli({ ...none, exists: () => true })).toBeNull()
    expect(findAwsCli({ ...none, platform: 'win32' })).toBeNull()
  })
})

describe('builders', () => {
  it('names the buckets', () => {
    expect(bucketPlan(dev()).buckets).toEqual([
      { name: 'promptpit-abc-dev', role: 'dev' },
      { name: 'promptpit-abc-test', role: 'test' },
    ])
    expect(bucketPlan(prod()).buckets).toEqual([{ name: 'promptpit-abc', role: 'prod' }])
    expect(bucketPlan(dev()).user).toBe('promptpit-dev')
    expect(bucketPlan(prod()).user).toBe('promptpit-app')
    expect(bucketPlan(dev()).envFile).toBe('.env.local')
    expect(bucketPlan(prod()).envFile).toBe('.env.production.local')
  })

  it('builds the lifecycle rules: expire-all only on -test, never a transition or versioning rule', () => {
    const ids = (role: string) => lifecycleConfig(role).Rules.map((r: { ID: string }) => r.ID)
    expect(ids('prod')).toEqual(['expire-unattached', 'expire-uploads', 'abort-multipart'])
    expect(ids('dev')).toEqual(['expire-unattached', 'expire-uploads', 'abort-multipart'])
    expect(ids('test')).toEqual(['expire-unattached', 'expire-uploads', 'abort-multipart', 'expire-all'])
    const rules = lifecycleConfig('test').Rules
    expect(rules[0]).toMatchObject({
      Status: 'Enabled',
      Filter: { Tag: { Key: 'state', Value: 'unattached' } },
      Expiration: { Days: 1 },
    })
    // The staging prefix: whatever the browser POSTed and `complete` did not move expires after a day, tagged or not.
    expect(rules[1]).toEqual({ ID: 'expire-uploads', Status: 'Enabled', Filter: { Prefix: 'uploads/' }, Expiration: { Days: 1 } })
    expect(rules[2]).toMatchObject({ AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 } })
    expect(rules[3]).toMatchObject({ Filter: { Prefix: '' }, Expiration: { Days: 1 } })
    expect(JSON.stringify(rules)).not.toMatch(/Noncurrent|Transition/)
  })

  it('keeps the multipart rule free of tags and the unattached rule free of a multipart action', () => {
    for (const role of ['prod', 'dev', 'test']) {
      for (const rule of lifecycleConfig(role).Rules) {
        if (rule.AbortIncompleteMultipartUpload) {
          expect(rule.Filter.Tag).toBeUndefined()
          expect(rule.Filter.And?.Tags).toBeUndefined()
        }
        if (rule.ID === 'expire-unattached') expect(rule.AbortIncompleteMultipartUpload).toBeUndefined()
      }
    }
  })

  it('builds CORS per bucket: production origin only, dev localhost, test none', () => {
    expect(corsConfig('prod', 'https://app.example.com')).toEqual({
      CORSRules: [{ AllowedOrigins: ['https://app.example.com'], AllowedMethods: ['POST'], AllowedHeaders: ['*'], MaxAgeSeconds: 3000 }],
    })
    expect(corsConfig('dev').CORSRules[0].AllowedOrigins).toEqual(['http://localhost:5173', 'http://localhost:5174'])
    expect(corsConfig('dev').CORSRules[0]).toMatchObject({ AllowedMethods: ['POST'], AllowedHeaders: ['*'], MaxAgeSeconds: 3000 })
    expect(corsConfig('test')).toBeNull()
  })

  const arnsOf = (policy: { Statement: { Resource: string | string[] }[] }) =>
    policy.Statement.flatMap((s) => (Array.isArray(s.Resource) ? s.Resource : [s.Resource]))
  const actionsOf = (policy: { Statement: { Action: string | string[] }[] }) =>
    policy.Statement.flatMap((s) => (Array.isArray(s.Action) ? s.Action : [s.Action]))

  it('gives the dev user only the dev and test buckets', () => {
    const policy = userPolicy(bucketPlan(dev()))
    const arns = arnsOf(policy)
    expect(arns.length).toBeGreaterThan(0)
    expect(arns).toContain('arn:aws:s3:::promptpit-abc-dev/media/*')
    expect(arns).toContain('arn:aws:s3:::promptpit-abc-dev/thumbs/*')
    expect(arns).toContain('arn:aws:s3:::promptpit-abc-dev/uploads/*')
    expect(arns).toContain('arn:aws:s3:::promptpit-abc-test/uploads/*')
    expect(arns).toContain('arn:aws:s3:::promptpit-abc-test/test/*')
    expect(arns).toContain('arn:aws:s3:::promptpit-abc-test')
    for (const arn of arns) expect(arn).toMatch(/^arn:aws:s3:::promptpit-abc-(dev|test)(\/|$)/)
    expect(arns).not.toContain('arn:aws:s3:::promptpit-abc')
    expect(arns).not.toContain('arn:aws:s3:::promptpit-abc/media/*')
  })

  it('gives the app user only the production bucket', () => {
    const arns = arnsOf(userPolicy(bucketPlan(prod())))
    expect(arns).toEqual(expect.arrayContaining([
        'arn:aws:s3:::promptpit-abc/media/*',
        'arn:aws:s3:::promptpit-abc/thumbs/*',
        'arn:aws:s3:::promptpit-abc/uploads/*',
        'arn:aws:s3:::promptpit-abc',
      ]))
    for (const arn of arns) {
      expect(arn).toMatch(/^arn:aws:s3:::promptpit-abc(\/|$)/)
      expect(arn).not.toMatch(/-dev|-test/)
    }
  })

  it('has no bare * resource, no s3:* action and only the listed actions', () => {
    for (const plan of [bucketPlan(dev()), bucketPlan(prod())]) {
      const policy = userPolicy(plan)
      expect(arnsOf(policy)).not.toContain('*')
      expect(JSON.stringify(policy)).not.toMatch(/"s3:\*"|"\*"/)
      expect(new Set(actionsOf(policy))).toEqual(
        new Set(['s3:PutObject', 's3:GetObject', 's3:DeleteObject', 's3:PutObjectTagging', 's3:GetObjectTagging', 's3:ListBucket']),
      )
    }
  })

  it('limits ListBucket by prefix', () => {
    const lists = userPolicy(bucketPlan(dev())).Statement.filter((s: { Action: string | string[] }) =>
      [s.Action].flat().includes('s3:ListBucket'),
    )
    expect(lists).toHaveLength(2)
    const test = lists.find((s: { Resource: string }) => s.Resource === 'arn:aws:s3:::promptpit-abc-test')
    const devStatement = lists.find((s: { Resource: string }) => s.Resource === 'arn:aws:s3:::promptpit-abc-dev')
    expect(test.Condition.StringLike['s3:prefix']).toEqual(['media/*', 'thumbs/*', 'uploads/*', 'test/*'])
    // uploads/* too: without ListBucket on a key's prefix S3 answers 403, not 404, for a missing key (the staging check needs the 404).
    expect(devStatement.Condition.StringLike['s3:prefix']).toEqual(['media/*', 'thumbs/*', 'uploads/*'])
  })
})

describe('mergeEnv', () => {
  it('keeps unrelated lines and comments, replaces old AWS values and ends with a newline', () => {
    const before = '# local settings\nFOO=1\n\nAWS_REGION=us-west-2\nBAR=two # note\nAWS_SECRET_ACCESS_KEY=old\n'
    const after = mergeEnv(before, { AWS_REGION: 'eu-central-1', AWS_SECRET_ACCESS_KEY: 'new', S3_BUCKET: 'b' })
    expect(after).toBe('# local settings\nFOO=1\n\nAWS_REGION=eu-central-1\nBAR=two # note\nAWS_SECRET_ACCESS_KEY=new\nS3_BUCKET=b\n')
  })

  it('adds the trailing newline, handles an empty file and keeps CRLF files CRLF', () => {
    expect(mergeEnv('', { A: '1' })).toBe('A=1\n')
    expect(mergeEnv('X=1', { A: '1' })).toBe('X=1\nA=1\n')
    expect(mergeEnv('X=1\r\nA=0\r\n', { A: '1' })).toBe('X=1\r\nA=1\r\n')
  })

  it('does not touch commented keys and drops duplicates of a replaced key', () => {
    expect(mergeEnv('# AWS_REGION=old\nAWS_REGION=a\nAWS_REGION=b\n', { AWS_REGION: 'c' })).toBe('# AWS_REGION=old\nAWS_REGION=c\n')
  })
})

describe('free check', () => {
  const usage = (type: string, service = 'Amazon Simple Storage Service') => ({
    freeTierUsages: [{ service, freeTierType: type, description: 'x' }],
  })
  const paid = (): Record<string, Handler> => ({
    ...emptyAccount(),
    'freetier get-account-plan-state': () => ({ accountPlanType: 'PAID', accountPlanStatus: 'ACTIVE' }),
  })

  it('goes on with a FREE and ACTIVE plan and prints the credits and the expiry', async () => {
    const code = await runSetup(dev(), deps(emptyAccount()))
    expect(code).toBe(0)
    const text = stdout.join('\n')
    expect(text).toContain('100')
    expect(text).toContain('2027-06-11')
    expect(calls.find((c) => c.key === 'freetier get-account-plan-state')?.args).toEqual(
      expect.arrayContaining(['--region', 'us-east-1']),
    )
  })

  it('is the first read after the identity check', async () => {
    await runSetup(dev(), deps(emptyAccount()))
    expect(keys().slice(0, 2)).toEqual(['sts get-caller-identity', 'freetier get-account-plan-state'])
  })

  it('stops for a PAID account without --free-tier-ends', async () => {
    expect(await runSetup(dev(), deps(paid()))).toBe(1)
    expect(stderr.join('\n')).toContain('This account has no free S3. Images use the Neon store instead (design: DbBlobStore).')
  })

  it('stops for a PAID account with a past date', async () => {
    const handlers = { ...paid(), 'freetier get-free-tier-usage': () => usage('12 Months Free') }
    const code = await runSetup(dev({ '--free-tier-ends': '2026-12-10' }), deps(handlers))
    expect(code).toBe(1)
    expect(stderr.join('\n')).toContain('This account has no free S3.')
    expect(keys()).not.toContain('s3api create-bucket')
  })

  it('stops for a PAID account with a future date but no S3 12 Months Free offer', async () => {
    for (const offer of [usage('Always Free'), usage('12 Months Free', 'Amazon Elastic Compute Cloud'), { freeTierUsages: [] }]) {
      stderr.length = 0
      const handlers = { ...paid(), 'freetier get-free-tier-usage': () => offer }
      expect(await runSetup(dev({ '--free-tier-ends': '2027-03-01' }), deps(handlers))).toBe(1)
      expect(stderr.join('\n')).toContain('This account has no free S3.')
    }
  })

  it('goes on for a PAID account with a future date and an S3 12 Months Free offer, and warns inside 30 days', async () => {
    const handlers = { ...paid(), 'freetier get-free-tier-usage': () => usage('12 Months Free') }
    expect(await runSetup(dev({ '--free-tier-ends': '2027-03-01' }), deps(handlers))).toBe(0)
    expect(stdout.join('\n')).toContain('2027-03-01')
    expect(stdout.join('\n')).not.toMatch(/warning/i)
    stdout.length = 0
    expect(await runSetup(dev({ '--free-tier-ends': '2026-12-25' }), deps(handlers))).toBe(0)
    expect(stdout.join('\n')).toMatch(/warning.*14 days/i)
  })

  it('adds the Billing console hint when no S3 offer is listed', async () => {
    const handlers = { ...paid(), 'freetier get-free-tier-usage': () => usage('Always Free') }
    expect(await runSetup(dev({ '--free-tier-ends': '2027-03-01' }), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain(
      'The Free Tier API lists an offer only after it has usage. Check S3 in the Billing console under Free Tier.',
    )
  })

  it('stops with the update hint when the CLI does not know the freetier command, and does not try the legacy path', async () => {
    const invalid = { code: 252, stdout: '', stderr: "aws: error: argument command: Invalid choice, valid choices are:\n\nacm | ..." }
    const handlers = { ...emptyAccount(), 'freetier get-account-plan-state': () => invalid, 'freetier get-free-tier-usage': () => usage('12 Months Free') }
    expect(await runSetup(dev({ '--free-tier-ends': '2027-03-01' }), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain('Update the AWS CLI v2 (this command needs a newer version).')
    expect(stderr.join('\n')).not.toContain('no free S3')
    expect(keys()).not.toContain('freetier get-free-tier-usage')
  })

  it('treats a refused free tier call like a legacy account', async () => {
    const handlers = {
      ...emptyAccount(),
      'freetier get-account-plan-state': () => fail('AccessDeniedException', 'GetAccountPlanState'),
      'freetier get-free-tier-usage': () => usage('12 Months Free'),
    }
    expect(await runSetup(dev(), deps(handlers))).toBe(1)
    expect(await runSetup(dev({ '--free-tier-ends': '2027-03-01' }), deps(handlers))).toBe(0)
  })

  it('writes AWS_FREE_TIER_ENDS to the env file on --apply for a legacy account only', async () => {
    const handlers = { ...paid(), 'freetier get-free-tier-usage': () => usage('12 Months Free') }
    expect(await runSetup(dev({ '--free-tier-ends': '2027-03-01' }), deps(handlers))).toBe(0)
    expect(() => readFileSync(join(dir, '.env.local'), 'utf8')).toThrow()
    const options = parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'me@example.com', '--free-tier-ends', '2027-03-01', '--apply'])
    expect(await runSetup(options, deps(handlers))).toBe(0)
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toContain('AWS_FREE_TIER_ENDS=2027-03-01\n')
    rmSync(join(dir, '.env.local'))
    expect(await runSetup(parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'me@example.com', '--apply']), deps(emptyAccount()))).toBe(0)
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).not.toContain('AWS_FREE_TIER_ENDS')
  })

  it('never calls a plan change', async () => {
    await runSetup(dev(), deps(paid()))
    expect(calls.every((c) => !/upgrade|update-account-plan/.test(c.args.join(' ')))).toBe(true)
  })
})

describe('identity', () => {
  it('stops with the configure hint when the caller identity fails', async () => {
    const handlers = { ...emptyAccount(), 'sts get-caller-identity': () => fail('InvalidClientTokenId') }
    expect(await runSetup(dev(), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain('Run aws configure (or pass --profile).')
    expect(keys()).toEqual(['sts get-caller-identity'])
  })

  it('passes --profile to every call', async () => {
    await runSetup(dev({ '--profile': 'owner' }), deps(emptyAccount()))
    expect(calls.length).toBeGreaterThan(3)
    for (const c of calls) {
      const at = c.args.indexOf('--profile')
      expect(at).toBeGreaterThan(-1)
      expect(c.args[at + 1]).toBe('owner')
    }
  })
})

describe('dry run', () => {
  it('runs read-only calls only and writes no file', async () => {
    expect(await runSetup(dev(), deps(emptyAccount()))).toBe(0)
    expect(calls.length).toBeGreaterThan(0)
    for (const c of calls) expect(READ_ONLY.has(c.key)).toBe(true)
    expect(readdirSync(dir).sort()).toEqual(['tmp'])
    expect(readdirSync(tempDocs)).toEqual([])
    expect(written.size).toBe(0)
  })

  it('prints a numbered list of the write commands and marks what exists', async () => {
    const handlers = { ...emptyAccount(), 's3api head-bucket': (a: string[]) => (a.includes('promptpit-abc-dev') ? {} : fail('404', 'HeadBucket')) }
    expect(await runSetup(dev(), deps(handlers))).toBe(0)
    const text = stdout.join('\n')
    expect(text).toContain('promptpit-abc-dev: exists, will update settings')
    expect(text).toContain('promptpit-abc-test: new')
    expect(text).toMatch(/^\s*1\. aws s3api create-bucket --bucket promptpit-abc-test /m)
    expect(text).not.toContain('create-bucket --bucket promptpit-abc-dev')
    expect(text).toContain('aws s3api put-public-access-block --bucket promptpit-abc-dev')
    expect(text).toContain('aws iam create-user --user-name promptpit-dev')
    expect(text).toContain('aws budgets create-budget')
    expect(text).toContain('Lambda role promptpit-thumbnails-dev-role: new')
    expect(text).toContain('Lambda promptpit-thumbnails-dev in eu-central-1: new')
    expect(text).toContain('.env.local')
    expect(text).not.toContain(SECRET)
  })

  it('shows what already exists on a fully set-up account', async () => {
    const handlers = fullAccount()
    expect(await runSetup(dev(), deps(handlers))).toBe(0)
    const text = stdout.join('\n')
    expect(text).toContain('IAM user promptpit-dev: exists')
    expect(text).toContain('promptpit-zero-spend: exists')
    expect(text).not.toContain('create-bucket')
    expect(text).not.toContain('create-user')
    expect(text).not.toContain('create-budget')
    expect(text).not.toContain('create-access-key')
  })
})

/** An account where everything exists and the env file holds the active key. */
function fullAccount(): Record<string, Handler> {
  writeFileSync(join(dir, '.env.local'), `AWS_ACCESS_KEY_ID=${KEY_ID}\nAWS_SECRET_ACCESS_KEY=${SECRET}\n`)
  return {
    ...emptyAccount(),
    's3api head-bucket': () => ({}),
    'iam get-user': () => ({ User: { UserName: 'promptpit-dev' } }),
    'iam list-access-keys': () => ({ AccessKeyMetadata: [{ AccessKeyId: KEY_ID, Status: 'Active', UserName: 'promptpit-dev' }] }),
    'budgets describe-budget': () => ({ Budget: { BudgetName: 'promptpit-zero-spend' } }),
    ...lambdaSetUp(['promptpit-abc-dev']),
  }
}

const REGION = 'eu-central-1'
// A --dev run owns promptpit-thumbnails-dev, a production run owns promptpit-thumbnails (owner decision 2026-12-13).
const FN = 'promptpit-thumbnails-dev'
const ROLE = 'promptpit-thumbnails-dev-role'
const FN_ARN = `arn:aws:lambda:${REGION}:${ACCOUNT}:function:${FN}`
const ROLE_ARN = `arn:aws:iam::${ACCOUNT}:role/${ROLE}`
const PROD_FN_ARN = `arn:aws:lambda:${REGION}:${ACCOUNT}:function:promptpit-thumbnails`
const PROD_ROLE_ARN = `arn:aws:iam::${ACCOUNT}:role/promptpit-thumbnails-role`
const BASIC = 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'
const TRUST = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }] }
const bucketOf = (a: string[]) => a[a.indexOf('--bucket') + 1] as string
/** What S3 answers for a correct trigger (it capitalises the rule name). */
const trigger = (over: Record<string, unknown> = {}, fnArn = FN_ARN) => ({
  Id: 'promptpit-thumbnails-media',
  LambdaFunctionArn: fnArn,
  Events: ['s3:ObjectCreated:*'],
  Filter: { Key: { FilterRules: [{ Name: 'Prefix', Value: 'media/' }] } },
  ...over,
})
const permissionStatement = (bucket: string, over: Record<string, unknown> = {}, fnArn = FN_ARN) => ({
  Sid: `s3-invoke-${bucket}`,
  Effect: 'Allow',
  Principal: { Service: 's3.amazonaws.com' },
  Action: 'lambda:InvokeFunction',
  Resource: fnArn,
  Condition: { StringEquals: { 'AWS:SourceAccount': ACCOUNT }, ArnLike: { 'AWS:SourceArn': `arn:aws:s3:::${bucket}` } },
  ...over,
})
const rolePolicyFor = (bucket = 'promptpit-abc-dev') => renderLambdaPolicy(readLambdaPolicyTemplate(), bucket)
const functionConfig = (over: Record<string, unknown> = {}) => ({
  FunctionName: FN,
  PackageType: 'Zip',
  CodeSha256: ZIP_HASH,
  Runtime: 'nodejs26.x',
  Architectures: ['arm64'],
  MemorySize: 512,
  Timeout: 15,
  Handler: 'index.handler',
  Role: ROLE_ARN,
  State: 'Active',
  ...over,
})

/** The Lambda, its role, log group, permissions and triggers all set up correctly (triggers on the given buckets). */
function lambdaSetUp(triggered: string[], prod = false): Record<string, Handler> {
  const fnArn = prod ? PROD_FN_ARN : FN_ARN
  const name = prod ? 'promptpit-thumbnails' : FN
  const bucket = prod ? 'promptpit-abc' : 'promptpit-abc-dev'
  return {
    'iam get-role': () => ({ Role: { RoleName: `${name}-role`, AssumeRolePolicyDocument: TRUST } }),
    'iam get-role-policy': () => ({ PolicyDocument: rolePolicyFor(bucket) }),
    'iam list-attached-role-policies': () => ({ AttachedPolicies: [{ PolicyName: 'AWSLambdaBasicExecutionRole', PolicyArn: BASIC }] }),
    'iam list-role-policies': () => ({ PolicyNames: ['promptpit-thumbnails-s3'] }),
    'lambda get-function-configuration': () => functionConfig({ FunctionName: name, Role: prod ? PROD_ROLE_ARN : ROLE_ARN }),
    'lambda get-policy': () => ({
      Policy: JSON.stringify({ Version: '2012-10-17', Id: 'default', Statement: triggered.map((b) => permissionStatement(b, {}, fnArn)) }),
    }),
    'logs describe-log-groups': () => ({ logGroups: [{ logGroupName: `/aws/lambda/${name}`, retentionInDays: 3 }] }),
    's3api get-bucket-notification-configuration': (a) => (triggered.includes(bucketOf(a)) ? { LambdaFunctionConfigurations: [trigger({}, fnArn)] } : {}),
  }
}

const applyDev = (extra: string[] = []) =>
  parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'me@example.com', '--apply', ...extra])

describe('apply', () => {
  it('on an empty account creates first, then applies settings, in order', async () => {
    expect(await runSetup(applyDev(), deps(emptyAccount()))).toBe(0)
    const writes = keys().filter((k) => !READ_ONLY.has(k))
    expect(writes).toEqual([
      's3api create-bucket',
      's3api create-bucket',
      's3api put-public-access-block',
      's3api put-bucket-ownership-controls',
      's3api put-bucket-encryption',
      's3api put-bucket-lifecycle-configuration',
      's3api put-bucket-cors',
      's3api put-public-access-block',
      's3api put-bucket-ownership-controls',
      's3api put-bucket-encryption',
      's3api put-bucket-lifecycle-configuration',
      's3api delete-bucket-cors',
      'iam create-user',
      'iam put-user-policy',
      'iam create-access-key',
      'budgets create-budget',
      'iam create-role',
      'iam put-role-policy',
      'iam attach-role-policy',
      'lambda create-function',
      'lambda wait',
      'logs create-log-group',
      'logs put-retention-policy',
      'lambda add-permission',
      's3api put-bucket-notification-configuration',
    ])
    const created = calls.filter((c) => c.key === 's3api create-bucket').map((c) => c.args[c.args.indexOf('--bucket') + 1])
    expect(created).toEqual(['promptpit-abc-dev', 'promptpit-abc-test'])
  })

  it('creates the bucket with a LocationConstraint, except in us-east-1', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    const create = calls.find((c) => c.key === 's3api create-bucket')!
    expect(create.args.join(' ')).toContain('LocationConstraint=eu-central-1')
    calls = []
    await runSetup(applyDev(['--region', 'us-east-1']), deps(emptyAccount()))
    const east = calls.find((c) => c.key === 's3api create-bucket')!
    expect(east.args).not.toContain('--create-bucket-configuration')
    expect(east.args.join(' ')).not.toContain('LocationConstraint')
    expect(east.args).toEqual(expect.arrayContaining(['--region', 'us-east-1']))
  })

  it('sends the settings documents', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    const pab = calls.find((c) => c.key === 's3api put-public-access-block')!
    expect(pab.args.join(' ')).toMatch(/BlockPublicAcls=true.*IgnorePublicAcls=true.*BlockPublicPolicy=true.*RestrictPublicBuckets=true/)
    expect(docsOf('s3api put-bucket-ownership-controls')[0]).toEqual({ Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] })
    expect(docsOf('s3api put-bucket-encryption')[0]).toEqual({
      Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }],
    })
    expect(docsOf('s3api put-bucket-lifecycle-configuration')).toEqual([lifecycleConfig('dev'), lifecycleConfig('test')])
    expect(docsOf('s3api put-bucket-cors')).toEqual([corsConfig('dev')])
    const policy = docsOf('iam put-user-policy')[0]
    expect(policy).toEqual(userPolicy(bucketPlan(applyDev())))
    const putPolicy = calls.find((c) => c.key === 'iam put-user-policy')!
    expect(putPolicy.args).toEqual(expect.arrayContaining(['--user-name', 'promptpit-dev', '--policy-name', 'promptpit-s3']))
    expect(docsOf('budgets create-budget')[0]).toBeDefined()
    const budget = calls.find((c) => c.key === 'budgets create-budget')!
    expect(budget.args).toEqual(expect.arrayContaining(['--account-id', ACCOUNT]))
    const docs = Object.values(budget.docs) as { BudgetName?: string; BudgetLimit?: unknown; Notification?: unknown }[]
    expect(docs[0]).toMatchObject({
      BudgetName: 'promptpit-zero-spend',
      BudgetType: 'COST',
      TimeUnit: 'MONTHLY',
      BudgetLimit: { Amount: '0.01', Unit: 'USD' },
      // Credits and refunds are not netted off, so use paid from credits still alerts (free tier only).
      CostTypes: { IncludeCredit: false, IncludeRefund: false },
    })
    expect(docs[1]).toEqual([
      {
        Notification: { NotificationType: 'ACTUAL', ComparisonOperator: 'GREATER_THAN', Threshold: 100, ThresholdType: 'PERCENTAGE' },
        Subscribers: [{ SubscriptionType: 'EMAIL', Address: 'me@example.com' }],
      },
    ])
  })

  it('deletes its temporary documents', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    expect(written.size).toBeGreaterThan(5)
    expect(readdirSync(tempDocs)).toEqual([])
  })

  it('on a fully set-up account creates nothing and keeps the access key, but repairs settings', async () => {
    expect(await runSetup(applyDev(), deps(fullAccount()))).toBe(0)
    expect(keys().filter((k) => /create-/.test(k))).toEqual([])
    expect(keys()).toContain('s3api put-bucket-lifecycle-configuration')
    expect(keys()).toContain('iam put-user-policy')
    const env = readFileSync(join(dir, '.env.local'), 'utf8')
    expect(env).toContain(`AWS_ACCESS_KEY_ID=${KEY_ID}`)
    expect(env).toContain(`AWS_SECRET_ACCESS_KEY=${SECRET}`)
    expect(env).toContain('S3_BUCKET=promptpit-abc-dev')
  })

  it('treats BucketAlreadyOwnedByYou as exists', async () => {
    const handlers = { ...emptyAccount(), 's3api create-bucket': () => fail('BucketAlreadyOwnedByYou', 'CreateBucket') }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(0)
    expect(keys()).toContain('s3api put-bucket-cors')
  })

  it('stops when the bucket name is taken', async () => {
    const handlers = { ...emptyAccount(), 's3api create-bucket': () => fail('BucketAlreadyExists', 'CreateBucket') }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain('That bucket name is taken. Choose another suffix.')
    expect(keys()).not.toContain('iam create-user')
    expect(keys()).not.toContain('s3api put-public-access-block')
  })

  it('stops on a 403 from head-bucket and names the other causes (another account, SCP region limit)', async () => {
    const handlers = { ...emptyAccount(), 's3api head-bucket': () => fail('403', 'HeadBucket') }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    const err = stderr.join('\n')
    expect(err).toContain('No access to bucket promptpit-abc-dev (403).')
    expect(err).toContain('Another account owns that name')
    expect(err).toContain('--region')
    expect(err).toContain('service control policy')
    expect(err).not.toContain('That bucket name is taken')
  })

  it('stops a failing call with the AWS error code and the step name, exit 1', async () => {
    const handlers = { ...emptyAccount(), 's3api put-bucket-encryption': () => fail('AccessDenied', 'PutBucketEncryption') }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    const text = stderr.join('\n')
    expect(text).toContain('AccessDenied')
    expect(text).toContain('put-bucket-encryption')
    expect(keys()).not.toContain('iam create-user')
  })

  it('maps an Invalid choice error to the update hint', async () => {
    const handlers = { ...emptyAccount(), 's3api put-bucket-encryption': () => ({ code: 252, stdout: '', stderr: 'usage: aws\naws: error: argument operation: Invalid choice' }) }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain('Update the AWS CLI v2 (this command needs a newer version).')
  })

  it('prints the first non-empty stderr line when the error has no AWS code', async () => {
    const handlers = { ...emptyAccount(), 's3api put-bucket-encryption': () => ({ code: 255, stdout: '', stderr: '\n\nCould not connect to the endpoint URL\nsecond line' }) }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    const text = stderr.join('\n')
    expect(text).toContain('put-bucket-encryption')
    expect(text).toContain('Could not connect to the endpoint URL')
    expect(text).not.toContain('second line')
  })

  it('never turns on versioning or any other service', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    const services = new Set(calls.map((c) => c.args[0]))
    expect([...services].sort()).toEqual(['budgets', 'configure', 'freetier', 'iam', 'lambda', 'logs', 's3api', 'sts'])
    expect(keys()).not.toContain('s3api put-bucket-versioning')
  })

  it('writes the production env file and prints the Render hint, never the values', async () => {
    const options = parseArgs(['--bucket', 'promptpit-abc', '--email', 'me@example.com', '--origin', 'https://app.example.com', '--apply'])
    expect(await runSetup(options, deps(emptyAccount()))).toBe(0)
    const env = readFileSync(join(dir, '.env.production.local'), 'utf8')
    expect(env).toContain('AWS_REGION=eu-central-1\n')
    expect(env).toContain('S3_BUCKET=promptpit-abc\n')
    expect(env).not.toContain('S3_TEST_BUCKET')
    expect(() => readFileSync(join(dir, '.env.local'), 'utf8')).toThrow()
    expect(stdout.join('\n')).toContain('Add AWS_REGION, S3_BUCKET, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY to the Render dashboard.')
    expect(docsOf('s3api put-bucket-cors')).toEqual([corsConfig('prod', 'https://app.example.com')])
    expect(docsOf('iam put-user-policy')[0]).toEqual(userPolicy(bucketPlan(options)))
    expect(calls.find((c) => c.key === 'iam create-user')?.args).toEqual(expect.arrayContaining(['promptpit-app']))
  })
})

describe('existing state', () => {
  it('stops when a bucket is in another region', async () => {
    const handlers = { ...emptyAccount(), 's3api head-bucket': () => ({ BucketRegion: 'us-west-2' }) }
    expect(await runSetup(dev(), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain('Bucket promptpit-abc-dev is in us-west-2, not eu-central-1. Pass --region us-west-2.')
  })

  it('goes on when head-bucket reports the same region', async () => {
    const handlers = { ...fullAccount(), 's3api head-bucket': () => ({ BucketRegion: 'eu-central-1' }) }
    expect(await runSetup(dev(), deps(handlers))).toBe(0)
  })

  it('says which env key it replaces when that key is not a key of the user, in a dry run and on apply', async () => {
    writeFileSync(join(dir, '.env.local'), 'AWS_ACCESS_KEY_ID=AKIAOTHERIDENT9XYZ\nAWS_SECRET_ACCESS_KEY=old\n')
    const expected = 'Replacing AWS_ACCESS_KEY_ID ****9XYZ, which is not a key of promptpit-dev.'
    expect(await runSetup(dev(), deps(emptyAccount()))).toBe(0)
    expect(stdout.join('\n')).toContain(expected)
    stdout.length = 0
    expect(await runSetup(applyDev(), deps(emptyAccount()))).toBe(0)
    expect(stdout.join('\n')).toContain(expected)
    expect(stdout.join('\n')).not.toContain('AKIAOTHERIDENT9XYZ')
  })

  it('does not say it when the env key is kept', async () => {
    expect(await runSetup(dev(), deps(fullAccount()))).toBe(0)
    expect(stdout.join('\n')).not.toContain('Replacing')
  })

  it('warns, but goes on, when the caller is the root user', async () => {
    const handlers = { ...emptyAccount(), 'sts get-caller-identity': () => ({ Account: ACCOUNT, Arn: `arn:aws:iam::${ACCOUNT}:root` }) }
    expect(await runSetup(dev(), deps(handlers))).toBe(0)
    expect(stdout.join('\n')).toMatch(/Warning: .*root.*IAM admin user/)
  })

  it('does not warn for an IAM user', async () => {
    await runSetup(dev(), deps(emptyAccount()))
    expect(stdout.join('\n')).not.toMatch(/root/i)
  })
})

describe('AWS CLI history', () => {
  const history = (value: string | Result): Record<string, Handler> => ({
    ...emptyAccount(),
    'configure get': () => (typeof value === 'string' ? { code: 0, stdout: `${value}\n`, stderr: '' } : value),
  })

  it('stops --apply before any write when history is enabled and a key would be created', async () => {
    expect(await runSetup(applyDev(['--profile', 'owner']), deps(history('enabled')))).toBe(1)
    expect(stderr.join('\n')).toContain(
      'AWS CLI history is on, so the new secret would be saved to ~/.aws/cli/history. Run aws configure set cli_history disabled, then run again.',
    )
    expect(keys().filter((k) => !READ_ONLY.has(k))).toEqual([])
    const call = calls.find((c) => c.key === 'configure get')!
    expect(call.args.slice(0, 3)).toEqual(['configure', 'get', 'cli_history'])
    expect(call.args).toEqual(expect.arrayContaining(['--profile', 'owner']))
  })

  it('only warns in a dry run', async () => {
    expect(await runSetup(dev(), deps(history('enabled')))).toBe(0)
    expect(stdout.join('\n')).toMatch(/Warning: AWS CLI history is on/)
  })

  it('goes on when history is disabled or unset', async () => {
    expect(await runSetup(applyDev(), deps(history('disabled')))).toBe(0)
    expect(await runSetup(applyDev(), deps(history({ code: 1, stdout: '', stderr: '' })))).toBe(0)
    expect(stdout.join('\n')).not.toMatch(/history is on/)
  })

  it('is not checked when the existing key is kept', async () => {
    const handlers = { ...fullAccount(), 'configure get': () => ({ code: 0, stdout: 'enabled\n', stderr: '' }) }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(0)
    expect(keys()).not.toContain('configure get')
  })
})

describe('env file write', () => {
  it('replaces the file through a temp file in the same folder and leaves nothing behind', () => {
    const real = createNodeFs({ cwd: dir, tmpDir: tempDocs })
    writeFileSync(join(dir, '.env.local'), 'OLD=1\n')
    real.writeEnv('.env.local', 'A=1\n')
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toBe('A=1\n')
    expect(readdirSync(dir).sort()).toEqual(['.env.local', 'tmp'])
  })

  it('cleans up and rethrows when the write fails', () => {
    const real = createNodeFs({ cwd: dir, tmpDir: tempDocs })
    mkdirSync(join(dir, '.env.local')) // a folder where the file should go: rename fails
    expect(() => real.writeEnv('.env.local', 'A=1\n')).toThrow()
    expect(readdirSync(dir).filter((n) => n.includes('.tmp-'))).toEqual([])
  })

  it('stops with the key to delete when the env file cannot be written after the key was created', async () => {
    const d = deps(emptyAccount())
    d.fs.writeEnv = () => {
      throw Object.assign(new Error(`EACCES: permission denied, open '${SECRET}'`), { code: 'EACCES' })
    }
    expect(await runSetup(applyDev(), d)).toBe(1)
    const text = stderr.join('\n')
    expect(text).toContain('EACCES')
    expect(text).toContain(`Delete access key ****${KEY_ID.slice(-4)} of promptpit-dev in the IAM console, then run again.`)
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain(KEY_ID)
    expect(keys()).not.toContain('budgets create-budget')
  })
})

describe('access key and secrets', () => {
  const everything = () => [...stdout, ...stderr, ...calls.flatMap((c) => c.args)].join('\n')

  it('writes the new secret to the env file and to no output line', async () => {
    writeFileSync(join(dir, '.env.local'), '# mine\nFOO=1\nAWS_REGION=us-west-2\n')
    expect(await runSetup(applyDev(), deps(emptyAccount()))).toBe(0)
    const env = readFileSync(join(dir, '.env.local'), 'utf8')
    expect(env).toContain(`AWS_SECRET_ACCESS_KEY=${SECRET}\n`)
    expect(env).toContain(`AWS_ACCESS_KEY_ID=${KEY_ID}\n`)
    expect(env).toContain('# mine\nFOO=1\nAWS_REGION=eu-central-1\n')
    expect(env).toContain('S3_TEST_BUCKET=promptpit-abc-test\n')
    expect(everything()).not.toContain(SECRET)
    expect(stdout.join('\n')).not.toContain(KEY_ID)
    expect(stdout.join('\n')).toContain(KEY_ID.slice(-4))
    const text = stdout.join('\n')
    expect(text).toContain('.env.local')
    expect(text).toContain('AWS_SECRET_ACCESS_KEY')
  })

  it('keeps the secret out of an error message after the key is created', async () => {
    const handlers = { ...emptyAccount(), 'budgets create-budget': () => fail('AccessDeniedException', 'CreateBudget') }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(everything()).not.toContain(SECRET)
    // The key was written before the budget step, so a failure later does not lose it.
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toContain(SECRET)
  })

  it('redacts the secret when the CLI echoes it in an error line that is printed', async () => {
    const handlers = {
      ...emptyAccount(),
      'budgets create-budget': () => ({ code: 255, stdout: '', stderr: `\nBoom, the request had ${SECRET} in it\n` }),
    }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    const text = stderr.join('\n')
    expect(text).toContain('Boom, the request had [redacted] in it')
    expect(everything()).not.toContain(SECRET)
  })

  it('does not print the secret when create-access-key output is malformed', async () => {
    const handlers = { ...emptyAccount(), 'iam create-access-key': () => ({ code: 0, stdout: `not json ${SECRET}`, stderr: '' }) }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(everything()).not.toContain(SECRET)
  })

  it('stops when the user has 2 keys and neither is in the env file', async () => {
    const handlers = {
      ...emptyAccount(),
      'iam get-user': () => ({ User: {} }),
      'iam list-access-keys': () => ({
        AccessKeyMetadata: [
          { AccessKeyId: 'AKIA1111', Status: 'Active' },
          { AccessKeyId: 'AKIA2222', Status: 'Active' },
        ],
      }),
    }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain('promptpit-dev has 2 access keys. Delete the unused one in the IAM console, then run again.')
    expect(keys()).not.toContain('iam create-access-key')
    expect(keys()).not.toContain('s3api create-bucket')
  })

  it('stops the same way in a dry run', async () => {
    const handlers = {
      ...emptyAccount(),
      'iam get-user': () => ({ User: {} }),
      'iam list-access-keys': () => ({ AccessKeyMetadata: [{ AccessKeyId: 'A1', Status: 'Active' }, { AccessKeyId: 'A2', Status: 'Inactive' }] }),
    }
    expect(await runSetup(dev(), deps(handlers))).toBe(1)
  })

  it('creates a key when the user has one key that is not in the env file', async () => {
    const handlers = {
      ...emptyAccount(),
      'iam get-user': () => ({ User: {} }),
      'iam list-access-keys': () => ({ AccessKeyMetadata: [{ AccessKeyId: 'AKIA1111', Status: 'Active' }] }),
    }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(0)
    expect(keys()).toContain('iam create-access-key')
    expect(keys()).not.toContain('iam create-user')
  })

  it('creates a key when the env key id is inactive', async () => {
    writeFileSync(join(dir, '.env.local'), `AWS_ACCESS_KEY_ID=${KEY_ID}\nAWS_SECRET_ACCESS_KEY=old\n`)
    const handlers = {
      ...emptyAccount(),
      'iam get-user': () => ({ User: {} }),
      'iam list-access-keys': () => ({ AccessKeyMetadata: [{ AccessKeyId: KEY_ID, Status: 'Inactive' }] }),
    }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(0)
    expect(keys()).toContain('iam create-access-key')
    expect(readFileSync(join(dir, '.env.local'), 'utf8')).toContain(`AWS_SECRET_ACCESS_KEY=${SECRET}`)
  })
})

describe('verify', () => {
  const lifecycleFor = (role: string) => ({ Rules: lifecycleConfig(role).Rules })

  /** A fully correct account, answering every read that --verify makes. */
  function verified(): Record<string, Handler> {
    const base = fullAccount()
    writeFileSync(
      join(dir, '.env.local'),
      `AWS_REGION=eu-central-1\nS3_BUCKET=promptpit-abc-dev\nS3_TEST_BUCKET=promptpit-abc-test\nAWS_ACCESS_KEY_ID=${KEY_ID}\nAWS_SECRET_ACCESS_KEY=${SECRET}\n`,
    )
    const bucketOf = (a: string[]) => a[a.indexOf('--bucket') + 1] as string
    const roleOf = (b: string) => (b.endsWith('-test') ? 'test' : 'dev')
    return {
      ...base,
      's3api get-public-access-block': () => ({
        PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true },
      }),
      's3api get-bucket-ownership-controls': () => ({ OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] } }),
      's3api get-bucket-encryption': () => ({
        ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' }, BucketKeyEnabled: false }] },
      }),
      's3api get-bucket-versioning': () => ({}),
      's3api get-bucket-lifecycle-configuration': (a) => lifecycleFor(roleOf(bucketOf(a))),
      's3api get-bucket-cors': (a) =>
        roleOf(bucketOf(a)) === 'test' ? fail('NoSuchCORSConfiguration', 'GetBucketCors') : corsConfig('dev'),
      'iam get-user-policy': () => ({ UserName: 'promptpit-dev', PolicyName: 'promptpit-s3', PolicyDocument: userPolicy(bucketPlan(dev())) }),
    }
  }
  const verifyOptions = () => parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'me@example.com', '--verify'])

  it('prints ok lines and exits 0 on a correct account, with read-only calls only', async () => {
    expect(await runSetup(verifyOptions(), deps(verified()))).toBe(0)
    const lines = stdout.filter((l) => /^(ok|FAIL) /.test(l))
    expect(lines.length).toBeGreaterThan(10)
    expect(lines.every((l) => l.startsWith('ok '))).toBe(true)
    for (const c of calls) expect(c.key).toMatch(/ (get|list|describe|head)-/)
    expect(readdirSync(tempDocs)).toEqual([])
  })

  it('prints FAIL and exits 1 when versioning is Enabled', async () => {
    const handlers = { ...verified(), 's3api get-bucket-versioning': () => ({ Status: 'Enabled' }) }
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    expect(stdout.some((l) => /^FAIL .*versioning/i.test(l))).toBe(true)
  })

  it('prints FAIL and exits 1 when a lifecycle rule is missing', async () => {
    const handlers = {
      ...verified(),
      's3api get-bucket-lifecycle-configuration': () => ({ Rules: [lifecycleConfig('dev').Rules[0]] }),
    }
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    expect(stdout.some((l) => /^FAIL .*abort-multipart/.test(l))).toBe(true)
    expect(stdout.some((l) => /^FAIL .*expire-all/.test(l))).toBe(true)
  })

  it('prints FAIL for the staging rule when expire-uploads is missing, has the wrong prefix or the wrong days', async () => {
    const without = (role: string) => lifecycleConfig(role).Rules.filter((r: { ID: string }) => r.ID !== 'expire-uploads')
    for (const rules of [
      without('dev'),
      lifecycleConfig('dev').Rules.map((r: { ID: string }) => (r.ID === 'expire-uploads' ? { ...r, Filter: { Prefix: '' } } : r)),
      lifecycleConfig('dev').Rules.map((r: { ID: string }) => (r.ID === 'expire-uploads' ? { ...r, Expiration: { Days: 7 } } : r)),
    ]) {
      stdout.length = 0
      const handlers = { ...verified(), 's3api get-bucket-lifecycle-configuration': () => ({ Rules: rules }) }
      expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
      expect(stdout.some((l) => /^FAIL .*expire-uploads/.test(l))).toBe(true)
    }
  })

  it('prints FAIL when the ListBucket prefix condition lacks uploads/*', async () => {
    const policy = userPolicy(bucketPlan(dev()))
    const trimmed = {
      ...policy,
      Statement: policy.Statement.map((s: { Condition?: { StringLike: { 's3:prefix': string[] } } }) =>
        s.Condition ? { ...s, Condition: { StringLike: { 's3:prefix': s.Condition.StringLike['s3:prefix'].filter((p) => p !== 'uploads/*') } } } : s,
      ),
    }
    const handlers = { ...verified(), 'iam get-user-policy': () => ({ PolicyDocument: trimmed }) }
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    expect(stdout.some((l) => /^FAIL .*policy/.test(l))).toBe(true)
  })

  it('prints FAIL when the user policy has no uploads/ resource', async () => {
    const policy = userPolicy(bucketPlan(dev()))
    const trimmed = {
      ...policy,
      Statement: policy.Statement.map((s: { Resource: string | string[] }) =>
        Array.isArray(s.Resource) ? { ...s, Resource: s.Resource.filter((r) => !r.includes('/uploads/')) } : s,
      ),
    }
    const handlers = { ...verified(), 'iam get-user-policy': () => ({ PolicyDocument: trimmed }) }
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    expect(stdout.some((l) => /^FAIL .*policy/.test(l))).toBe(true)
  })

  it('prints FAIL when the policy, the key, the budget or the env bucket is wrong', async () => {
    const handlers = {
      ...verified(),
      'iam get-user-policy': () => ({ PolicyDocument: { Version: '2012-10-17', Statement: [] } }),
      'budgets describe-budget': () => fail('NotFoundException', 'DescribeBudget'),
    }
    writeFileSync(join(dir, '.env.local'), `AWS_ACCESS_KEY_ID=OTHER\nS3_BUCKET=promptpit-zzz-dev\n`)
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    const fails = stdout.filter((l) => l.startsWith('FAIL '))
    expect(fails.some((l) => /policy/i.test(l))).toBe(true)
    expect(fails.some((l) => /access key/i.test(l))).toBe(true)
    expect(fails.some((l) => /budget/i.test(l))).toBe(true)
    expect(fails.some((l) => /S3_BUCKET/.test(l))).toBe(true)
  })

  it('runs the free check first and stops on a PAID account without --free-tier-ends', async () => {
    const handlers = { ...verified(), 'freetier get-account-plan-state': () => ({ accountPlanType: 'PAID', accountPlanStatus: 'ACTIVE' }) }
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    expect(keys().slice(0, 2)).toEqual(['sts get-caller-identity', 'freetier get-account-plan-state'])
    expect(keys()).not.toContain('s3api get-public-access-block')
    expect(stderr.join('\n')).toContain('This account has no free S3.')
  })

  it('expects no CORS on the -test bucket and fails when it has one', async () => {
    expect(await runSetup(verifyOptions(), deps(verified()))).toBe(0)
    expect(stdout).toContain('ok promptpit-abc-test: no CORS')
    stdout.length = 0
    const handlers = { ...verified(), 's3api get-bucket-cors': () => corsConfig('dev') }
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    expect(stdout).toContain('FAIL promptpit-abc-test: no CORS')
  })

  it('verifies a production setup: the origin CORS, the app policy and .env.production.local', async () => {
    const options = parseArgs(['--bucket', 'promptpit-abc', '--email', 'me@example.com', '--origin', 'https://app.example.com', '--verify'])
    const plan = bucketPlan(options)
    writeFileSync(
      join(dir, '.env.production.local'),
      `AWS_REGION=eu-central-1\nS3_BUCKET=promptpit-abc\nAWS_ACCESS_KEY_ID=${KEY_ID}\nAWS_SECRET_ACCESS_KEY=${SECRET}\n`,
    )
    const handlers: Record<string, Handler> = {
      ...verified(),
      's3api get-bucket-lifecycle-configuration': () => lifecycleFor('prod'),
      's3api get-bucket-cors': () => corsConfig('prod', 'https://app.example.com'),
      'iam get-user-policy': () => ({ PolicyDocument: userPolicy(plan) }),
      'iam list-access-keys': () => ({ AccessKeyMetadata: [{ AccessKeyId: KEY_ID, Status: 'Active' }] }),
      ...lambdaSetUp(['promptpit-abc'], true),
    }
    expect(await runSetup(options, deps(handlers))).toBe(0)
    expect(stdout).toContain('ok promptpit-abc: CORS')
    expect(stdout.some((l) => l.includes('.env.production.local'))).toBe(true)
    expect(stdout.some((l) => l.startsWith('FAIL'))).toBe(false)
    const buckets = new Set(calls.filter((c) => c.key === 's3api get-bucket-cors').map((c) => c.args[c.args.indexOf('--bucket') + 1]))
    expect([...buckets]).toEqual(['promptpit-abc'])
    stdout.length = 0
    const wrongOrigin = { ...handlers, 's3api get-bucket-cors': () => corsConfig('prod', 'https://evil.example.com') }
    expect(await runSetup(options, deps(wrongOrigin))).toBe(1)
    expect(stdout).toContain('FAIL promptpit-abc: CORS')
  })

  it('prints FAIL when public access is not fully blocked', async () => {
    const handlers = {
      ...verified(),
      's3api get-public-access-block': () => ({ PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: false, RestrictPublicBuckets: true } }),
    }
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    expect(stdout.some((l) => /^FAIL .*public access/i.test(l))).toBe(true)
  })
})

describe('thumbnail Lambda: apply', () => {
  const prodApply = (extra: string[] = []) =>
    parseArgs(['--bucket', 'promptpit-abc', '--email', 'me@example.com', '--origin', 'https://app.example.com', '--apply', ...extra])
  const callOf = (key: string) => calls.find((c) => c.key === key)!
  const callsOf = (key: string) => calls.filter((c) => c.key === key)
  const arg = (c: Call, name: string) => c.args[c.args.indexOf(name) + 1]

  it('creates the dev role with the Lambda trust, a policy for the -dev bucket only, and the basic logs policy', async () => {
    expect(await runSetup(applyDev(), deps(emptyAccount()))).toBe(0)
    const create = callOf('iam create-role')
    expect(arg(create, '--role-name')).toBe('promptpit-thumbnails-dev-role')
    expect(Object.values(create.docs)[0]).toEqual(TRUST)
    const put = callOf('iam put-role-policy')
    expect(arg(put, '--role-name')).toBe('promptpit-thumbnails-dev-role')
    expect(arg(put, '--policy-name')).toBe('promptpit-thumbnails-s3')
    const policy = Object.values(put.docs)[0] as { Statement: { Resource: string[] }[] }
    expect(policy).toEqual(rolePolicyFor())
    const resources = policy.Statement.flatMap((s) => s.Resource)
    expect(resources.sort()).toEqual(['arn:aws:s3:::promptpit-abc-dev/media/*', 'arn:aws:s3:::promptpit-abc-dev/thumbs/*'])
    expect(JSON.stringify(policy)).not.toContain('<bucket>')
    expect(arg(callOf('iam attach-role-policy'), '--policy-arn')).toBe(BASIC)
  })

  it('creates the function: Node LTS, arm64, 512 MB, 15 s, the zip, in the run region', async () => {
    expect(await runSetup(applyDev(['--region', 'eu-north-1']), deps(emptyAccount()))).toBe(0)
    const create = callOf('lambda create-function')
    expect(arg(create, '--function-name')).toBe('promptpit-thumbnails-dev')
    expect(arg(create, '--runtime')).toBe('nodejs26.x')
    expect(arg(create, '--architectures')).toBe('arm64')
    expect(arg(create, '--memory-size')).toBe('512')
    expect(arg(create, '--timeout')).toBe('15')
    expect(arg(create, '--handler')).toBe('index.handler')
    expect(arg(create, '--role')).toBe(ROLE_ARN)
    expect(arg(create, '--zip-file')).toBe(`fileb://${ZIP}`)
    expect(arg(create, '--region')).toBe('eu-north-1')
    expect(arg(callOf('lambda wait'), '--function-name')).toBe('promptpit-thumbnails-dev')
    expect(callOf('lambda wait').args[2]).toBe('function-active-v2')
  })

  it('sets the log retention to 3 days on /aws/lambda/promptpit-thumbnails-dev', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    expect(arg(callOf('logs create-log-group'), '--log-group-name')).toBe('/aws/lambda/promptpit-thumbnails-dev')
    const retention = callOf('logs put-retention-policy')
    expect(arg(retention, '--log-group-name')).toBe('/aws/lambda/promptpit-thumbnails-dev')
    expect(arg(retention, '--retention-in-days')).toBe('3')
  })

  it('lets only the trigger bucket of this account invoke the function', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    const permission = callOf('lambda add-permission')
    expect(arg(permission, '--function-name')).toBe('promptpit-thumbnails-dev')
    expect(arg(permission, '--statement-id')).toBe('s3-invoke-promptpit-abc-dev')
    expect(arg(permission, '--action')).toBe('lambda:InvokeFunction')
    expect(arg(permission, '--principal')).toBe('s3.amazonaws.com')
    expect(arg(permission, '--source-arn')).toBe('arn:aws:s3:::promptpit-abc-dev')
    expect(arg(permission, '--source-account')).toBe(ACCOUNT)
  })

  it('puts the trigger on -dev only (ObjectCreated:*, prefix media/) and none on -test, in --dev', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    const notifications = callsOf('s3api put-bucket-notification-configuration')
    expect(notifications.map((c) => arg(c, '--bucket'))).toEqual(['promptpit-abc-dev'])
    expect(Object.values(notifications[0].docs)[0]).toEqual({
      LambdaFunctionConfigurations: [
        {
          Id: 'promptpit-thumbnails-media',
          LambdaFunctionArn: FN_ARN,
          Events: ['s3:ObjectCreated:*'],
          Filter: { Key: { FilterRules: [{ Name: 'prefix', Value: 'media/' }] } },
        },
      ],
    })
    expect(arg(notifications[0], '--region')).toBe('eu-central-1')
  })

  it('a production run makes its own function, role and log group, for the production bucket only', async () => {
    expect(await runSetup(prodApply(), deps(emptyAccount()))).toBe(0)
    expect(callsOf('s3api put-bucket-notification-configuration').map((c) => arg(c, '--bucket'))).toEqual(['promptpit-abc'])
    expect(arg(callOf('lambda add-permission'), '--source-arn')).toBe('arn:aws:s3:::promptpit-abc')
    expect(arg(callOf('lambda add-permission'), '--function-name')).toBe('promptpit-thumbnails')
    expect(arg(callOf('iam create-role'), '--role-name')).toBe('promptpit-thumbnails-role')
    expect(arg(callOf('lambda create-function'), '--function-name')).toBe('promptpit-thumbnails')
    expect(arg(callOf('lambda create-function'), '--role')).toBe(PROD_ROLE_ARN)
    expect(arg(callOf('logs put-retention-policy'), '--log-group-name')).toBe('/aws/lambda/promptpit-thumbnails')
    expect(Object.values(callOf('iam put-role-policy').docs)[0]).toEqual(rolePolicyFor('promptpit-abc'))
    const notification = Object.values(callOf('s3api put-bucket-notification-configuration').docs)[0] as { LambdaFunctionConfigurations: { LambdaFunctionArn: string }[] }
    expect(notification.LambdaFunctionConfigurations[0].LambdaFunctionArn).toBe(PROD_FN_ARN)
  })

  it('a run never reads or changes the other environment: no call names its function, role or log group', async () => {
    const other = (text: string) => /promptpit-thumbnails(-role)?(\s|$)|\/aws\/lambda\/promptpit-thumbnails$/.test(text)
    await runSetup(applyDev(), deps(emptyAccount()))
    expect(calls.flatMap((c) => c.args).filter(other)).toEqual([])
    expect(calls.map((c) => JSON.stringify(c.docs)).filter((t) => t.includes('arn:aws:s3:::promptpit-abc/'))).toEqual([])
    calls = []
    await runSetup(prodApply(), deps(emptyAccount()))
    expect(calls.flatMap((c) => c.args).filter((a) => /promptpit-thumbnails-dev/.test(a))).toEqual([])
    expect(calls.map((c) => JSON.stringify(c.docs)).filter((t) => t.includes('promptpit-abc-dev'))).toEqual([])
  })

  it('runs IAM calls in the global region and Lambda, logs and S3 calls in the run region', async () => {
    await runSetup(applyDev(['--region', 'eu-north-1']), deps(emptyAccount()))
    const regional = calls.filter((x) => /^(lambda|logs) /.test(x.key) || x.key === 's3api put-bucket-notification-configuration')
    expect(regional.length).toBeGreaterThan(5)
    for (const c of regional) expect(arg(c, '--region')).toBe('eu-north-1')
    const roleCalls = calls.filter((x) => /^iam .*role/.test(x.key))
    expect(roleCalls.length).toBeGreaterThan(2)
    for (const c of roleCalls) expect(arg(c, '--region')).toBe('us-east-1')
  })

  const existing = (over: Record<string, unknown> = {}) => ({
    ...emptyAccount(),
    'iam get-role': () => ({ Role: {} }),
    'lambda get-function-configuration': () => functionConfig(over),
  })

  it('updates the code and settings of an existing function instead of creating it', async () => {
    expect(await runSetup(applyDev(), deps(existing({ MemorySize: 128, CodeSha256: 'OLD' })))).toBe(0)
    expect(keys()).not.toContain('lambda create-function')
    expect(keys()).not.toContain('iam create-role')
    const code = callOf('lambda update-function-code')
    expect(arg(code, '--zip-file')).toBe(`fileb://${ZIP}`)
    expect(arg(code, '--architectures')).toBe('arm64')
    const config = callOf('lambda update-function-configuration')
    expect(arg(config, '--memory-size')).toBe('512')
    expect(arg(config, '--timeout')).toBe('15')
    expect(arg(config, '--runtime')).toBe('nodejs26.x')
    const order = keys().filter((k) => k.startsWith('lambda '))
    expect(order.indexOf('lambda update-function-code')).toBeLessThan(order.indexOf('lambda wait'))
    expect(order.indexOf('lambda wait')).toBeLessThan(order.indexOf('lambda update-function-configuration'))
    expect(keys()).toContain('iam update-assume-role-policy')
  })

  it('skips the code update when the zip hash equals CodeSha256, and the settings update when they match', async () => {
    expect(await runSetup(applyDev(), deps(existing()))).toBe(0)
    expect(keys().filter((k) => k.startsWith('lambda '))).not.toContain('lambda update-function-code')
    expect(keys()).not.toContain('lambda update-function-configuration')
    expect(keys()).not.toContain('lambda wait')
  })

  it('updates only the code when only the zip changed, and only the settings when only they differ', async () => {
    await runSetup(applyDev(), deps(existing({ CodeSha256: 'OLD' })))
    expect(keys()).toContain('lambda update-function-code')
    expect(keys()).not.toContain('lambda update-function-configuration')
    calls = []
    await runSetup(applyDev(), deps(existing({ Timeout: 3, Runtime: 'nodejs18.x' })))
    expect(keys()).not.toContain('lambda update-function-code')
    expect(keys()).toContain('lambda update-function-configuration')
  })

  it('updates the code when the architecture is not arm64, even with the same hash', async () => {
    await runSetup(applyDev(), deps(existing({ Architectures: ['x86_64'] })))
    expect(arg(callOf('lambda update-function-code'), '--architectures')).toBe('arm64')
  })

  it('says "code unchanged" in the dry run when the hash matches, and "will update its code" when not', async () => {
    await runSetup(dev(), deps(existing()))
    expect(stdout.join('\n')).toContain('Lambda promptpit-thumbnails-dev in eu-central-1: exists, code unchanged, settings unchanged')
    expect(stdout.join('\n')).not.toContain('update-function-code')
    stdout.length = 0
    await runSetup(dev(), deps(existing({ CodeSha256: 'OLD', Timeout: 3 })))
    expect(stdout.join('\n')).toContain('exists, will update its code, will update its settings')
    expect(stdout.join('\n')).toContain('aws lambda update-function-code')
  })

  it('on a fully set up account the Lambda step writes nothing', async () => {
    expect(await runSetup(applyDev(), deps(fullAccount()))).toBe(0)
    const lambdaWrites = /create-role|create-function|create-log-group|add-permission|put-bucket-notification|update-function|lambda wait|update-assume-role-policy|put-role-policy|attach-role-policy|put-retention-policy/
    expect(keys().filter((k) => lambdaWrites.test(k))).toEqual([])
    expect(keys()).toContain('iam put-user-policy') // the AWS.1 steps still repair their settings
  })

  describe('writes only the part that drifted', () => {
    const writes = () => keys().filter((k) => /assume-role|put-role-policy|attach-role-policy|put-retention/.test(k))
    const run = async (over: Record<string, Handler>) => {
      calls = []
      expect(await runSetup(applyDev(), deps({ ...fullAccount(), ...over }))).toBe(0)
      return writes()
    }

    it('trust policy', async () => {
      const trust = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'ec2.amazonaws.com' }, Action: 'sts:AssumeRole' }] }
      expect(await run({ 'iam get-role': () => ({ Role: { AssumeRolePolicyDocument: trust } }) })).toEqual(['iam update-assume-role-policy'])
    })

    it('inline role policy', async () => {
      expect(await run({ 'iam get-role-policy': () => ({ PolicyDocument: rolePolicyFor('promptpit-abc') }) })).toEqual(['iam put-role-policy'])
      expect(await run({ 'iam get-role-policy': () => fail('NoSuchEntity', 'GetRolePolicy') })).toEqual(['iam put-role-policy'])
    })

    it('managed logs policy', async () => {
      expect(await run({ 'iam list-attached-role-policies': () => ({ AttachedPolicies: [] }) })).toEqual(['iam attach-role-policy'])
    })

    it('log retention', async () => {
      const groups = (retentionInDays?: number) => ({ logGroups: [{ logGroupName: '/aws/lambda/promptpit-thumbnails-dev', retentionInDays }] })
      expect(await run({ 'logs describe-log-groups': () => groups(14) })).toEqual(['logs put-retention-policy'])
      expect(await run({ 'logs describe-log-groups': () => groups() })).toEqual(['logs put-retention-policy'])
    })

    it('a new role gets every IAM write', async () => {
      const handlers = { ...emptyAccount() }
      await runSetup(applyDev(), deps(handlers))
      expect(keys()).toEqual(expect.arrayContaining(['iam create-role', 'iam put-role-policy', 'iam attach-role-policy', 'logs put-retention-policy']))
      expect(keys()).not.toContain('iam get-role-policy')
    })
  })

  it('repairs a trigger with the wrong prefix and keeps the other notifications of the bucket', async () => {
    const other = { Id: 'other', LambdaFunctionArn: 'arn:aws:lambda:eu-central-1:1:function:other', Events: ['s3:ObjectRemoved:*'] }
    const topic = { Id: 't', TopicArn: 'arn:aws:sns:eu-central-1:1:t', Events: ['s3:ObjectRestore:*'] }
    const handlers = {
      ...fullAccount(),
      's3api get-bucket-notification-configuration': () => ({
        TopicConfigurations: [topic],
        LambdaFunctionConfigurations: [other, trigger({ Filter: { Key: { FilterRules: [{ Name: 'Prefix', Value: 'uploads/' }] } } })],
      }),
    }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(0)
    const doc = Object.values(callOf('s3api put-bucket-notification-configuration').docs)[0] as {
      TopicConfigurations: unknown[]
      LambdaFunctionConfigurations: { Id: string; Filter: { Key: { FilterRules: { Value: string }[] } } }[]
    }
    expect(doc.TopicConfigurations).toEqual([topic])
    expect(doc.LambdaFunctionConfigurations.map((c) => c.Id)).toEqual(['other', 'promptpit-thumbnails-media'])
    expect(doc.LambdaFunctionConfigurations[1].Filter.Key.FilterRules).toEqual([{ Name: 'prefix', Value: 'media/' }])
  })

  it('repairs a trigger that listens to Put only', async () => {
    const handlers = {
      ...fullAccount(),
      's3api get-bucket-notification-configuration': () => ({ LambdaFunctionConfigurations: [trigger({ Events: ['s3:ObjectCreated:Put'] })] }),
    }
    await runSetup(applyDev(), deps(handlers))
    const doc = Object.values(callOf('s3api put-bucket-notification-configuration').docs)[0] as { LambdaFunctionConfigurations: { Events: string[] }[] }
    expect(doc.LambdaFunctionConfigurations).toHaveLength(1)
    expect(doc.LambdaFunctionConfigurations[0].Events).toEqual(['s3:ObjectCreated:*'])
  })

  it('treats a permission that already exists as done', async () => {
    const handlers = { ...emptyAccount(), 'lambda add-permission': () => fail('ResourceConflictException', 'AddPermission') }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(0)
    expect(keys()).toContain('s3api put-bucket-notification-configuration')
  })

  it('retries create-function while the new role is not ready yet, then goes on', async () => {
    let tries = 0
    const handlers = {
      ...emptyAccount(),
      'lambda create-function': () => (++tries < 3 ? fail('InvalidParameterValueException', 'CreateFunction', NOT_ASSUMABLE) : functionConfig()),
    }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(0)
    expect(callsOf('lambda create-function')).toHaveLength(3)
    expect(sleeps).toHaveLength(2)
    expect(sleeps.every((ms) => ms >= 1000)).toBe(true)
  })

  it('stops after the last retry and names the step', async () => {
    const handlers = { ...emptyAccount(), 'lambda create-function': () => fail('InvalidParameterValueException', 'CreateFunction', NOT_ASSUMABLE) }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain('create-function promptpit-thumbnails-dev')
    expect(stderr.join('\n')).toContain('InvalidParameterValueException')
    expect(callsOf('lambda create-function')).toHaveLength(9)
    expect(keys()).not.toContain('s3api put-bucket-notification-configuration')
  })

  it('does not retry another InvalidParameterValueException: it fails at once, with no sleep', async () => {
    const handlers = { ...emptyAccount(), 'lambda create-function': () => fail('InvalidParameterValueException', 'CreateFunction', 'Value nodejs99.x at runtime is not supported') }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(callsOf('lambda create-function')).toHaveLength(1)
    expect(sleeps).toEqual([])
  })

  it('does not retry when the role already existed before this run', async () => {
    const handlers = { ...emptyAccount(), 'iam get-role': () => ({ Role: {} }), 'lambda create-function': () => fail('InvalidParameterValueException', 'CreateFunction', NOT_ASSUMABLE) }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(callsOf('lambda create-function')).toHaveLength(1)
    expect(sleeps).toEqual([])
  })

  it('stops before any write when the permission statement exists with wrong conditions, and prints the remove-permission hint', async () => {
    const wide = permissionStatement('promptpit-abc-dev', { Condition: { StringEquals: { 'AWS:SourceAccount': ACCOUNT } } })
    const handlers = { ...fullAccount(), 'lambda get-policy': () => ({ Policy: JSON.stringify({ Statement: [wide] }) }) }
    for (const options of [applyDev(['--profile', 'lesson', '--region', 'eu-north-1']), dev()]) {
      calls = []
      stderr.length = 0
      expect(await runSetup(options, deps(handlers))).toBe(1)
      const err = stderr.join('\n')
      expect(err).toContain('aws lambda remove-permission --function-name promptpit-thumbnails-dev --statement-id s3-invoke-promptpit-abc-dev')
      expect(err).toContain('then run again with --apply')
      for (const c of calls) expect(READ_ONLY.has(c.key)).toBe(true)
    }
    expect(stderr.join('\n')).not.toContain('--profile lesson')
    stderr.length = 0
    await runSetup(applyDev(['--profile', 'lesson', '--region', 'eu-north-1']), deps(handlers))
    expect(stderr.join('\n')).toContain('--statement-id s3-invoke-promptpit-abc-dev --profile lesson --region eu-north-1')
  })

  it('stops on a denied call with the step name, before the trigger', async () => {
    const handlers = { ...emptyAccount(), 'logs put-retention-policy': () => fail('AccessDeniedException', 'PutRetentionPolicy') }
    expect(await runSetup(applyDev(), deps(handlers))).toBe(1)
    expect(stderr.join('\n')).toContain('put-retention-policy')
    expect(keys()).not.toContain('s3api put-bucket-notification-configuration')
  })

  it('calls no service outside the free setup, and never deletes', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    expect(keys().filter((k) => /delete-(?!bucket-cors)|remove-|put-bucket-versioning/.test(k))).toEqual([])
    const allowed = ['budgets', 'configure', 'freetier', 'iam', 'lambda', 'logs', 's3api', 'sts']
    expect(calls.map((c) => c.args[0]).filter((s) => !allowed.includes(s))).toEqual([])
  })

  it('deletes its temporary documents', async () => {
    await runSetup(applyDev(), deps(emptyAccount()))
    expect(readdirSync(tempDocs)).toEqual([])
  })
})

describe('thumbnail Lambda: zip and dry run', () => {
  it('refuses a missing zip with the build hint, in a dry run and on apply, before any AWS write', async () => {
    zipPresent = false
    for (const options of [dev(), applyDev()]) {
      calls = []
      stderr.length = 0
      expect(await runSetup(options, deps(emptyAccount()))).toBe(1)
      expect(stderr.join('\n')).toContain('Run npm run lambda:build')
      expect(stderr.join('\n')).toContain(ZIP)
      for (const c of calls) expect(READ_ONLY.has(c.key)).toBe(true)
    }
  })

  it('does not need the zip for --verify', async () => {
    zipPresent = false
    await runSetup(parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'me@example.com', '--verify']), deps(emptyAccount()))
    expect(stderr.join('\n')).not.toContain('lambda:build')
  })

  it('lists the Lambda commands without running them, with no secret', async () => {
    expect(await runSetup(dev(), deps(emptyAccount()))).toBe(0)
    const text = stdout.join('\n')
    expect(text).toMatch(/aws iam create-role --role-name promptpit-thumbnails-dev-role/)
    expect(text).toMatch(/aws lambda create-function --function-name promptpit-thumbnails-dev --runtime nodejs26\.x --architectures arm64/)
    expect(text).toMatch(/aws logs put-retention-policy --log-group-name \/aws\/lambda\/promptpit-thumbnails-dev --retention-in-days 3/)
    expect(text).toMatch(/aws lambda add-permission --function-name promptpit-thumbnails-dev --statement-id s3-invoke-promptpit-abc-dev .*--principal s3\.amazonaws\.com .*--source-account 123456789012/)
    expect(text).toMatch(/aws s3api put-bucket-notification-configuration --bucket promptpit-abc-dev/)
    expect(text).not.toMatch(/put-bucket-notification-configuration --bucket promptpit-abc-test/)
    expect(text).toContain('Trigger on promptpit-abc-dev (s3:ObjectCreated:*, prefix media/): new')
    expect(text).not.toContain(SECRET)
  })

  it('shows an existing setup as existing', async () => {
    expect(await runSetup(dev(), deps(fullAccount()))).toBe(0)
    const text = stdout.join('\n')
    expect(text).toContain('Lambda role promptpit-thumbnails-dev-role: exists')
    expect(text).toContain('Lambda promptpit-thumbnails-dev in eu-central-1: exists')
    expect(text).toContain('Trigger on promptpit-abc-dev (s3:ObjectCreated:*, prefix media/): exists')
    expect(text).not.toContain('create-function')
    expect(text).not.toContain('add-permission')
  })
})

describe('thumbnail Lambda: verify', () => {
  const verifyOptions = () => parseArgs(['--dev', '--bucket', 'promptpit-abc', '--email', 'me@example.com', '--verify'])
  const lifecycleFor = (role: string) => ({ Rules: lifecycleConfig(role).Rules })

  /** A fully correct dev account. */
  function good(): Record<string, Handler> {
    const base = fullAccount()
    writeFileSync(
      join(dir, '.env.local'),
      `AWS_REGION=eu-central-1\nS3_BUCKET=promptpit-abc-dev\nS3_TEST_BUCKET=promptpit-abc-test\nAWS_ACCESS_KEY_ID=${KEY_ID}\nAWS_SECRET_ACCESS_KEY=${SECRET}\n`,
    )
    const roleOf = (a: string[]) => (bucketOf(a).endsWith('-test') ? 'test' : 'dev')
    return {
      ...base,
      's3api get-public-access-block': () => ({
        PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true },
      }),
      's3api get-bucket-ownership-controls': () => ({ OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] } }),
      's3api get-bucket-encryption': () => ({ ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }] } }),
      's3api get-bucket-versioning': () => ({}),
      's3api get-bucket-lifecycle-configuration': (a) => lifecycleFor(roleOf(a)),
      's3api get-bucket-cors': (a) => (roleOf(a) === 'test' ? fail('NoSuchCORSConfiguration', 'GetBucketCors') : corsConfig('dev')),
      'iam get-user-policy': () => ({ PolicyDocument: userPolicy(bucketPlan(dev())) }),
    }
  }
  const failsWith = async (handlers: Record<string, Handler>, pattern: RegExp) => {
    stdout.length = 0
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(1)
    expect(stdout.filter((l) => l.startsWith('FAIL ')).some((l) => pattern.test(l)), stdout.join('\n')).toBe(true)
  }

  it('prints ok for each Lambda check on a correct account', async () => {
    expect(await runSetup(verifyOptions(), deps(good()))).toBe(0)
    expect(stdout.some((l) => l.startsWith('FAIL'))).toBe(false)
    const text = stdout.join('\n')
    expect(text).toContain('ok promptpit-abc-dev: trigger is s3:ObjectCreated:* on prefix media/ only')
    expect(text).toContain('ok promptpit-abc-test: no thumbnail trigger')
    expect(text).toMatch(/ok Lambda promptpit-thumbnails-dev: runtime is nodejs26\.x/)
    expect(text).toMatch(/ok Lambda promptpit-thumbnails-dev: architecture is arm64/)
    expect(text).toMatch(/ok Lambda promptpit-thumbnails-dev: memory is 512 MB/)
    expect(text).toMatch(/ok Lambda promptpit-thumbnails-dev: timeout is 15 s/)
    expect(text).toMatch(/ok log group \/aws\/lambda\/promptpit-thumbnails-dev: retention is 3 days/)
    expect(text).toMatch(/ok Lambda permission s3-invoke-promptpit-abc-dev/)
    expect(text).toMatch(/ok Lambda role policy promptpit-thumbnails-s3 matches/)
    for (const c of calls) expect(c.key).toMatch(/ (get|list|describe|head)-/)
  })

  it('FAILs when the trigger is missing', async () => {
    await failsWith({ ...good(), 's3api get-bucket-notification-configuration': () => ({}) }, /promptpit-abc-dev: trigger/)
  })

  it('FAILs when the trigger prefix is not media/ (or has a suffix rule too)', async () => {
    const filter = (rules: unknown[]) => ({
      's3api get-bucket-notification-configuration': () => ({ LambdaFunctionConfigurations: [trigger({ Filter: { Key: { FilterRules: rules } } })] }),
    })
    await failsWith({ ...good(), ...filter([{ Name: 'Prefix', Value: 'uploads/' }]) }, /trigger/)
    await failsWith({ ...good(), ...filter([{ Name: 'Prefix', Value: '' }]) }, /trigger/)
    await failsWith({ ...good(), ...filter([]) }, /trigger/)
    await failsWith({ ...good(), ...filter([{ Name: 'Prefix', Value: 'media/' }, { Name: 'Suffix', Value: '.png' }]) }, /trigger/)
  })

  it('FAILs when the events are not exactly ObjectCreated:*', async () => {
    for (const events of [['s3:ObjectCreated:Put'], ['s3:ObjectCreated:*', 's3:ObjectRemoved:*'], []]) {
      await failsWith({ ...good(), 's3api get-bucket-notification-configuration': () => ({ LambdaFunctionConfigurations: [trigger({ Events: events })] }) }, /trigger/)
    }
  })

  it('FAILs when the trigger points to another function', async () => {
    await failsWith({ ...good(), 's3api get-bucket-notification-configuration': () => ({ LambdaFunctionConfigurations: [trigger({ LambdaFunctionArn: `${FN_ARN}-old` })] }) }, /trigger/)
  })

  it('FAILs when the -test bucket has a thumbnail trigger', async () => {
    await failsWith({ ...good(), 's3api get-bucket-notification-configuration': () => ({ LambdaFunctionConfigurations: [trigger()] }) }, /promptpit-abc-test: no thumbnail trigger/)
  })

  it('FAILs on the wrong runtime, architecture, memory, timeout, handler or role', async () => {
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ Runtime: 'nodejs18.x' }, /runtime/],
      [{ Architectures: ['x86_64'] }, /architecture/],
      [{ MemorySize: 1024 }, /memory/],
      [{ Timeout: 60 }, /timeout/],
      [{ Handler: 'index.other' }, /handler/],
      [{ Role: `arn:aws:iam::${ACCOUNT}:role/other` }, /runs as/],
    ]
    for (const [over, pattern] of cases) await failsWith({ ...good(), 'lambda get-function-configuration': () => functionConfig(over) }, pattern)
  })

  it('FAILs when the function does not exist', async () => {
    await failsWith({ ...good(), 'lambda get-function-configuration': () => fail('ResourceNotFoundException', 'GetFunctionConfiguration') }, /Lambda promptpit-thumbnails-dev/)
  })

  it('FAILs when the log retention is not 3 days or the log group is missing', async () => {
    await failsWith({ ...good(), 'logs describe-log-groups': () => ({ logGroups: [{ logGroupName: '/aws/lambda/promptpit-thumbnails-dev' }] }) }, /retention/)
    await failsWith({ ...good(), 'logs describe-log-groups': () => ({ logGroups: [{ logGroupName: '/aws/lambda/promptpit-thumbnails-dev', retentionInDays: 14 }] }) }, /retention/)
    await failsWith({ ...good(), 'logs describe-log-groups': () => ({ logGroups: [] }) }, /retention/)
  })

  it('FAILs when the S3 permission is missing or too wide', async () => {
    const policyOf = (statements: unknown[]) => ({ 'lambda get-policy': () => ({ Policy: JSON.stringify({ Statement: statements }) }) })
    await failsWith({ ...good(), ...policyOf([]) }, /permission/)
    await failsWith({ ...good(), 'lambda get-policy': () => fail('ResourceNotFoundException', 'GetPolicy') }, /permission/)
    const wide = permissionStatement('promptpit-abc-dev', { Condition: { StringEquals: { 'AWS:SourceAccount': ACCOUNT } } })
    await failsWith({ ...good(), ...policyOf([wide]) }, /permission/)
    const other = permissionStatement('promptpit-abc-dev', {
      Condition: { StringEquals: { 'AWS:SourceAccount': '999999999999' }, ArnLike: { 'AWS:SourceArn': 'arn:aws:s3:::promptpit-abc-dev' } },
    })
    await failsWith({ ...good(), ...policyOf([other]) }, /permission/)
    const anyone = permissionStatement('promptpit-abc-dev', { Principal: '*' })
    await failsWith({ ...good(), ...policyOf([anyone]) }, /permission/)
  })

  it('FAILs when the role trust, its policy or the basic logs policy is wrong', async () => {
    const trust = (statement: unknown) => ({ 'iam get-role': () => ({ Role: { AssumeRolePolicyDocument: { Version: '2012-10-17', Statement: [statement] } } }) })
    await failsWith({ ...good(), ...trust({ Effect: 'Allow', Principal: { Service: 'ec2.amazonaws.com' }, Action: 'sts:AssumeRole' }) }, /may assume/)
    await failsWith({ ...good(), ...trust({ Effect: 'Allow', Principal: { Service: ['lambda.amazonaws.com', 'ec2.amazonaws.com'] }, Action: 'sts:AssumeRole' }) }, /may assume/)
    await failsWith({ ...good(), 'iam get-role-policy': () => ({ PolicyDocument: rolePolicyFor('promptpit-zzz') }) }, /role policy/)
    await failsWith({ ...good(), 'iam get-role-policy': () => ({ PolicyDocument: { Version: '2012-10-17', Statement: [] } }) }, /role policy/)
    await failsWith({ ...good(), 'iam list-attached-role-policies': () => ({ AttachedPolicies: [] }) }, /AWSLambdaBasicExecutionRole/)
    const full = { PolicyName: 'AmazonS3FullAccess', PolicyArn: 'arn:aws:iam::aws:policy/AmazonS3FullAccess' }
    await failsWith({ ...good(), 'iam list-attached-role-policies': () => ({ AttachedPolicies: [{ PolicyName: 'AWSLambdaBasicExecutionRole', PolicyArn: BASIC }, full] }) }, /only AWSLambdaBasicExecutionRole/)
    await failsWith({ ...good(), 'iam list-role-policies': () => ({ PolicyNames: ['promptpit-thumbnails-s3', 'extra'] }) }, /only the inline policy promptpit-thumbnails-s3/)
    await failsWith({ ...good(), 'iam list-role-policies': () => ({ PolicyNames: [] }) }, /only the inline policy promptpit-thumbnails-s3/)
    await failsWith({ ...good(), 'iam get-role': () => fail('NoSuchEntity', 'GetRole') }, /Lambda role/)
  })

  it('prints the remove-permission hint for a statement with the right id but missing conditions', async () => {
    const wide = permissionStatement('promptpit-abc-dev', { Condition: { StringEquals: { 'AWS:SourceAccount': ACCOUNT } } })
    await failsWith({ ...good(), 'lambda get-policy': () => ({ Policy: JSON.stringify({ Statement: [wide] }) }) }, /permission/)
    const hint = stdout.find((l) => l.includes('remove-permission'))
    expect(hint).toContain('aws lambda remove-permission --function-name promptpit-thumbnails-dev --statement-id s3-invoke-promptpit-abc-dev --region eu-central-1')
    expect(hint).toContain('then run with --apply')
  })

  it('prints no hint when the statement is missing altogether', async () => {
    await failsWith({ ...good(), 'lambda get-policy': () => ({ Policy: JSON.stringify({ Statement: [] }) }) }, /permission/)
    expect(stdout.some((l) => l.includes('remove-permission'))).toBe(false)
  })

  it('FAILs when the package type is not Zip', async () => {
    await failsWith({ ...good(), 'lambda get-function-configuration': () => functionConfig({ PackageType: 'Image' }) }, /package type/)
  })

  it('prints an info line (never a FAIL) on whether the deployed code matches the local zip', async () => {
    expect(await runSetup(verifyOptions(), deps(good()))).toBe(0)
    expect(stdout).toContain(`info Lambda promptpit-thumbnails-dev: deployed code matches ${ZIP}`)
    stdout.length = 0
    const handlers = { ...good(), 'lambda get-function-configuration': () => functionConfig({ CodeSha256: 'OLD' }) }
    expect(await runSetup(verifyOptions(), deps(handlers))).toBe(0)
    expect(stdout).toContain(`info Lambda promptpit-thumbnails-dev: deployed code differs from ${ZIP}`)
    expect(stdout.some((l) => l.startsWith('FAIL'))).toBe(false)
  })

  it('prints no code info line when the zip does not exist', async () => {
    zipPresent = false
    expect(await runSetup(verifyOptions(), deps(good()))).toBe(0)
    expect(stdout.some((l) => l.startsWith('info '))).toBe(false)
  })

  it('FAILs when the role policy reaches the other environment, and checks only its own function', async () => {
    await failsWith({ ...good(), 'iam get-role-policy': () => ({ PolicyDocument: rolePolicyFor('promptpit-abc') }) }, /role policy/)
    expect(stdout).toContain('FAIL Lambda role policy: no access to promptpit-abc')
    const own = rolePolicyFor('promptpit-abc-dev')
    const theirs = rolePolicyFor('promptpit-abc')
    const both = { ...own, Statement: own.Statement.map((st: { Resource: string[] }, i: number) => ({ ...st, Resource: [...st.Resource, ...theirs.Statement[i].Resource] })) }
    await failsWith({ ...good(), 'iam get-role-policy': () => ({ PolicyDocument: both }) }, /no access to promptpit-abc/)
    stdout.length = 0
    expect(await runSetup(verifyOptions(), deps(good()))).toBe(0)
    expect(stdout).toContain('ok Lambda role policy: no access to promptpit-abc')
    expect(calls.flatMap((c) => c.args).filter((a) => /promptpit-thumbnails(-role)?$/.test(a))).toEqual([])
  })

  it('verifies the production function and role in a production run, and that its role cannot reach -dev', async () => {
    const options = parseArgs(['--bucket', 'promptpit-abc', '--email', 'me@example.com', '--origin', 'https://app.example.com', '--verify'])
    writeFileSync(join(dir, '.env.production.local'), `AWS_REGION=eu-central-1\nS3_BUCKET=promptpit-abc\nAWS_ACCESS_KEY_ID=${KEY_ID}\nAWS_SECRET_ACCESS_KEY=${SECRET}\n`)
    const handlers: Record<string, Handler> = {
      ...good(),
      's3api get-bucket-lifecycle-configuration': () => lifecycleFor('prod'),
      's3api get-bucket-cors': () => corsConfig('prod', 'https://app.example.com'),
      'iam get-user-policy': () => ({ PolicyDocument: userPolicy(bucketPlan(options)) }),
      ...lambdaSetUp(['promptpit-abc'], true),
    }
    expect(await runSetup(options, deps(handlers))).toBe(0)
    expect(stdout).toContain('ok Lambda role policy: no access to promptpit-abc-dev')
    expect(stdout.some((l) => l.includes('Lambda promptpit-thumbnails: runtime is nodejs26.x'))).toBe(true)
    expect(calls.flatMap((c) => c.args).filter((a) => a.includes('thumbnails-dev'))).toEqual([])
    handlers['iam get-role-policy'] = () => ({ PolicyDocument: rolePolicyFor('promptpit-abc-dev') })
    stdout.length = 0
    expect(await runSetup(options, deps(handlers))).toBe(1)
    expect(stdout).toContain('FAIL Lambda role policy: no access to promptpit-abc-dev')
  })

  it('treats a wildcard in the bucket part of a role policy resource as reaching the other bucket', async () => {
    const own = rolePolicyFor('promptpit-abc-dev')
    for (const resource of ['arn:aws:s3:::*', 'arn:aws:s3:::promptpit-*', 'arn:aws:s3:::promptpit-abc*/media/*', 'arn:aws:s3:::promptpit-ab?/media/*', '*', 'arn:aws:s3:::*/thumbs/*']) {
      const widened = { ...own, Statement: [...own.Statement, { Sid: 'Wide', Effect: 'Allow', Action: 's3:GetObject', Resource: resource }] }
      stdout.length = 0
      await failsWith({ ...good(), 'iam get-role-policy': () => ({ PolicyDocument: widened }) }, /no access to promptpit-abc$/)
    }
    const notResource = { ...own, Statement: [...own.Statement, { Sid: 'Not', Effect: 'Allow', Action: 's3:GetObject', NotResource: 'arn:aws:s3:::other/*' }] }
    await failsWith({ ...good(), 'iam get-role-policy': () => ({ PolicyDocument: notResource }) }, /no access to promptpit-abc$/)
  })

  it('FAILs on any thumbnail entry of the -test bucket: our Id, or a function of either environment', async () => {
    const entries = [
      { Id: 'promptpit-thumbnails-media', LambdaFunctionArn: 'arn:aws:lambda:eu-central-1:1:function:unrelated', Events: ['s3:ObjectCreated:*'] },
      { Id: 'x', LambdaFunctionArn: PROD_FN_ARN, Events: ['s3:ObjectCreated:*'] },
      { Id: 'x', LambdaFunctionArn: FN_ARN, Events: ['s3:ObjectCreated:*'] },
      { Id: 'x', LambdaFunctionArn: `arn:aws:lambda:eu-north-1:${ACCOUNT}:function:promptpit-thumbnails-dev:live`, Events: ['s3:ObjectCreated:*'] },
    ]
    for (const entry of entries) {
      const handlers = {
        ...good(),
        's3api get-bucket-notification-configuration': (a: string[]) =>
          bucketOf(a).endsWith('-test') ? { LambdaFunctionConfigurations: [entry] } : { LambdaFunctionConfigurations: [trigger()] },
      }
      await failsWith(handlers, /promptpit-abc-test: no thumbnail trigger/)
    }
    const other = { Id: 'other', LambdaFunctionArn: 'arn:aws:lambda:eu-central-1:1:function:other', Events: ['s3:ObjectRemoved:*'] }
    stdout.length = 0
    const fine = { ...good(), 's3api get-bucket-notification-configuration': (a: string[]) => (bucketOf(a).endsWith('-test') ? { LambdaFunctionConfigurations: [other] } : { LambdaFunctionConfigurations: [trigger()] }) }
    expect(await runSetup(verifyOptions(), deps(fine))).toBe(0)
  })

  it('checks the production bucket trigger in a production run', async () => {
    const options = parseArgs(['--bucket', 'promptpit-abc', '--email', 'me@example.com', '--origin', 'https://app.example.com', '--verify'])
    writeFileSync(join(dir, '.env.production.local'), `AWS_REGION=eu-central-1\nS3_BUCKET=promptpit-abc\nAWS_ACCESS_KEY_ID=${KEY_ID}\nAWS_SECRET_ACCESS_KEY=${SECRET}\n`)
    const handlers: Record<string, Handler> = {
      ...good(),
      's3api get-bucket-lifecycle-configuration': () => lifecycleFor('prod'),
      's3api get-bucket-cors': () => corsConfig('prod', 'https://app.example.com'),
      'iam get-user-policy': () => ({ PolicyDocument: userPolicy(bucketPlan(options)) }),
      ...lambdaSetUp(['promptpit-abc'], true),
    }
    expect(await runSetup(options, deps(handlers))).toBe(0)
    expect(stdout).toContain('ok promptpit-abc: trigger is s3:ObjectCreated:* on prefix media/ only')
    handlers['s3api get-bucket-notification-configuration'] = () => ({})
    stdout.length = 0
    expect(await runSetup(options, deps(handlers))).toBe(1)
    expect(stdout).toContain('FAIL promptpit-abc: trigger is s3:ObjectCreated:* on prefix media/ only')
  })
})

describe('createNodeFs', () => {
  it('writes temp documents under the temp dir and removes them', () => {
    const real = createNodeFs({ cwd: dir, tmpDir: tempDocs })
    const path = real.writeTemp('doc.json', '{"a":1}')
    expect(path.startsWith(tempDocs)).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('{"a":1}')
    real.removeTemp(path)
    expect(readdirSync(tempDocs)).toEqual([])
  })

  it('reads a missing env file as null', () => {
    expect(createNodeFs({ cwd: dir, tmpDir: tempDocs }).readEnv('.env.local')).toBeNull()
  })
})
