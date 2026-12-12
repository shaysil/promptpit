import { describe, expect, it } from 'vitest'
import { LIMITS } from '../domain/limits.ts'
import {
  MAX_MENTIONS,
  MENTION_TOKEN_RE,
  capMentions,
  cutQuote,
  floorLength,
  deserialize,
  diffMentions,
  displayLength,
  displayText,
  mentionIds,
  mentionTrigger,
  rebaseRanges,
  searchKey,
  serialize,
  type MentionRange,
} from './mentions.ts'

// Valid ULIDs (Crockford base32, 26 characters).
const OMAR = '01ARZ3NDEKTSV4RRFFQ69G5FAV'
const NOA = '01BX5ZZKBKACTAV9WEVGEMMVRY'
const DANA = '01H8XGJWBWBAQ4Z4PZ2R5V7K3M'
const handles: Record<string, string> = { [OMAR]: 'omar', [NOA]: 'noa-levi', [DANA]: 'dana' }
const handleOf = (id: string): string | undefined => handles[id]
const tok = (id: string): string => `<@${id}>`

describe('constants', () => {
  it('allows 10 mentions and matches a 26-character ULID token', () => {
    expect(MAX_MENTIONS).toBe(10)
    expect([...tok(OMAR).matchAll(MENTION_TOKEN_RE)].map((m) => m[1])).toEqual([OMAR])
  })
  it('does not match a hand-typed token that is not a ULID', () => {
    for (const bad of ['<@bogus>', '<@>', `<@${OMAR.slice(1)}>`, `<@${OMAR}0>`, `<@${OMAR.toLowerCase()}>`, `<@${'I'.repeat(26)}>`]) {
      expect([...bad.matchAll(MENTION_TOKEN_RE)]).toEqual([])
    }
  })
})

describe('mentionIds', () => {
  it('lists every token in order, repeats included, so callers can count and cut', () => {
    expect(mentionIds(`a ${tok(NOA)} b ${tok(OMAR)} ${tok(NOA)}`)).toEqual([NOA, OMAR, NOA])
    expect(mentionIds('no mentions, <@bogus> is plain text')).toEqual([])
  })
  it('returns all 11 tokens without a cap: the caller enforces MAX_MENTIONS (the 11th is plain text)', () => {
    const ids = Array.from({ length: 11 }, (_, i) => `01ARZ3NDEKTSV4RRFFQ69G5F${String(i).padStart(2, '0')}`)
    const found = mentionIds(ids.map(tok).join(' '))
    expect(found).toHaveLength(11)
    expect(found.length > MAX_MENTIONS).toBe(true)
    expect(found.slice(0, MAX_MENTIONS)).toEqual(ids.slice(0, MAX_MENTIONS))
  })
  it('is safe to call repeatedly (the global regex keeps no state)', () => {
    const s = `x ${tok(OMAR)}`
    expect(mentionIds(s)).toEqual([OMAR])
    expect(mentionIds(s)).toEqual([OMAR])
  })
})

