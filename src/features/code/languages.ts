// The languages a Code post offers in its language field (MK-spec §1: a list in code plus free text), and which of them
// the highlighter can colour. `shiki` is a grammar of `features/github/highlight.ts`; a language without one is shown as
// plain text. Names are proper nouns, so they are not translated.
import type { CodeGrammar } from '@/features/github/highlight'

export interface CodeLanguage {
  id: string
  label: string
  shiki: CodeGrammar | null
  /** Other ways people write it: file extensions, short names. */
  aliases?: readonly string[]
}

export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  { id: 'typescript', label: 'TypeScript', shiki: 'ts', aliases: ['ts'] },
  { id: 'tsx', label: 'TSX', shiki: 'tsx' },
  { id: 'javascript', label: 'JavaScript', shiki: 'js', aliases: ['js', 'node', 'node.js'] },
  { id: 'jsx', label: 'JSX', shiki: 'jsx' },
  { id: 'python', label: 'Python', shiki: 'py', aliases: ['py'] },
  { id: 'bash', label: 'Bash', shiki: 'sh', aliases: ['sh', 'shell', 'zsh'] },
  { id: 'json', label: 'JSON', shiki: 'json' },
  { id: 'yaml', label: 'YAML', shiki: 'yaml', aliases: ['yml'] },
  { id: 'html', label: 'HTML', shiki: 'html' },
  { id: 'css', label: 'CSS', shiki: 'css' },
  { id: 'markdown', label: 'Markdown', shiki: 'md', aliases: ['md'] },
  { id: 'sql', label: 'SQL', shiki: 'sql' },
  { id: 'go', label: 'Go', shiki: 'go', aliases: ['golang'] },
  { id: 'rust', label: 'Rust', shiki: 'rust', aliases: ['rs'] },
  { id: 'java', label: 'Java', shiki: 'java' },
  { id: 'c', label: 'C', shiki: 'c' },
  { id: 'cpp', label: 'C++', shiki: 'cpp', aliases: ['cc', 'cxx'] },
  { id: 'csharp', label: 'C#', shiki: 'csharp', aliases: ['cs'] },
  { id: 'php', label: 'PHP', shiki: 'php' },
  { id: 'ruby', label: 'Ruby', shiki: 'ruby', aliases: ['rb'] },
]

const norm = (text: string) => text.trim().toLowerCase()

/** The listed language that a typed language names (its id, label or an alias, in any case), or `undefined`. */
export function codeLanguageOf(language?: string): CodeLanguage | undefined {
  const key = norm(language ?? '')
  if (!key) return undefined
  return CODE_LANGUAGES.find((l) => l.id === key || norm(l.label) === key || l.aliases?.includes(key))
}

/** The grammar that colours this language, or `null`: no language, free text we do not know, or a listed one with none. */
export function shikiLangFor(language?: string): CodeGrammar | null {
  return codeLanguageOf(language)?.shiki ?? null
}
