import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb } from '../_test/db.ts'

// MK.1 (MK-spec Constraints, "Check first"): does pg_trgm extract Hebrew trigrams in this database's locale?
// The result decides MARKET.fuzzy (MK.2). ILIKE over the normalised title_key and search_text is the matcher either
// way; with fuzzy, word_similarity(q, title_key) >= 0.4 is ORed in. This is the LOCAL result (Postgres 18 container);
// the Neon check is a step of the first deploy that includes the market (PLAN Notes, "MK.1 trigram locale").
let handle: Awaited<ReturnType<typeof createTestDb>>
beforeAll(async () => {
  // An empty clone of template0, so the extension is created from nothing.
  handle = await createTestDb({ migrated: false })
  await handle.db.$client.query('create extension if not exists pg_trgm')
})
afterAll(async () => {
  await handle.drop()
})

const query = async <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await handle.db.$client.query<T>(text, params)).rows

describe('pg_trgm and Hebrew (local Postgres)', () => {
  it('records the database locale settings', async () => {
    const [row] = await query<{ datctype: string; datlocprovider: string; datcollate: string; encoding: string }>(
      `select datctype, datlocprovider, datcollate, pg_encoding_to_char(encoding) as encoding
         from pg_database where datname = current_database()`,
    )
    console.info(`MK.1 locale: ${JSON.stringify(row)}`)
    expect(row.encoding).toBe('UTF8')
  })

  it('extracts Hebrew trigrams: show_trgm is non-empty (multibyte trigrams print as hex hashes)', async () => {
    const [row] = await query<{ trgms: string[] }>(`select show_trgm('שלום') as trgms`)
    console.info(`MK.1 show_trgm('שלום'): ${JSON.stringify(row.trgms)}`)
    expect(row.trgms.length).toBeGreaterThan(0)
    // 4 letters give 5 trigrams: '  ש', ' של', 'שלו', 'לום', 'ום '. Hebrew letters are word characters here.
    expect(row.trgms).toHaveLength(5)
    expect(new Set(row.trgms).size).toBe(5)
    // A non-letter run (here: punctuation) gives none, so the check above is not trivially true.
    expect((await query<{ trgms: string[] }>(`select show_trgm('---') as trgms`))[0].trgms).toHaveLength(0)
  })

  it('finds similarity between a Hebrew phrase and one of its words', async () => {
    const [row] = await query<{ sim: number; word_sim: number }>(
      `select similarity('שלום עולם', 'שלום') as sim, word_similarity('שלום', 'שלום עולם') as word_sim`,
    )
    console.info(`MK.1 similarity: ${JSON.stringify(row)}`)
    expect(row.sim).toBeGreaterThan(0)
    expect(row.word_sim).toBeGreaterThanOrEqual(0.4)
  })

  it('treats Hebrew letters as separate words, not as one run of separators', async () => {
    const [row] = await query<{ one: number; two: number }>(
      `select similarity('שלום', 'עולם') as one, similarity('שלום עולם', 'שלום') as two`,
    )
    // Unrelated Hebrew words are not identical; if Hebrew were dropped as non-word characters both would be 0 or 1.
    expect(row.one).toBeLessThan(1)
    expect(row.two).toBeGreaterThan(row.one)
  })

  it('keeps English behaviour unchanged', async () => {
    const [row] = await query<{ sim: number }>(`select similarity('react hooks', 'react') as sim`)
    expect(row.sim).toBeGreaterThan(0)
  })
})