describe('deserialize / serialize', () => {
  const stored = `שלום ${tok(OMAR)}, תודה ל${tok(NOA)} ולכולם. ${tok(DANA)}`
  it('round-trips three mentions in Hebrew', () => {
    const { text, ranges } = deserialize(stored, handleOf)
    expect(text).toBe('שלום @omar, תודה ל@noa-levi ולכולם. @dana')
    expect(ranges.map((r) => r.userId)).toEqual([OMAR, NOA, DANA])
    for (const r of ranges) expect(text.slice(r.start, r.end)).toBe(`@${handles[r.userId]}`)
    expect(serialize(text, ranges)).toBe(stored)
  })
  it('renders an unknown id as plain "@unknown" with no range', () => {
    const { text, ranges } = deserialize(`hi ${tok(OMAR)} and ${tok(NOA)}`, (id) => (id === OMAR ? 'omar' : undefined))
    expect(text).toBe('hi @omar and @unknown')
    expect(ranges).toEqual([{ start: 3, end: 8, userId: OMAR }])
  })
  it('keeps a hand-typed <@bogus> as plain text', () => {
    const { text, ranges } = deserialize('look <@bogus> here', handleOf)
    expect(text).toBe('look <@bogus> here')
    expect(ranges).toEqual([])
    expect(serialize(text, [])).toBe('look <@bogus> here')
  })
  it('puts ranges in UTF-16 offsets, after astral characters', () => {
    const { text, ranges } = deserialize(`🚀 ${tok(OMAR)}`, handleOf)
    expect(ranges).toEqual([{ start: 3, end: 8, userId: OMAR }])
    expect(text.slice(3, 8)).toBe('@omar')
  })
  it('returns plain text unchanged', () => {
    expect(deserialize('', handleOf)).toEqual({ text: '', ranges: [] })
    expect(deserialize('just text', handleOf)).toEqual({ text: 'just text', ranges: [] })
  })
  it('serializes ranges in any order, skipping overlapping, empty, out-of-bounds and invalid-id ones', () => {
    const text = 'a @omar b @noa-levi c'
    const good: MentionRange[] = [
      { start: 10, end: 19, userId: NOA },
      { start: 2, end: 7, userId: OMAR },
    ]
    expect(serialize(text, good)).toBe(`a ${tok(OMAR)} b ${tok(NOA)} c`)
    const bad: MentionRange[] = [
      { start: 2, end: 7, userId: OMAR },
      { start: 5, end: 9, userId: NOA }, // overlaps the first
      { start: 8, end: 8, userId: NOA }, // empty
      { start: 18, end: 99, userId: NOA }, // out of bounds
      { start: -1, end: 2, userId: NOA },
      { start: 10, end: 19, userId: 'bogus' }, // not an id
    ]
    expect(serialize(text, bad)).toBe(`a ${tok(OMAR)} b @noa-levi c`)
  })
  it('does not change the ranges array it is given', () => {
    const ranges: MentionRange[] = [
      { start: 10, end: 19, userId: NOA },
      { start: 2, end: 7, userId: OMAR },
    ]
    const copy = structuredClone(ranges)
    serialize('a @omar b @noa-levi c', ranges)
    expect(ranges).toEqual(copy)
  })
})

describe('displayText / displayLength', () => {
  it('shows the current handle, so a changed handle follows the token', () => {
    const stored = `thanks ${tok(OMAR)}`
    expect(displayText(stored, handleOf)).toBe('thanks @omar')
    expect(displayText(stored, () => 'omar-new')).toBe('thanks @omar-new')
    expect(displayText(stored, () => undefined)).toBe('thanks @unknown')
  })
  it('measures the displayed text in characters, the way charCount does', () => {
    expect(displayLength(`${tok(OMAR)}`, handleOf)).toBe('@omar'.length)
    expect(displayLength(`🚀${tok(OMAR)}`, handleOf)).toBe(1 + '@omar'.length)
  })
  it('counts a 5,000-character caption with handles by the displayed @handle, not the 28-character token', () => {
    const limit = LIMITS.caption
    const filler = 'א'.repeat(limit - '@omar'.length - 1)
    const exactly = `${filler} ${tok(OMAR)}`
    expect(exactly.length).toBeGreaterThan(limit) // the stored form is longer than the limit...
    expect(displayLength(exactly, handleOf)).toBe(limit) // ...the displayed form fits it exactly
    expect(displayLength(`${exactly}ב`, handleOf)).toBe(limit + 1)
    // A longer handle later makes the same stored text too long.
    expect(displayLength(exactly, () => 'omar-the-long')).toBeGreaterThan(limit)
  })
})

