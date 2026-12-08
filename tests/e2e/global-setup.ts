// Before every run: a fresh local e2e database (migrated and seeded), a check that the server is on it, then the two
// accounts specs sign in as, made through the real routes. The dev database is never touched.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, request, type FullConfig } from '@playwright/test'
import { ACCOUNTS, E2E_ENV, PASSWORD, authFile } from './env.ts'
import { verifyServerDatabase } from './verify-server.ts'

const E2E_DATABASE = 'promptpit_e2e'

export default async function globalSetup(config: FullConfig) {
  // db:reset refuses a non-local URL itself; the name check stops a wrong .env.e2e from wiping the dev database.
  if (new URL(E2E_ENV.DATABASE_URL!).pathname !== `/${E2E_DATABASE}`) {
    throw new Error(`.env.e2e must point DATABASE_URL at the ${E2E_DATABASE} database`)
  }
  execFileSync(process.execPath, ['scripts/db-reset.mjs', E2E_DATABASE], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    env: { ...process.env, DATABASE_URL: E2E_ENV.DATABASE_URL },
    stdio: 'inherit',
  })

  const baseURL = config.projects[0]!.use.baseURL!
  await verifyServerDatabase(baseURL)
  for (const [key, account] of Object.entries(ACCOUNTS)) {
    const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } })
    const signUp = await api.post('/api/auth/sign-up/email', {
      data: { name: account.name, email: account.email, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
    })
    expect(signUp.status(), `sign up ${account.email}`).toBe(200)
    const onboarding = await api.post('/api/data/me/onboarding', { data: { handle: account.handle } })
    expect(onboarding.status(), `onboard ${account.email}`).toBe(200)
    expect((await onboarding.json()).data.user.role).toBe(key)
    await api.storageState({ path: authFile(key as keyof typeof ACCOUNTS) })
    await api.dispose()
  }
}
