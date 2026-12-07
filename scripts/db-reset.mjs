// Rebuilds a LOCAL database from nothing: creates it if missing, drops schema `public`, migrates and seeds.
// `npm run db:reset [name]`; the optional name is for the e2e database. Always refuses a non-local DATABASE_URL and
// exits 1 before connecting (PLAN M2.5). Never takes --remote.
import { resolveResetTarget } from './db-target.mjs'

let handle
try {
  const target = resolveResetTarget(process.argv.slice(2), process.env)
  // Loaded only after the target passed the local-only check, so a refusal is immediate.
  const { default: pg } = await import('pg')
  const { createDb } = await import('../api/_db/client.ts')
  const { migrateDb } = await import('../api/_db/migrate.ts')
  const { seed } = await import('../api/_db/seed/index.ts')
  const quote = (name) => `"${name.replaceAll('"', '""')}"`

  const admin = new pg.Client({ connectionString: target.adminUrl, connectionTimeoutMillis: 5000 })
  admin.on('error', () => {})
  await admin.connect()
  try {
    const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [target.database])
    if (found.rowCount === 0) {
      await admin.query(`CREATE DATABASE ${quote(target.database)}`)
      console.log(`Created database ${target.database}.`)
    }
  } finally {
    await admin.end()
  }

  handle = createDb(target.url, { max: 1 })
  await handle.db.$client.query('DROP SCHEMA IF EXISTS public CASCADE')
  await handle.db.$client.query('CREATE SCHEMA public')
  await migrateDb(target.url)
  const { inserted } = await seed(handle.db, new Date())
  console.log(`Reset local database ${target.database} at ${target.host}: migrated and seeded (${inserted} rows).`)
} catch (error) {
  console.error(`db:reset failed: ${error instanceof Error ? error.message : 'unknown error'}`)
  process.exitCode = 1
} finally {
  await handle?.close()
}