describe('mentionTrigger', () => {
  it('opens at an @ after a space and returns the query', () => {
    expect(mentionTrigger('hi @om', 6)).toEqual({ start: 3, query: 'om' })
  })
  it('opens at the start of the text, with an empty query', () => {
    expect(mentionTrigger('@', 1)).toEqual({ start: 0, query: '' })
    expect(mentionTrigger('@om', 3)).toEqual({ start: 0, query: 'om' })
  })
  it('opens after punctuation and a line break', () => {
    expect(mentionTrigger('(@a', 3)).toEqual({ start: 1, query: 'a' })
    expect(mentionTrigger('hi,@a', 5)).toEqual({ start: 3, query: 'a' })
    expect(mentionTrigger('line\n@a', 7)).toEqual({ start: 5, query: 'a' })
  })
  it('does not open inside an email address or after a Hebrew word', () => {
    expect(mentionTrigger('name@ma', 7)).toBeNull()
    expect(mentionTrigger('שלום@x', 6)).toBeNull()
    expect(mentionTrigger('a1@x', 4)).toBeNull()
    expect(mentionTrigger('שָׁלוֹם@x', 9)).toBeNull()
    expect(mentionTrigger('é@x', 3)).toBeNull()
  })
  it('opens for a Hebrew query', () => {
    expect(mentionTrigger('היי @שלו', 8)).toEqual({ start: 4, query: 'שלו' })
  })
  it('works from the caret, not the end of the text', () => {
    expect(mentionTrigger('hi @om and more', 6)).toEqual({ start: 3, query: 'om' })
    expect(mentionTrigger('hi @om and more', 3)).toBeNull() // caret right before the @
    expect(mentionTrigger('hi @om and more', 4)).toEqual({ start: 3, query: '' })
  })
  it('closes once the query has a space or other punctuation', () => {
    expect(mentionTrigger('hi @om ', 7)).toBeNull()
    expect(mentionTrigger('hi @om x', 8)).toBeNull()
    expect(mentionTrigger('hi @om.', 7)).toBeNull()
    expect(mentionTrigger('hi @om\nx', 8)).toBeNull()
  })
  it('allows hyphen, underscore and digits in the query (handles)', () => {
    expect(mentionTrigger('@noa-levi_2', 11)).toEqual({ start: 0, query: 'noa-levi_2' })
  })
  it('uses the nearest @ before the caret', () => {
    expect(mentionTrigger('@a @b', 5)).toEqual({ start: 3, query: 'b' })
    expect(mentionTrigger('@@a', 3)).toEqual({ start: 1, query: 'a' })
  })
  it('is null with no @, and clamps a caret outside the text', () => {
    expect(mentionTrigger('', 0)).toBeNull()
    expect(mentionTrigger('hello', 5)).toBeNull()
    expect(mentionTrigger('hi @om', 99)).toEqual({ start: 3, query: 'om' })
    expect(mentionTrigger('hi @om', -3)).toBeNull()
  })
  it('opens after an emoji', () => {
    expect(mentionTrigger('🚀@a', 4)).toEqual({ start: 2, query: 'a' })
  })
})

