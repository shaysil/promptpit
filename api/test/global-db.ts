// Vitest globalSetup for the `server` project (PLAN M2.3): rebuilds the migrated template database that
// every createTestDb() clones, and removes all pp_test_* databases afterwards.
import { migrateDb } from '../_db/migrate.ts'
import { START_DOCKER_HINT, TEMPLATE_DB, testAdminUrl, withAdmin, withDatabase } from './db.ts'

async function dropTestDatabases(): Promise<void> {
  await withAdmin(async (admin) => {
    const { rows } = await admin.query<{ datname: string }>(
      `SELECT datname FROM pg_database WHERE datname LIKE 'pp\_test\_%'`,
    )
    for (const { datname } of rows) await admin.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`)
  })
}

export async function setup(): Promise<void> {
  try {
    await dropTestDatabases()
  } catch (error) {
    if ((error as Error).name === 'ConfigError') throw error
    throw new Error(`The test database is not reachable. ${START_DOCKER_HINT}`, { cause: error })
  }
  await withAdmin((admin) => admin.query(`CREATE DATABASE "${TEMPLATE_DB}"`))
  await migrateDb(withDatabase(testAdminUrl(), TEMPLATE_DB))
}

export async function teardown(): Promise<void> {
  await dropTestDatabases().catch(() => {})
}
