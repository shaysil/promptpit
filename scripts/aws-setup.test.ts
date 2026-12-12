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

type Result = { code: number; stdout: string; stderr: string }
type Handler = (args: string[]) => Result | object
type Call = { key: string; args: string[]; docs: Record<string, unknown> }

const SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYSECRETKEY'
const KEY_ID = 'AKIAIOSFODNN7ABCD'
const ACCOUNT = '123456789012'

const fail = (code: string, operation = 'Something'): Result => ({
  code: 254,
  stdout: '',
  stderr: `\nAn error occurred (${code}) when calling the ${operation} operation: nope`,
})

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

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aws-setup-test-'))
  tempDocs = join(dir, 'tmp')
  mkdirSync(tempDocs)
  calls = []
  stdout = []
  stderr = []
  written = new Map()
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** A runner that records each call, resolves `file://` documents to their content, and answers from `handlers`. */
function deps(handlers: Record<string, Handler>, now = new Date('2026-12-11T10:00:00Z')) {
  const real = createNodeFs({ cwd: dir, tmpDir: tempDocs })
  const fs = {
    ...real,
    writeTemp(name: string, content: string) {
      const path = real.writeTemp(name, content)
      written.set(path, content)
      return path
    },
  }
  return {
    fs,
    now,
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
    expect(text).toContain('Lambda: not set up yet (images milestone)')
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
    expect([...services].sort()).toEqual(['budgets', 'configure', 'freetier', 'iam', 's3api', 'sts'])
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