describe('rebaseRanges', () => {
  const prev = 'hi @omar and @noa'
  const ranges: MentionRange[] = [
    { start: 3, end: 8, userId: OMAR },
    { start: 13, end: 17, userId: NOA },
  ]
  it('keeps ranges when the text is unchanged', () => {
    expect(rebaseRanges(prev, ranges, prev)).toEqual(ranges)
  })
  it('shifts a range when text changes before it, and keeps one before the change', () => {
    // Typing before @omar shifts both.
    expect(rebaseRanges(prev, ranges, 'oh hi @omar and @noa')).toEqual([
      { start: 6, end: 11, userId: OMAR },
      { start: 16, end: 20, userId: NOA },
    ])
    // Typing between the two shifts only the second.
    expect(rebaseRanges(prev, ranges, 'hi @omar and very @noa')).toEqual([
      { start: 3, end: 8, userId: OMAR },
      { start: 18, end: 22, userId: NOA },
    ])
    // Typing after both changes neither.
    expect(rebaseRanges(prev, ranges, `${prev} ok`)).toEqual(ranges)
    // Deleting before shifts left.
    expect(rebaseRanges(prev, ranges, 'i @omar and @noa')).toEqual([
      { start: 2, end: 7, userId: OMAR },
      { start: 12, end: 16, userId: NOA },
    ])
  })
  it('drops a mention when text is typed inside it', () => {
    const next = 'hi @omxar and @noa'
    expect(rebaseRanges(prev, ranges, next)).toEqual([{ start: 14, end: 18, userId: NOA }])
  })
  it('drops a mention when a character inside it is deleted or replaced', () => {
    expect(rebaseRanges(prev, ranges, 'hi @oar and @noa')).toEqual([{ start: 12, end: 16, userId: NOA }])
    expect(rebaseRanges(prev, ranges, 'hi @omer and @noa')).toEqual([{ start: 13, end: 17, userId: NOA }])
  })
  it('drops a mention when a selection that includes it is replaced', () => {
    expect(rebaseRanges(prev, ranges, 'hi X and @noa')).toEqual([{ start: 9, end: 13, userId: NOA }])
    expect(rebaseRanges(prev, ranges, 'gone')).toEqual([])
  })
  it('drops a mention when a letter is typed straight after it (it would become another handle)', () => {
    expect(rebaseRanges('@omar', [{ start: 0, end: 5, userId: OMAR }], '@omara')).toEqual([])
    expect(rebaseRanges('@omar', [{ start: 0, end: 5, userId: OMAR }], '@omarא')).toEqual([])
  })
  it('keeps a mention when a space or punctuation is typed after it', () => {
    const one: MentionRange[] = [{ start: 0, end: 5, userId: OMAR }]
    expect(rebaseRanges('@omar', one, '@omar ')).toEqual(one)
    expect(rebaseRanges('@omar', one, '@omar,')).toEqual(one)
  })
  it('shifts a mention when a space is typed straight before it, and drops it for a letter', () => {
    const one: MentionRange[] = [{ start: 0, end: 5, userId: OMAR }]
    expect(rebaseRanges('@omar', one, ' @omar')).toEqual([{ start: 1, end: 6, userId: OMAR }])
    expect(rebaseRanges('@omar', one, 'x@omar')).toEqual([])
  })
  it('keeps a mention when the text after it is deleted, and when the one before it is deleted', () => {
    const one: MentionRange[] = [{ start: 3, end: 8, userId: OMAR }]
    expect(rebaseRanges('hi @omar and', one, 'hi @omar')).toEqual(one)
    expect(rebaseRanges('hi @omar', one, '@omar')).toEqual([{ start: 0, end: 5, userId: OMAR }])
  })
  it('does not change the ranges array it is given', () => {
    const copy = structuredClone(ranges)
    rebaseRanges(prev, ranges, 'oh hi @omar and @noa')
    expect(ranges).toEqual(copy)
  })
  it('works for a Hebrew sentence and an emoji before the mention', () => {
    const p = 'שלום 🚀 @omar'
    const r: MentionRange[] = [{ start: 8, end: 13, userId: OMAR }]
    expect(p.slice(8, 13)).toBe('@omar')
    expect(rebaseRanges(p, r, 'שלום לכולם 🚀 @omar')).toEqual([{ start: 14, end: 19, userId: OMAR }])
  })
})

