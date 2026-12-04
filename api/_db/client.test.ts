import { describe, expect, it } from 'vitest'
import { getDb } from './client.ts'

describe('getDb', () => {
  it('refuses to run under Vitest, so a test can never reach the developer database by accident', () => {
    expect(process.env.VITEST).toBeTruthy()
    expect(() => getDb()).toThrow(/createTestDb\(\)/)
    expect(() => getDb()).toThrow(/inject/i)
  })
})
