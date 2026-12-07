// Inserts the seed world. Idempotent. Local by default; `--remote` is run only by the owner (PLAN M2.5).
import { createDb } from '../api/_db/client.ts'
import { seed } from '../api/_db/seed/index.ts'
import { resolveMigrationTarget } from './db-target.mjs'

let handle
try {
  const argv = process.argv.slice(2)
  if (argv.includes('--remote')) process.loadEnvFile('.env.production.local')
  const target = resolveMigrationTarget(argv, process.env)
  handle = createDb(target.url, { max: 1 })
  const { inserted } = await seed(handle.db, new Date())
  console.log(`Seeded ${target.remote ? 'REMOTE' : 'local'} database at ${target.host}: ${inserted} new rows.`)
} catch (error) {
  console.error(`db:seed failed: ${error instanceof Error ? error.message : 'unknown error'}`)
  process.exitCode = 1
} finally {
  await handle?.close()
}
