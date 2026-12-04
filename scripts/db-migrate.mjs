// Applies drizzle/*.sql. Local by default; `--remote` is run only by the owner (PLAN M2.3).
import { migrateDb } from '../api/_db/migrate.ts'
import { resolveMigrationTarget } from './db-target.mjs'

try {
  const argv = process.argv.slice(2)
  if (argv.includes('--remote')) process.loadEnvFile('.env.production.local')
  const target = resolveMigrationTarget(argv, process.env)
  console.log(`Migrating ${target.remote ? 'REMOTE' : 'local'} database at ${target.host}`)
  await migrateDb(target.url)
  console.log('Migrations are up to date.')
} catch (error) {
  console.error(`db:migrate failed: ${error instanceof Error ? error.message : 'unknown error'}`)
  process.exit(1)
}