describe('diffMentions', () => {
  it('reports the ids added and removed by an edit', () => {
    const before = `a ${tok(OMAR)} b ${tok(NOA)}`
    const after = `a ${tok(NOA)} b ${tok(DANA)}`
    expect(diffMentions(before, after)).toEqual({ added: [DANA], removed: [OMAR] })
  })
  it('is empty when the same people stay mentioned, whatever the order or the count', () => {
    expect(diffMentions(`${tok(OMAR)} ${tok(NOA)}`, `${tok(NOA)} x ${tok(OMAR)} ${tok(OMAR)}`)).toEqual({ added: [], removed: [] })
  })
  it('lists each person once', () => {
    expect(diffMentions('', `${tok(OMAR)} ${tok(OMAR)} ${tok(NOA)}`)).toEqual({ added: [OMAR, NOA], removed: [] })
    expect(diffMentions(`${tok(OMAR)} ${tok(OMAR)}`, '')).toEqual({ added: [], removed: [OMAR] })
  })
  it('ignores tokens that are not tokens', () => {
    expect(diffMentions('<@bogus>', `<@bogus> ${tok(OMAR)}`)).toEqual({ added: [OMAR], removed: [] })
  })
})

describe('searchKey', () => {
  it('is the same with and without niqqud', () => {
    expect(searchKey('שָׁלוֹם')).toBe(searchKey('שלום'))
    expect(searchKey('שלום')).toBe('שלום')
  })
  it('folds case and Latin accents', () => {
    expect(searchKey('Omar')).toBe('omar')
    expect(searchKey('Zoë')).toBe('zoe')
    expect(searchKey('ÉLISE')).toBe('elise')
  })
  it('lets a prefix of the key find the key', () => {
    expect(searchKey('שלומי כהן').startsWith(searchKey('שָׁלוֹ'))).toBe(true)
  })
})

describe('rebaseRanges with the caret', () => {
  const omar: MentionRange[] = [{ start: 3, end: 8, userId: OMAR }]
  it('keeps and shifts a mention when an @ is typed right before it', () => {
    expect(rebaseRanges('hi @omar', omar, 'hi @@omar')).toEqual([]) // the guess without a caret is wrong...
    expect(rebaseRanges('hi @omar', omar, 'hi @@omar', 4)).toEqual([{ start: 4, end: 9, userId: OMAR }]) // ...the caret settles it
  })
  it('keeps and shifts a mention when a plain @ before it is deleted', () => {
    const two: MentionRange[] = [{ start: 4, end: 9, userId: OMAR }]
    expect(rebaseRanges('hi @@omar', two, 'hi @omar')).toEqual([])
    expect(rebaseRanges('hi @@omar', two, 'hi @omar', 3)).toEqual(omar)
  })
  it('still drops a mention that is edited inside, and gives the same result as without a caret elsewhere', () => {
    const prev = 'hi @omar and @noa'
    const both: MentionRange[] = [
      { start: 3, end: 8, userId: OMAR },
      { start: 13, end: 17, userId: NOA },
    ]
    expect(rebaseRanges(prev, both, 'hi @omxar and @noa', 7)).toEqual([{ start: 14, end: 18, userId: NOA }])
    expect(rebaseRanges(prev, both, 'oh hi @omar and @noa', 3)).toEqual(rebaseRanges(prev, both, 'oh hi @omar and @noa'))
    expect(rebaseRanges(prev, both, 'hi @omar and very @noa', 18)).toEqual(rebaseRanges(prev, both, 'hi @omar and very @noa'))
  })
  it('ignores a caret that is not a number, and a caret past the end', () => {
    expect(rebaseRanges('hi @omar', omar, 'hi @omar x', Number.NaN)).toEqual(omar)
    expect(rebaseRanges('hi @omar', omar, 'hi @omar x', 999)).toEqual(omar)
  })
  it('clamps the start of the edit at the start of the text', () => {
    expect(rebaseRanges('@omar', [{ start: 0, end: 5, userId: OMAR }], '@@omar', 0)).toEqual([{ start: 1, end: 6, userId: OMAR }])
  })
})

