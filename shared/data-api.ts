// Wire contract of the data routes (PLAN M2.7 onward, SPEC §8.5). Shared by api/ (which serves them) and src/data
// (which calls them). Relative imports with extensions: api/ is type-checked with nodenext. M2.7 adds the first part;
// M2.8, M2.9 and M2.12 append theirs.
import { z } from 'zod'
import type { User } from './domain/types.ts'
import { LIMITS } from './domain/limits.ts'

/** What `GET /me` and `POST /me/onboarding` return: the person, their email (only they ever see it) and onboarding state. */
export interface SessionInfo {
  user: User
  email: string
  onboarded: boolean
}

/** One row of the admin's account list (accounts that have a password; seed people are not accounts). */
export interface AccountSummary {
  userId: string
  displayName: string
  /** null for an account whose profile has not been created yet (sign-up's profile step failed). */
  handle: string | null
  email: string
  createdAt: string
}

/** Better Auth's own limit for a password (`emailAndPassword.maxPasswordLength`). */
export const PASSWORD_MAX = 128

/** `POST /admin/accounts/:userId/password`. Same length rules as sign-up. */
export const adminPasswordBodySchema = z.strictObject({
  newPassword: z.string().min(LIMITS.passwordMin).max(PASSWORD_MAX),
})
export type AdminPasswordBody = z.infer<typeof adminPasswordBodySchema>

/** Path builders for the data routes (everything is under /api/data). */
export const DATA_ROUTES = {
  me: () => '/api/data/me',
  onboarding: () => '/api/data/me/onboarding',
  adminAccounts: () => '/api/data/admin/accounts',
  adminPassword: (userId: string) => `/api/data/admin/accounts/${encodeURIComponent(userId)}/password`,
} as const
