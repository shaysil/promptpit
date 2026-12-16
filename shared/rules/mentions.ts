// @mention rules (IM-spec §4), pure and shared by api/ and src/. A mention is stored as a `<@USER_ID>` token in the text
// and shown as `@handle` with the person's CURRENT handle, so a handle change never points a mention at the wrong person.
// The editor keeps a list of ranges (offsets into the displayed text) next to a native textarea; the helpers here keep
// that list in step with the text. Ranges are UTF-16 offsets, the same offsets a textarea's `selectionStart` uses.
import { charCount } from '../domain/limits.ts'

/** Mentions per text (a caption or a comment). Counted in tokens, so the same person twice is two mentions. */
export const MAX_MENTIONS = 10

/** A stored mention: `<@` + a 26-character ULID (Crockford base32) + `>`. Global: use `matchAll`/`replace`, never `.test`. */
export const MENTION_TOKEN_RE = /<@([0-9A-HJKMNP-TV-Z]{26})>/g

/** One mention in the displayed text: `text.slice(start, end)` is `@handle`. */
export interface MentionRange {
  start: number
  end: number
  userId: string
}

/** Resolves a user id to the current handle (no `@`), or `undefined` for a person who is not known. */
export type HandleOf = (userId: string) => string | undefined

const UNKNOWN_HANDLE = 'unknown'
const ID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/
// A character that makes an @ part of a word (an email address, `שלום@x`): letters, digits and combining marks (niqqud).
const WORD_END = /[\p{L}\p{N}\p{M}]$/u
const WORD_START = /^[\p{L}\p{N}\p{M}]/u
const MARK = /^\p{M}$/u
const BASE_WORD = /^[\p{L}\p{N}]$/u
const QUERY = /^[\p{L}\p{N}\p{M}_-]*$/u

/**
 * Every token in `stored`, in order, repeats included and uncapped. A caller that enforces MAX_MENTIONS compares
 * `.length` with it (a client refuses the 11th pick; the server keeps the first 10 tokens and turns the rest into plain
 * text). A hand-typed `<@bogus>` is not a token, so it never shows up here.
 */
export function mentionIds(stored: string): string[] {
  return Array.from(stored.matchAll(MENTION_TOKEN_RE), (m) => m[1])
}

/**
 * Stored form from displayed text and its ranges. Ranges may come in any order; one that is empty, out of bounds,
 * overlapping an earlier one or carrying something that is not an id is left as plain text. Text outside the ranges is
 * copied as it is: a hand-typed `<@REAL_ID>` (a valid ULID) becomes a real token. That is accepted; the server checks
 * every token against the members (and `capMentions` the limit), so it is only as powerful as the id is real.
 */
export function serialize(text: string, ranges: readonly MentionRange[]): string {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end)
  let out = ''
  let at = 0
  for (const r of sorted) {
    if (!(r.start >= at && r.end > r.start && r.end <= text.length && ID_RE.test(r.userId))) continue
    out += `${text.slice(at, r.start)}<@${r.userId}>`
    at = r.end
  }
  return out + text.slice(at)
}

/** Displayed text and ranges from the stored form. A token whose person is unknown becomes plain `@unknown`, with no range. */
export function deserialize(stored: string, handleOf: HandleOf): { text: string; ranges: MentionRange[] } {
  const ranges: MentionRange[] = []
  let text = ''
  let at = 0
  for (const m of stored.matchAll(MENTION_TOKEN_RE)) {
    text += stored.slice(at, m.index)
    at = m.index + m[0].length
    const handle = handleOf(m[1])
    if (handle === undefined) {
      text += `@${UNKNOWN_HANDLE}`
      continue
    }
    const start = text.length
    text += `@${handle}`
    ranges.push({ start, end: text.length, userId: m[1] })
  }
  return { text: text + stored.slice(at), ranges }
}

/** What a reader sees: the stored text with each token as `@handle`. */
export function displayText(stored: string, handleOf: HandleOf): string {
  return deserialize(stored, handleOf).text
}

/** Length for character limits and counters: the displayed text in characters (`charCount`), not the 28-character token. */
export function displayLength(stored: string, handleOf: HandleOf): number {
  return charCount(displayText(stored, handleOf))
}

/**
 * The mention being typed at `caret`: the nearest `@` before it, when it sits at the start of the text or after
 * whitespace, punctuation or an emoji (never after a letter or digit, so `name@mail.com` and `שלום@x` stay plain) and
 * only handle-like characters follow it. Combining marks after the character before the `@` are skipped: niqqud
 * belongs to its letter (still a word), a variation selector (U+FE0F) to its emoji (not a word). `start` is the offset
 * of the `@`, `query` the text after it up to the caret. With `ranges` (the editor's mentions), an `@` that starts
 * one of them is an existing mention, not a new trigger, so it returns `null`.
 */
export function mentionTrigger(
  text: string,
  caret: number,
  ranges: readonly MentionRange[] = [],
): { start: number; query: string } | null {
  const end = Math.min(caret, text.length)
  if (end <= 0) return null
  const start = text.lastIndexOf('@', end - 1)
  if (start === -1) return null
  const query = text.slice(start + 1, end)
  if (!QUERY.test(query)) return null
  if (ranges.some((r) => r.start === start)) return null
  const before = Array.from(text.slice(Math.max(0, start - 32), start))
  while (before.length > 0 && MARK.test(before[before.length - 1])) before.pop()
  if (before.length > 0 && BASE_WORD.test(before[before.length - 1])) return null
  return { start, query }
}