describe('rebaseRanges around surrogate pairs', () => {
  const GRIN = '\u{1F600}'
  const BEAM = '\u{1F601}'
  const BOLD_A = '\u{1D400}' // 𝐀, a letter outside the BMP
  it('drops a mention when a letter outside the BMP is typed right after it', () => {
    expect(rebaseRanges('@omar', [{ start: 0, end: 5, userId: OMAR }], `@omar${BOLD_A}`)).toEqual([])
  })
  it('keeps a mention when an emoji next to it is replaced by another emoji (they share a high half)', () => {
    const after: MentionRange[] = [{ start: 0, end: 5, userId: OMAR }]
    expect(rebaseRanges(`@omar${GRIN}`, after, `@omar${BEAM}`)).toEqual(after)
    const before: MentionRange[] = [{ start: 2, end: 7, userId: OMAR }]
    expect(rebaseRanges(`${GRIN}@omar`, before, `${BEAM}@omar`)).toEqual(before)
  })
  it('does not split a pair when the characters share only the low half', () => {
    // U+1F600 and U+1FA00 end with the same low surrogate. The edit is the whole emoji, a letter before @omar drops it.
    const r: MentionRange[] = [{ start: 2, end: 7, userId: OMAR }]
    expect(rebaseRanges(`${GRIN}@omar`, r, `\u{1D600}@omar`)).toEqual([]) // a letter now sits before the @
    expect(rebaseRanges(`${GRIN}@omar`, r, '\u{1FA00}@omar')).toEqual(r) // another emoji: the mention stays
  })
  it('drops a mention when a combining mark is typed right after it', () => {
    expect(rebaseRanges('@omar', [{ start: 0, end: 5, userId: OMAR }], '@omar\u0301')).toEqual([])
  })
})

describe('mentionTrigger after emoji and with ranges', () => {
  it('opens after an emoji that carries a variation selector', () => {
    expect(mentionTrigger('❤️@a', 4)).toEqual({ start: 2, query: 'a' })
    expect(mentionTrigger('hi ❤️@a', 7)).toEqual({ start: 5, query: 'a' })
  })
  it('stays closed after a letter or digit that carries combining marks', () => {
    expect(mentionTrigger('שָׁלוֹם@x', 9)).toBeNull()
    expect(mentionTrigger('é@x', 3)).toBeNull()
    expect(mentionTrigger('e\u0301@x', 4)).toBeNull() // e + combining acute
    expect(mentionTrigger('7\u20E3@x', 4)).toBeNull() // a digit with an enclosing keycap mark
  })
  it('opens after a mark with no base character', () => {
    expect(mentionTrigger('\u0301@x', 3)).toEqual({ start: 1, query: 'x' })
  })
  it('ignores an @ that starts an existing mention', () => {
    const ranges: MentionRange[] = [{ start: 3, end: 8, userId: OMAR }]
    expect(mentionTrigger('hi @omar', 8)).toEqual({ start: 3, query: 'omar' })
    expect(mentionTrigger('hi @omar', 8, ranges)).toBeNull()
    expect(mentionTrigger('hi @omar', 5, ranges)).toBeNull()
  })
  it('opens for a new @ next to an existing mention', () => {
    const ranges: MentionRange[] = [{ start: 0, end: 5, userId: OMAR }]
    expect(mentionTrigger('@omar @no', 9, ranges)).toEqual({ start: 6, query: 'no' })
  })
})

describe('serialize with hand-typed tokens', () => {
  it('turns a hand-typed <@REAL_ID> outside the ranges into a real token (the server checks the member)', () => {
    const text = `look ${tok(NOA)} and @omar`
    const at = text.lastIndexOf('@omar')
    expect(serialize(text, [{ start: at, end: at + 5, userId: OMAR }])).toBe(`look ${tok(NOA)} and ${tok(OMAR)}`)
    expect(mentionIds(serialize(`look ${tok(NOA)}`, []))).toEqual([NOA])
  })
})

