// Colours for a Code post, in one lazy chunk (imported with `import()` by the post card): the language lookup and the
// highlighter are loaded together, so neither is in the feed's entry bundle (SPEC §10.2).
import { shikiLangFor } from './languages'

/**
 * The code as Shiki HTML, or `null` when the language is missing or unknown (the card keeps its plain text, and the
 * highlighter is not even loaded). `firstLines` colours only that many lines: a clamped card shows no more.
 */
export async function highlightPostCode(
  code: string,
  language: string | undefined,
  theme: 'light' | 'dark',
  firstLines?: number,
): Promise<string | null> {
  const grammar = shikiLangFor(language)
  if (!grammar) return null
  const { highlightCode } = await import('@/features/github/highlight')
  const text = firstLines === undefined ? code : code.split(/\r?\n/, firstLines).join('\n')
  return highlightCode(text, grammar, theme)
}