const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff

/**
 * Moves the ranges from `prevText` to `nextText` after one edit (found as the span between the common start and the
 * common end of the two texts). A range the edit touches inside is dropped, so a mention is never half a mention and
 * editing inside `@omar` turns it back into plain text. A range before the edit stays, one after it shifts. At the
 * edges: typing a space or punctuation next to a mention keeps it, typing a letter or digit glued to it drops it (it
 * would read as another handle). Returns new objects.
 *
 * The span is a guess when the same character repeats (typing `@` before an existing `@omar` looks like typing it after).
 * Pass `caret`, the caret offset in `nextText` after the edit (`selectionEnd` in the input handler): the edit cannot
 * start after `caret` minus the characters it added, which settles the guess. Without it the guess is unchanged.
 */
export function rebaseRanges(
  prevText: string,
  ranges: readonly MentionRange[],
  nextText: string,
  caret?: number,
): MentionRange[] {
  if (prevText === nextText) return ranges.map((r) => ({ ...r }))
  const shortest = Math.min(prevText.length, nextText.length)
  let from = 0
  while (from < shortest && prevText[from] === nextText[from]) from++
  const delta = nextText.length - prevText.length
  if (caret !== undefined && Number.isFinite(caret)) from = Math.min(from, Math.max(0, caret - Math.max(delta, 0)))
  // Never split a surrogate pair: back off to the start of a half-matched one.
  if (from > 0 && isHigh(prevText.charCodeAt(from - 1))) from--
  let tail = 0
  while (tail < shortest - from && prevText[prevText.length - 1 - tail] === nextText[nextText.length - 1 - tail]) tail++
  if (tail > 0 && isLow(prevText.charCodeAt(prevText.length - tail))) tail--
  const to = prevText.length - tail // the edit replaced prevText[from, to)
  const inserted = nextText.slice(from, nextText.length - tail)
  const out: MentionRange[] = []
  for (const r of ranges) {
    if (r.end <= from) {
      // Before the edit. Typing a word character right after it joins the two.
      if (r.end === from && WORD_START.test(inserted)) continue
      out.push({ ...r })
    } else if (r.start >= to) {
      // After the edit. Typing a word character right before it puts the @ after a letter.
      if (r.start === to && WORD_END.test(inserted)) continue
      out.push({ ...r, start: r.start + delta, end: r.end + delta })
    }
    // Otherwise the edit is inside the range (or replaces it): dropped.
  }
  return out
}

/** The people added and removed by an edit, each once, in order of first appearance (alerts go to `added`; unread ones of `removed` are deleted). */
export function diffMentions(before: string, after: string): { added: string[]; removed: string[] } {
  const was = new Set(mentionIds(before))
  const now = new Set(mentionIds(after))
  return { added: [...now].filter((id) => !was.has(id)), removed: [...was].filter((id) => !now.has(id)) }
}

/** Key for searching people by name or handle: no combining marks (niqqud, accents), lower case. Compare with `startsWith`/`includes`. */
export function searchKey(s: string): string {
  return s.normalize('NFD').replace(/\p{Mn}/gu, '').toLocaleLowerCase('en')
}

/**
 * Enforces MAX_MENTIONS on stored text (the server, before it saves): keeps the first 10 tokens whose person
 * `isMember` accepts, and rewrites every other token to plain `@handle` (or `@unknown` when `handleOf` does not know
 * the id), so a dropped token never reaches the stored text. A repeat of a person counts as another mention.
 */
export function capMentions(stored: string, isMember: (userId: string) => boolean, handleOf: HandleOf): string {
  let kept = 0
  return stored.replace(MENTION_TOKEN_RE, (token, id: string) => {
    if (kept < MAX_MENTIONS && isMember(id)) {
      kept++
      return token
    }
    return `@${handleOf(id) ?? UNKNOWN_HANDLE}`
  })
}

/**
 * The shortest length `stored` can have once its tokens are shown: a token is at least `@` plus a 3-character handle.
 * A text over a limit at this length is over it whoever is mentioned, so a schema can refuse it without a lookup; the
 * exact check is `displayLength` (the server, after it knows the handles).
 */
export function floorLength(stored: string): number {
  return charCount(stored.replace(MENTION_TOKEN_RE, '@xyz'))
}

// The end of a text cut inside a token: `<`, `<@`, or `<@` and part of an id (a whole token ends in `>`).
const PARTIAL_TOKEN = /<(?:@[0-9A-HJKMNP-TV-Z]{0,26})?$/

/**
 * An alert quote (the first `max` characters of a caption or comment): when the text was cut, drops half a token at the
 * end, so a quote never holds a broken token. A text shorter than `max` was not cut and stays as it is.
 */
export function cutQuote(quote: string, max: number): string {
  if (charCount(quote) < max) return quote
  return quote.replace(PARTIAL_TOKEN, '')
}
