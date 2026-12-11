// Setup file for the `db` Vitest project: runs in every worker before the test file. See guard.ts.
import { guardTestEnv } from './guard.ts'

guardTestEnv()
