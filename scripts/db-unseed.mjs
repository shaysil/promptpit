// Removes the seed world, leaving real people's own rows. Local by default; `--remote` is run only by the owner.
import { createDb } from '../api/_db/client.ts'
import { unseed } from '../api/_db/unseed.ts'
import { resolveMigrationTarget } from './db-target.mjs'

let handle
try {
  const argv = process.argv.slice(2)
  if (argv.includes('--remote')) process.loadEnvFile('.env.production.local')
  const target = resolveMigrationTarget(argv, process.env)
  handle = createDb(target.url, { max: 1 })
  const { deleted } = await unseed(handle.db)
  console.log(`Unseeded ${target.remote ? 'REMOTE' : 'local'} database at ${target.host}: ${deleted} rows deleted.`)
} catch (error) {
  console.error(`db:unseed failed: ${error instanceof Error ? error.message : 'unknown error'}`)
  process.exitCode = 1
} finally {
  await handle?.close()
}