describe('capMentions', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `01ARZ3NDEKTSV4RRFFQ69G5F${String(i).padStart(2, '0')}`)
  const all = (): boolean => true
  const named = (id: string): string | undefined => (ids.includes(id) ? `u${ids.indexOf(id)}` : handles[id])
  it('keeps the first 10 tokens of 11 and writes the 11th as plain @handle', () => {
    const stored = ids.slice(0, 11).map(tok).join(' ')
    const out = capMentions(stored, all, named)
    expect(mentionIds(out)).toEqual(ids.slice(0, 10))
    expect(out.endsWith(' @u10')).toBe(true)
    expect(out).not.toContain(tok(ids[10]))
  })
  it('leaves text with 10 or fewer valid tokens as it is', () => {
    const stored = `hi ${tok(OMAR)}, ${tok(NOA)} <@bogus> ${tok(OMAR)}`
    expect(capMentions(stored, all, named)).toBe(stored)
    expect(capMentions('plain', all, named)).toBe('plain')
  })
  it('rewrites a token of a non-member or an unknown id to plain text without using up the limit', () => {
    const stored = [tok(ids[0]), tok(ids[1]), ...ids.slice(2, 12).map(tok)].join(' ')
    const out = capMentions(stored, (id) => id !== ids[0], (id) => (id === ids[1] ? undefined : named(id)))
    // ids[0] is not a member: plain @u0, and it takes no slot. ids[1] to ids[10] keep their tokens. ids[11] is past the 10th.
    expect(out.startsWith('@u0 ')).toBe(true)
    expect(mentionIds(out)).toHaveLength(10)
    expect(mentionIds(out)).not.toContain(ids[0])
    expect(out).not.toContain(tok(ids[11]))
    expect(out.endsWith(' @u11')).toBe(true)
  })
  it('writes @unknown for a dropped id that has no handle', () => {
    expect(capMentions(`a ${tok(OMAR)} b`, () => false, () => undefined)).toBe('a @unknown b')
  })
  it('counts a repeated person as another mention', () => {
    const out = capMentions(Array.from({ length: 11 }, () => tok(OMAR)).join(''), all, handleOf)
    expect(mentionIds(out)).toHaveLength(MAX_MENTIONS)
    expect(out.endsWith('@omar')).toBe(true)
  })
  it('never leaves a dropped token behind, and a second pass changes nothing', () => {
    const stored = ids.map(tok).join(' ')
    const once = capMentions(stored, all, named)
    expect(mentionIds(once)).toHaveLength(MAX_MENTIONS)
    expect(capMentions(once, all, named)).toBe(once)
  })
})

describe('cutQuote', () => {
  const full = 'x'.repeat(190)
  it('leaves a quote shorter than the cut alone, even when it ends in `<`', () => {
    expect(cutQuote('a < b <', 200)).toBe('a < b <')
    expect(cutQuote(`hi ${tok(OMAR)}`, 200)).toBe(`hi ${tok(OMAR)}`)
  })
  it('strips half a token at the cut: `<`, `<@` and an id prefix, with or without the last character', () => {
    for (const tail of ['<', '<@', '<@01ARZ3', `<@${OMAR}`]) {
      const quote = full + tail
      expect(cutQuote(quote, 190)).toBe(full)
    }
  })
  it('keeps a whole token at the end and tokens inside', () => {
    const quote = 'x'.repeat(171) + tok(OMAR)
    expect(Array.from(quote)).toHaveLength(200)
    expect(cutQuote(quote, 200)).toBe(quote)
    const inner = `${tok(NOA)} ${'y'.repeat(170)}`
    expect(cutQuote(inner, 150)).toBe(inner)
  })
  it('counts code points, not UTF-16 units', () => {
    const quote = '😀'.repeat(199) + '<@'
    expect(cutQuote(quote, 200)).toBe('😀'.repeat(199))
  })
})

describe('floorLength', () => {
  it('counts a token as 4 characters, the shortest `@handle`, and plain text as it is', () => {
    expect(floorLength(`hi ${tok(OMAR)}!`)).toBe(3 + 4 + 1)
    expect(floorLength('😀😀')).toBe(2)
    expect(floorLength(`<@bogus> ${tok(OMAR)}${tok(NOA)}`)).toBe(8 + 1 + 8)
  })
})
