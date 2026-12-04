// Architecture rules (CLAUDE.md, SPEC §8.3, §7.1): a failing rule lists every offending file.
import { describe, expect, it } from 'vitest'

// Every source file as text (Vite glob), keyed 'data/repos.ts' (relative to src/). Needs no Node types.
const raw = import.meta.glob<string>('/src/**/*.{ts,tsx,js,jsx,mjs,css}', {
  query: '?raw',
  import: 'default',
  eager: true,
})

interface Rule {
  name: string
  /** Applies to files for which this returns true. */
  applies: (file: string) => boolean
  pattern: RegExp
}

const THIS_FILE = 'architecture.test.ts'

const RULES: Rule[] = [
  {
    // §8.3: only src/data/ may import Dexie or touch IndexedDB. src/test/setup.ts is not exempt: it only
    // imports 'fake-indexeddb/auto', which contains neither `from 'dexie'` nor the identifier `indexedDB`.
    // This file is exempt because it spells the forbidden strings out.
    name: "only src/data/ may import 'dexie', 'dexie-react-hooks' or use indexedDB",
    applies: (file) => !file.startsWith('data/') && file !== THIS_FILE,
    pattern: /from\s+['"]dexie(?:-react-hooks)?['"]|import\(\s*['"]dexie(?:-react-hooks)?['"]\s*\)|\bindexedDB\b/,
  },
  {
    // §7.1: colors come from tokens.
    name: 'no hex color literals in .tsx outside src/design/ and src/app/dev/',
    applies: (file) => file.endsWith('.tsx') && !file.startsWith('design/') && !file.startsWith('app/dev/'),
    pattern: /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b/,
  },
  {
    // CLAUDE.md: React Router 8 is imported from 'react-router'; react-router-dom is never installed.
    name: "no file imports 'react-router-dom'",
    applies: (file) => file !== THIS_FILE,
    pattern: /['"]react-router-dom(?:\/[^'"]*)?['"]/,
  },
]

function findViolations(rule: Rule, files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([file, text]) => rule.applies(file) && rule.pattern.test(text))
    .map(([file]) => `src/${file}`)
    .sort()
}

const sources: Record<string, string> = Object.fromEntries(
  Object.entries(raw).map(([path, text]) => [path.replace(/^\/src\//, ''), text]),
)

describe('architecture', () => {
  it('scans the source tree', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    expect(sources).toHaveProperty(['data/repos.ts'])
  })

  for (const rule of RULES) {
    it(rule.name, () => {
      const violations = findViolations(rule, sources)
      expect(violations, `Rule broken: ${rule.name}\nOffending files:\n  ${violations.join('\n  ')}`).toEqual([])
    })
  }

  describe('the rules do catch violations', () => {
    const [dexie, hex, router] = RULES as [Rule, Rule, Rule]
    it.each([
      ['ui/A.tsx', `import Dexie from 'dexie'`],
      ['ui/B.ts', `import { useLiveQuery } from "dexie-react-hooks"`],
      ['ui/C.ts', `const open = window.indexedDB.open('x')`],
      ['ui/D.ts', `const d = await import('dexie')`],
    ])('dexie rule flags %s', (file, text) => {
      expect(findViolations(dexie, { [file]: text })).toEqual([`src/${file}`])
    })
    it('dexie rule allows src/data/ and unrelated text', () => {
      expect(findViolations(dexie, { 'data/dexie/db.ts': `import Dexie from 'dexie'`, 'ui/E.ts': `import 'fake-indexeddb/auto'` })).toEqual([])
    })
    it('hex rule flags #fff and #a1b2c3 in .tsx, not in design/, app/dev/ or .ts', () => {
      expect(
        findViolations(hex, {
          'features/A.tsx': `<div style={{ color: '#fff' }} />`,
          'features/B.tsx': `const c = "#A1B2C3"`,
          'design/C.tsx': `const c = '#fff'`,
          'app/dev/D.tsx': `const c = '#fff'`,
          'features/E.ts': `const c = '#fff'`,
          'features/F.tsx': `<a href="#main-content" />`,
        }),
      ).toEqual(['src/features/A.tsx', 'src/features/B.tsx'])
    })
    it('router rule flags react-router-dom, not react-router', () => {
      expect(
        findViolations(router, {
          'a.tsx': `import { Link } from 'react-router-dom'`,
          'b.tsx': `import { Link } from 'react-router'`,
          'c.tsx': `import { RouterProvider } from "react-router/dom"`,
        }),
      ).toEqual(['src/a.tsx'])
    })
  })
})
