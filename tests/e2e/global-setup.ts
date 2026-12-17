// Before every run: a fresh local e2e database (migrated and seeded), a check that the server is on it, then the two
// accounts specs sign in as, made through the real routes. The dev database is never touched.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, request, type FullConfig } from '@playwright/test'
import pg from 'pg'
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
  await warmLazyModules(baseURL)
  for (const [key, account] of Object.entries(ACCOUNTS)) {
    const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } })
    const signUp = await api.post('/api/auth/sign-up/email', {
      data: { name: account.name, email: account.email, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
    })
    expect(signUp.status(), `sign up ${account.email}`).toBe(200)
    // An ADMIN_EMAILS address is admin only once verified (SEC.1). A real owner proves it with GitHub or Google; here the
    // test database is told directly (test-only setup, no bypass in the app), then the sign-in promotes the account.
    if (E2E_ENV.ADMIN_EMAILS!.split(',').map((email) => email.trim()).includes(account.email)) {
      await markEmailVerified(account.email)
      const signIn = await api.post('/api/auth/sign-in/email', { data: { email: account.email, password: PASSWORD } })
      expect(signIn.status(), `sign in ${account.email}`).toBe(200)
    }
    const onboarding = await api.post('/api/data/me/onboarding', { data: { handle: account.handle } })
    expect(onboarding.status(), `onboard ${account.email}`).toBe(200)
    expect((await onboarding.json()).data.user.role).toBe(key)
    await api.storageState({ path: authFile(key as keyof typeof ACCOUNTS) })
    await api.dispose()
  }
}

async function markEmailVerified(email: string): Promise<void> {
  const db = new pg.Client({ connectionString: E2E_ENV.DATABASE_URL })
  await db.connect()
  try {
    const updated = await db.query('UPDATE "user" SET email_verified = true WHERE email = $1', [email])
    expect(updated.rowCount, `verify ${email}`).toBe(1)
  } finally {
    await db.end()
  }
}

// The lazy screens and overlays the specs open. The dev server transforms a module on its first request; asking for each one
// here (one at a time, before any worker starts) keeps that cost out of the 5 s expectations of the first test that opens it,
// and out of the fetch that failed while a worker was still waiting for the module (a cold Dock.tsx under two workers).
// A failed request is not an error: the module is only warmed, and a test that needs it asks again.
const LAZY_MODULES = [
  'features/chat-dock/Dock.tsx',
  'features/chat-dock/DockListPopup.tsx',
  'features/composer/ComposerDialog.tsx',
  'features/composer/ComposerPage.tsx',
  'features/post-card/EditPostDialog.tsx',
  'features/post-card/ReactionPicker.tsx',
  'features/engagement/LikersDialog.tsx',
  'features/messages/MessagesLayout.tsx',
  'features/messages/MessagesPage.tsx',
  'features/messages/ThreadPage.tsx',
  'features/people/PeoplePage.tsx',
  'features/profile/ProfilePage.tsx',
  'features/post-detail/PostDetailPage.tsx',
  'features/feed/SideColumn.tsx',
  'features/feed/ProfileSummary.tsx',
]

async function warmLazyModules(baseURL: string): Promise<void> {
  for (const module of LAZY_MODULES) {
    await fetch(new URL(`/src/${module}`, baseURL)).then((response) => response.arrayBuffer()).catch(() => undefined)
  }
}
