// `npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address> [--apply | --verify]` (PLAN AWS.1).
// Dry run by default. Drives the AWS CLI v2 with the owner's own profile. All logic is in aws-setup-lib.mjs.
// It also deploys the thumbnail Lambda (PLAN IM.23): run `npm run lambda:build` first.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createNodeFs,
  createSpawnRunner,
  findAwsCli,
  LAMBDA_ZIP,
  parseArgs,
  probeCommand,
  runSetup,
  USAGE,
  UsageError,
} from './aws-setup-lib.mjs'

const argv = process.argv.slice(2)
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE)
  process.exit(0)
}

let options
try {
  options = parseArgs(argv)
} catch (error) {
  if (!(error instanceof UsageError)) throw error
  console.error(`${error.message}\n\n${USAGE}`)
  process.exit(2)
}

const command = findAwsCli({ env: process.env, platform: process.platform, probe: probeCommand, exists: existsSync })
if (command === null) {
  console.error('Install the AWS CLI v2, then run aws configure.')
  process.exit(1)
}

process.exitCode = await runSetup(options, {
  aws: createSpawnRunner(command),
  fs: createNodeFs({ cwd: process.cwd() }),
  lambdaZip: resolve(process.cwd(), LAMBDA_ZIP),
  now: new Date(),
  stdout: (line) => console.log(line),
  stderr: (line) => console.error(line),
})
