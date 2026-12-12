// `npm run test:s3` (PLAN IM.7): runs the live S3 tests (`*.s3.test.ts`, the `s3` Vitest project) on the `-test` bucket
// with the dev keys of .env.local. They call AWS, so they are not part of `npm run check`. Extra arguments go to Vitest.
// Cross-platform Node, no output of env values.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { s3TestEnv, SETUP_HINT } from './test-s3-lib.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const envFile = new URL('../.env.local', import.meta.url)

let env
try {
  env = { ...s3TestEnv(existsSync(envFile) ? readFileSync(envFile, 'utf8') : '', process.env), PP_S3_TESTS: '1' }
} catch (error) {
  console.error(error instanceof Error ? error.message : SETUP_HINT)
  process.exit(1)
}

const vitest = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url))
const child = spawn(process.execPath, [vitest, 'run', '--project', 's3', ...process.argv.slice(2)], { cwd: root, env, stdio: 'inherit' })
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
