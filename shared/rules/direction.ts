// Direction of rendered user text (SPEC §9): by the majority script, not by the first letter as `dir="auto"` does, so a
// Hebrew sentence that opens with an English term is still laid out right-to-left. Inputs keep `dir="auto"` while typing.
import { MENTION_TOKEN_RE } from './mentions.ts'

export type TextDirection = 'ltr' | 'rtl'

const SAMPLE_LENGTH = 200
const LETTER = /\p{L}/u
const HEBREW = /\p{Script=Hebrew}/u
const LATIN = /\p{Script=Latin}/u
// Web addresses are Latin whatever the sentence around them says, so they don't vote. Neither do mention tokens
// (<@ULID>, IM-spec §4): pass the stored text, not the displayed @handle, which is Latin too.
const LINK = /(?:https?:\/\/|www\.)\S+/gi

/** Links and mention tokens aside: more Hebrew letters in the first 200 characters: `rtl`. More Latin: `ltr`. A tie or neither: `uiDir`. */
export function textDirection(text: string, uiDir: TextDirection): TextDirection {
  let balance = 0
  let seen = 0
  for (const char of text.replace(LINK, '').replace(MENTION_TOKEN_RE, '')) {
    if (seen++ === SAMPLE_LENGTH) break
    if (!LETTER.test(char)) continue
    if (HEBREW.test(char)) balance++
    else if (LATIN.test(char)) balance--
  }
  return balance > 0 ? 'rtl' : balance < 0 ? 'ltr' : uiDir
}
