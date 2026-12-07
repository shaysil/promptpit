import { describe, expect, it } from 'vitest'
import { adminPasswordBodySchema, DATA_ROUTES, PASSWORD_MAX } from './data-api.ts'

describe('data-api', () => {
  it('builds the M2.7 paths under /api/data', () => {
    expect(DATA_ROUTES.me()).toBe('/api/data/me')
    expect(DATA_ROUTES.onboarding()).toBe('/api/data/me/onboarding')
    expect(DATA_ROUTES.adminAccounts()).toBe('/api/data/admin/accounts')
    expect(DATA_ROUTES.adminPassword('01ABC')).toBe('/api/data/admin/accounts/01ABC/password')
    expect(DATA_ROUTES.adminPassword('a/b c')).toBe('/api/data/admin/accounts/a%2Fb%20c/password')
  })

  it('the admin password body takes 8 to 128 characters and nothing else', () => {
    expect(adminPasswordBodySchema.safeParse({ newPassword: '12345678' }).success).toBe(true)
    expect(adminPasswordBodySchema.safeParse({ newPassword: 'x'.repeat(PASSWORD_MAX) }).success).toBe(true)
    expect(adminPasswordBodySchema.safeParse({ newPassword: '1234567' }).success).toBe(false)
    expect(adminPasswordBodySchema.safeParse({ newPassword: 'x'.repeat(PASSWORD_MAX + 1) }).success).toBe(false)
    expect(adminPasswordBodySchema.safeParse({ newPassword: '12345678', userId: 'x' }).success).toBe(false)
    expect(adminPasswordBodySchema.safeParse({}).success).toBe(false)
  })
})
