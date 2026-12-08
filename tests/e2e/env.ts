// The e2e server's settings (.env.e2e) and the accounts global setup creates.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

export const E2E_ENV = parseEnv(readFileSync(new URL('../../.env.e2e', import.meta.url), 'utf8')) as Record<string, string>

export const PASSWORD = 'e2e-password-1'

export const ACCOUNTS = {
  member: { name: 'E2E Member', email: 'member@e2e.test', handle: 'e2e-member' },
  admin: { name: 'E2E Admin', email: 'admin@e2e.test', handle: 'e2e-admin' },
} as const

export const authFile = (account: keyof typeof ACCOUNTS) =>
  fileURLToPath(new URL(`../../test-results/.auth/${account}.json`, import.meta.url))
