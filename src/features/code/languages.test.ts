import { describe, expect, it } from 'vitest'
import { CODE_LANGUAGES, codeLanguageOf, shikiLangFor } from './languages'

describe('shikiLangFor', () => {
  it.each([
    ['TypeScript', 'ts'],
    ['typescript', 'ts'],
    ['  TS ', 'ts'],
    ['Bash', 'sh'],
    ['shell', 'sh'],
    ['CSS', 'css'],
    ['C++', 'cpp'],
    ['C#', 'csharp'],
    ['yml', 'yaml'],
  ])('knows %s', (typed, grammar) => {
    expect(shikiLangFor(typed)).toBe(grammar)
  })

  it('has none for no language, blanks and free text it does not know', () => {
    expect(shikiLangFor()).toBeNull()
    expect(shikiLangFor('')).toBeNull()
    expect(shikiLangFor('   ')).toBeNull()
    expect(shikiLangFor('Brainfuck')).toBeNull()
    expect(shikiLangFor('עברית')).toBeNull()
  })
})

describe('CODE_LANGUAGES', () => {
  it('lists about twenty languages with unique ids and labels', () => {
    expect(CODE_LANGUAGES.length).toBeGreaterThanOrEqual(18)
    expect(new Set(CODE_LANGUAGES.map((l) => l.id)).size).toBe(CODE_LANGUAGES.length)
    expect(new Set(CODE_LANGUAGES.map((l) => l.label.toLowerCase())).size).toBe(CODE_LANGUAGES.length)
    for (const l of CODE_LANGUAGES) expect(l.label.length).toBeLessThanOrEqual(30)
  })

  it('finds the entry of a typed language', () => {
    expect(codeLanguageOf('golang')?.label).toBe('Go')
    expect(codeLanguageOf('nope')).toBeUndefined()
  })
})
