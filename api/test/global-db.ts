// Vitest globalSetup for the `db` project (PLAN M2.3). Gives this run an id, sweeps leftovers of crashed runs, and
// builds the migrated template `pp_test_tpl_<id>` that every createTestDb() clones. Teardown drops only this run's
// databases, so concurrent runs (two terminals, watch mode plus `check`) never destroy each other.
import type { TestProject } from 'vitest/node'
import { migrateDb } from '../_db/migrate.ts'
import {
  dropRunDatabases,
  dropStaleTestDatabases,
  isConnectionError,
  newRunId,
  START_DOCKER_HINT,
  templateName,
  testAdminUrl,
  withAdmin,
  withDatabase,
} from './db.ts'
import { guardTestEnv } from './guard.ts'

let runId: string | undefined

export async function setup(project: TestProject): Promise<void> {
  guardTestEnv() // before anything connects; also cleans the env that the workers inherit
  const id = newRunId()
  try {
    await dropStaleTestDatabases({ keepRunId: id })
  } catch (error) {
    // Only "nobody is listening" means Docker is down; a bad password or a SQL error should say what it is.
    if (isConnectionError(error)) throw new Error(`The test database is not reachable. ${START_DOCKER_HINT}`, { cause: error })
    throw error
  }
  runId = id
  try {
    await withAdmin((admin) => admin.query(`CREATE DATABASE "${templateName(id)}"`))
    await migrateDb(withDatabase(testAdminUrl(), templateName(id)))
  } catch (error) {
    await dropRunDatabases(id).catch(() => {})
    throw error
  }
  project.provide('ppRunId', id)
}

export async function teardown(): Promise<void> {
  if (runId) await dropRunDatabases(runId).catch(() => {})
}
