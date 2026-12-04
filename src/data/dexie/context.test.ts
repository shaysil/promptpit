import { describe, expect, it } from 'vitest'
import { createDataContext } from './context'
import { PromptPitDB } from './db'

describe('createDataContext', () => {
  it('threads injected db, now and rng through unchanged', () => {
    const db = new PromptPitDB('promptpit-test-context')
    const now = () => new Date('2026-01-01T00:00:00.000Z')
    const rng = () => 0.5
    const ctx = createDataContext({ db, now, rng })
    expect(ctx.db).toBe(db)
    expect(ctx.now).toBe(now)
    expect(ctx.rng).toBe(rng)
  })

  it('defaults to the real clock, Math.random and a promptpit-mock database', () => {
    const ctx = createDataContext()
    expect(ctx.db.name).toBe('promptpit-mock')
    expect(ctx.rng).toBe(Math.random)
    expect(Math.abs(ctx.now().getTime() - Date.now())).toBeLessThan(1000)
  })
})
