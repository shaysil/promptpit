import { describe, expect, it } from 'vitest'
import { languageColor } from './languageColors'

describe('languageColor', () => {
  it("knows GitHub's colours for common languages", () => {
    expect(languageColor('TypeScript')).toBe('#3178c6')
    expect(languageColor('Python')).toBe('#3572A5')
  })

  it('has none for an unknown language or an Object.prototype name', () => {
    expect(languageColor('Brainfuck')).toBeUndefined()
    expect(languageColor('constructor')).toBeUndefined()
  })
})
