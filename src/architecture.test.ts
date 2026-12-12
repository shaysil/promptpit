// Architecture rules (CLAUDE.md, SPEC §8.3, §7.1): a failing rule lists every offending file.
import { describe, expect, it } from 'vitest'
import { REMOVED_COLOUR_TOKEN } from '@shared/design/removed-tokens.ts'

// Every source file as text (Vite glob), keyed by its path from the repo root: 'src/data/repos.ts',
// 'shared/rules/feed.ts'. Needs no Node types.
const raw = import.meta.glob<string>(['/src/**/*.{ts,tsx,js,jsx,mjs,css}', '/shared/**/*.{ts,tsx,js,jsx,mjs}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

interface Rule {
  name: string
  /** Applies to files (root-relative paths) for which this returns true. */
  applies: (file: string) => boolean
  pattern: RegExp
}

const THIS_FILE = 'src/architecture.test.ts'

const RULES: Rule[] = [
  {
    // §8.3: Dexie and IndexedDB are gone (M2.10), from src/data/ too. This file is exempt because it spells the
    // forbidden strings out. Any quoted specifier counts, bare or with a subpath such as 'dexie/addons'.
    name: "nothing imports 'dexie' or 'dexie-react-hooks', or uses indexedDB",
    applies: (file) => file !== THIS_FILE,
    pattern: /['"](?:fake-indexeddb|dexie(?:-react-hooks)?)(?:\/[^'"]*)?['"]|\bindexedDB\b/,
  },
  {
    // §7.1: colors come from tokens. 3, 4, 6 and 8 digit hex; an anchor `href="#add"` is not a color.
    name: 'no hex color literals in .tsx outside src/design/ and src/app/dev/',
    applies: (file) =>
      file.endsWith('.tsx') && !file.startsWith('src/design/') && !file.startsWith('src/app/dev/'),
    pattern: /(?<!href=["'])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/,
  },
  {
    // CLAUDE.md: React Router 8 is imported from 'react-router'; react-router-dom is never installed.
    name: "no file imports 'react-router-dom'",
    applies: (file) => file !== THIS_FILE,
    pattern: /['"]react-router-dom(?:\/[^'"]*)?['"]/,
  },
  {
    // §7.1: Show and Tell removed the Pit Board tokens --signal, --signal-foreground, --plate and --plate-foreground,
    // and with them the Tailwind colours (bg-signal, text-plate-foreground, --color-signal) and the Badge `signal`
    // variant. (`rounded-plate` is a radius alias, not a colour.)
    name: 'no Pit Board --signal / --plate tokens or their Tailwind colours',
    // The shared pattern's own file spells the names out in its comment.
    applies: (file) => file !== THIS_FILE && file !== 'shared/design/removed-tokens.ts',
    pattern: new RegExp(`${REMOVED_COLOUR_TOKEN.source}|variant="signal"`),
  },
  {
    // §7.3: MR.1 kept `rounded-control`, `rounded-card` and `rounded-plate` as stop-gap aliases; MR.2 migrated every use
    // to the §7.3 radii and deleted them. MC.1 (Community look) gave `rounded-card` its own meaning, the 16 px card
    // radius, so only the Pit Board names that stay gone are flagged.
    name: 'no Pit Board radius aliases (rounded-control, rounded-plate)',
    applies: (file) => file !== THIS_FILE,
    pattern: /\brounded-(?:[a-z]+-)?(?:control|plate)\b|--radius-(?:control|plate)\b/,
  },
  {
    // §7.2: the stock `cn` reads `text-meta` as a colour and drops one of `text-meta text-muted`. src/lib/utils.ts builds
    // the configured `cn` (it knows the type roles, radii and shadow); every other file imports it from '@/lib/utils'.
    name: "no file imports 'cn' except src/lib/utils.ts (use cn from '@/lib/utils')",
    applies: (file) => file !== THIS_FILE && file !== 'src/lib/utils.ts',
    pattern: /(?:\bfrom|\bimport|\brequire|\bmock|\bdoMock)\s*\(?\s*['"]cn(?:\/[^'"]*)?['"]/,
  },
  {
    // §8.3: app data goes through src/data/. `src/mocks/` is the
    // one other place that may name the routes or call fetch. `refetch(` is not a fetch call.
    name: 'outside src/data/, no /api/data or /api/auth path and no fetch( call',
    applies: (file) =>
      file.startsWith('src/') &&
      !file.startsWith('src/data/') &&
      !file.startsWith('src/mocks/') &&
      file !== THIS_FILE,
    pattern: /\/api\/(?:data|auth)\b|\bfetch\(/,
  },
  {
    // §8.3, §6.13: drafts are read and written through `data.drafts`, never by their storage key.
    name: 'the draft storage key pp.draft appears only under src/data/',
    applies: (file) => !file.startsWith('src/data/') && file !== THIS_FILE,
    pattern: /\bpp\.draft\b/,
  },
  {
    // §8.3: the UI reads app data through the hooks in src/data/hooks.ts, not the query cache.
    name: 'useQueryClient( appears only under src/data/',
    applies: (file) => !file.startsWith('src/data/') && file !== THIS_FILE,
    pattern: /\buseQueryClient\s*(?:<[^()]*>)?\(/,
  },
  {
    // §8.3: DataProvider is the one place that chooses the implementation.
    name: 'create*DataLayer( appears only under src/data/ and in tests',
    applies: (file) => !file.startsWith('src/data/') && !/\.test\.tsx?$/.test(file),
    pattern: /\bcreate\w*DataLayer\(/,
  },
]

function findViolations(rule: Rule, files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([file, text]) => rule.applies(file) && rule.pattern.test(text))
    .map(([file]) => file)
    .sort()
}

// shared/ is imported by the server (node) and the browser, so it may depend on neither's world: no src/,
// api/, vite/, react, react-dom, Node built-ins or `node:` modules. Relative imports must stay inside shared/.
const NODE_BUILTINS = new Set([
  'assert', 'buffer', 'child_process', 'cluster', 'crypto', 'dns', 'events', 'fs', 'http', 'http2', 'https', 'module',
  'net', 'os', 'path', 'perf_hooks', 'process', 'querystring', 'readline', 'stream', 'timers', 'tls', 'url', 'util',
  'v8', 'vm', 'worker_threads', 'zlib',
]) // prettier-ignore

// Every module specifier written as `from '…'`, `import '…'`, `import('…')`, `require('…')` or `….mock('…')`.
const SPECIFIER = /(?:\bfrom|\bimport|\brequire|\bmock|\bdoMock)\s*\(?\s*['"]([^'"\n]+)['"]/g

function forbiddenSpecifier(file: string, specifier: string): boolean {
  if (specifier.startsWith('.')) {
    // Resolve against the file's folder; leaving shared/ is forbidden.
    const parts = file.split('/').slice(0, -1)
    for (const part of specifier.split('/')) {
      if (part === '..') parts.pop()
      else if (part !== '.' && part !== '') parts.push(part)
    }
    return parts[0] !== 'shared'
  }
  if (specifier.startsWith('node:')) return true
  if (specifier.startsWith('@/') || specifier.startsWith('src/')) return true
  if (specifier.startsWith('api/') || specifier.startsWith('vite/') || specifier === 'vite') return true
  const pkg = specifier.split('/')[0] ?? ''
  return pkg === 'react' || pkg === 'react-dom' || NODE_BUILTINS.has(pkg)
}

/** `file: 'specifier'` for every forbidden import in the shared/ files of `files`. */
function findSharedViolations(files: Record<string, string>): string[] {
  const out: string[] = []
  for (const [file, text] of Object.entries(files)) {
    if (!file.startsWith('shared/')) continue
    for (const match of text.matchAll(SPECIFIER)) {
      const specifier = match[1] ?? ''
      if (forbiddenSpecifier(file, specifier)) out.push(`${file}: '${specifier}'`)
    }
  }
  return out.sort()
}

// src/ ships to the browser, so it must not reach the server's world: api/ (even by relative path), pg, drizzle-orm
// or a server-only secret. Specifiers are found with the same SPECIFIER pattern as above. This file is exempt: it
// spells the forbidden strings out.
const SERVER_ENV = /\bprocess\.env\b|\b(?:GITHUB_TOKEN|DATABASE_URL(?:_UNPOOLED)?|BETTER_AUTH_SECRET|DEV_AUTH_SECRET|INVITE_CODE|ADMIN_EMAILS|(?:GITHUB|GOOGLE)_CLIENT_(?:ID|SECRET)|AWS_SECRET_ACCESS_KEY|AWS_ACCESS_KEY_ID|S3_(?:TEST_)?BUCKET)\b/

function serverSpecifier(file: string, specifier: string): boolean {
  if (specifier.startsWith('.')) {
    const parts = file.split('/').slice(0, -1)
    for (const part of specifier.split('/')) {
      if (part === '..') parts.pop()
      else if (part !== '.' && part !== '') parts.push(part)
    }
    if (parts[0] === 'api') return true
  }
  if (specifier.startsWith('api/') || specifier.includes('/api/_')) return true
  const pkg = specifier.split('/')[0] ?? ''
  return pkg === 'pg' || pkg === 'drizzle-orm' || pkg === '@aws-sdk'
}

/** `file: 'specifier'` or `file: process.env.X` for every server-side reference in the src/ files of `files`. */
function findSrcServerViolations(files: Record<string, string>): string[] {
  const out: string[] = []
  for (const [file, text] of Object.entries(files)) {
    if (!file.startsWith('src/') || file === THIS_FILE) continue
    for (const match of text.matchAll(SPECIFIER)) {
      const specifier = match[1] ?? ''
      if (serverSpecifier(file, specifier)) out.push(`${file}: '${specifier}'`)
    }
    const env = SERVER_ENV.exec(text)
    if (env) out.push(`${file}: ${env[0]}`)
  }
  return out.sort()
}

const sources: Record<string, string> = Object.fromEntries(
  Object.entries(raw).map(([path, text]) => [path.replace(/^\//, ''), text]),
)

describe('architecture', () => {
  it('scans the source tree', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    for (const file of ['src/data/repos.ts', 'src/app/providers.tsx']) {
      expect(sources, file).toHaveProperty([file])
    }
  })

  it('reads stylesheets as text, not as the empty string vitest serves for a plain .css import', () => {
    // vitest.config.ts (web project) sets css.include for ?raw; without it every .css here is '' and the CSS rules go vacuous.
    expect(sources['src/design/tokens.css']).toContain('--bg:')
    expect(sources['src/design/fonts.css']).toContain('@font-face')
  })

  it('scans the shared tree', () => {
    const shared = Object.keys(sources).filter((f) => f.startsWith('shared/'))
    expect(shared.length).toBeGreaterThan(10)
    for (const file of ['shared/domain/schemas.ts', 'shared/domain/types.ts', 'shared/rules/feed.ts', 'shared/rules/permissions.ts']) {
      expect(sources, file).toHaveProperty([file])
    }
  })

  for (const rule of RULES) {
    it(rule.name, () => {
      const violations = findViolations(rule, sources)
      expect(violations, `Rule broken: ${rule.name}\nOffending files:\n  ${violations.join('\n  ')}`).toEqual([])
    })
  }

  it('shared/ imports nothing from src/, api/, react or node', () => {
    const violations = findSharedViolations(sources)
    expect(
      violations,
      `Rule broken: shared/ is environment-free (no src/, api/, vite/, react, node:)\nOffending imports:\n  ${violations.join('\n  ')}`,
    ).toEqual([])
  })

  it('src/ imports nothing from api/, pg, drizzle-orm or @aws-sdk and reads no server secret', () => {
    const violations = findSrcServerViolations(sources)
    expect(
      violations,
      `Rule broken: src/ is browser code (no api/, pg, drizzle-orm, @aws-sdk, server env variables)\nOffending references:\n  ${violations.join('\n  ')}`,
    ).toEqual([])
  })

  describe('the rules do catch violations', () => {
    const [dexie, hex, router, pitBoard] = RULES as [Rule, Rule, Rule, Rule]
    const stockCn = RULES.find((rule) => rule.name.startsWith("no file imports 'cn'"))!
    const radiusAlias = RULES.find((rule) => rule.name.startsWith('no Pit Board radius aliases'))!
    it.each([
      ['src/ui/A.tsx', `import Dexie from 'dexie'`],
      ['src/ui/B.ts', `import { useLiveQuery } from "dexie-react-hooks"`],
      ['src/ui/C.ts', `const open = window.indexedDB.open('x')`],
      ['src/ui/D.ts', `const d = await import('dexie')`],
      ['src/ui/E.ts', `import Dexie from 'dexie'\nimport 'dexie/dist/dexie.js'`],
      ['src/ui/F.ts', `import 'dexie/addons'`],
      ['src/ui/G.ts', `import { x } from "dexie-react-hooks/something"`],
      ['src/ui/H.test.ts', `vi.mock('dexie')`],
      ['src/ui/I.test.ts', `vi.mock("dexie-react-hooks", () => ({}))`],
      ['src/ui/J.ts', `const D = require('dexie')`],
      ['shared/K.ts', `import Dexie from 'dexie'`],
    ])('dexie rule flags %s', (file, text) => {
      expect(findViolations(dexie, { [file]: text })).toEqual([file])
    })
    it('dexie rule flags src/data/ and the test setup too, not unrelated text', () => {
      expect(findViolations(dexie, { 'src/data/db.ts': `import Dexie from 'dexie'` })).toHaveLength(1)
      expect(findViolations(dexie, { 'src/test/setup.ts': `import 'fake-indexeddb/auto'` })).toHaveLength(1)
      expect(
        findViolations(dexie, {
          'src/ui/F.ts': `import { x } from './dexie-like'; const dexieCount = 1`,
          'src/ui/G.ts': `import { y } from 'not-dexie'`,
        }),
      ).toEqual([])
    })
    it('data route rule flags paths and fetch calls outside src/data/, not refetch or the allowed files', () => {
      const rule = RULES.find((r) => r.name.startsWith('outside src/data/'))!
      expect(
        findViolations(rule, {
          'src/features/a.tsx': `fetch('/x')`,
          'src/features/b.tsx': `const u = '/api/data/feed'`,
          'src/features/c.tsx': `const u = '/api/auth/sign-in'`,
          'src/features/d.tsx': `state.refetch(); const u = '/api/health'`,
          'src/data/e.ts': `fetch('/api/data/me')`,
          'src/mocks/f.ts': `'/api/data/me'`,
        }),
      ).toEqual(['src/features/a.tsx', 'src/features/b.tsx', 'src/features/c.tsx'])
    })

    it('draft key rule flags pp.draft outside src/data/', () => {
      const rule = RULES.find((r) => r.name.includes('pp.draft'))!
      expect(
        findViolations(rule, {
          'src/features/a.tsx': `localStorage.getItem('pp.draft.me')`,
          'src/lib/b.ts': 'const key = `pp.draft.${id}`',
          'src/features/c.tsx': `const k = 'pp.ui'; const drafts = data.drafts`,
          'src/data/http/drafts.ts': 'const key = `pp.draft.${id}`',
        }),
      ).toEqual(['src/features/a.tsx', 'src/lib/b.ts'])
    })

    it('query client rule flags useQueryClient( outside src/data/', () => {
      const rule = RULES.find((r) => r.name.includes('useQueryClient('))!
      expect(
        findViolations(rule, {
          'src/features/a.tsx': `const queryClient = useQueryClient()`,
          'src/app/b.tsx': `useQueryClient().clear()`,
          'src/app/providers.tsx': `const [queryClient] = useState(() => new QueryClient())`,
          'src/data/hooks.ts': `const queryClient = useQueryClient()`,
        }),
      ).toEqual(['src/app/b.tsx', 'src/features/a.tsx'])
    })

    it('hex rule flags #fff, #FFFF, #a1b2c3 and #a1b2c3d4 in .tsx, not in design/, app/dev/ or .ts', () => {
      expect(
        findViolations(hex, {
          'src/features/A.tsx': `<div style={{ color: '#fff' }} />`,
          'src/features/B.tsx': `const c = "#A1B2C3"`,
          'src/features/B2.tsx': `const c = '#ffff'`,
          'src/features/B3.tsx': `const c = '#a1b2c3d4'`,
          'src/design/C.tsx': `const c = '#fff'`,
          'src/app/dev/D.tsx': `const c = '#fff'`,
          'src/features/E.ts': `const c = '#fff'`,
          'src/features/F.tsx': `<a href="#main-content" />`,
        }),
      ).toEqual(['src/features/A.tsx', 'src/features/B.tsx', 'src/features/B2.tsx', 'src/features/B3.tsx'])
    })
    it('hex rule does not flag anchor hrefs that look like hex (#add, #cafe) or longer ids', () => {
      expect(
        findViolations(hex, {
          'src/features/A.tsx': `<a href="#add">Add</a>`,
          'src/features/B.tsx': `<a href='#cafe'>Cafe</a>`,
          'src/features/C.tsx': `const id = '#a1b2c3d4e5'`,
        }),
      ).toEqual([])
    })
    it('router rule flags react-router-dom, not react-router', () => {
      expect(
        findViolations(router, {
          'src/a.tsx': `import { Link } from 'react-router-dom'`,
          'src/b.tsx': `import { Link } from 'react-router'`,
          'src/c.tsx': `import { RouterProvider } from "react-router/dom"`,
        }),
      ).toEqual(['src/a.tsx'])
    })

    it('radius alias rule flags the Pit Board radius classes and variables, not the §7.3 radii (the 16 px rounded-card included)', () => {
      expect(
        findViolations(radiusAlias, {
          'src/a.tsx': '<i className="rounded-control" />',
          'src/b.tsx': '<i className="rounded-t-plate" />',
          'src/c.css': '--radius-plate: 9999px;',
          'src/d.tsx': '<i className="rounded-pill rounded-panel rounded-card" />',
          'src/e.tsx': '<i className="rounded-md" />',
        }),
      ).toEqual(['src/a.tsx', 'src/b.tsx', 'src/c.css'])
    })

    it("cn rule flags every way to import the stock 'cn', not the configured one or lookalikes", () => {
      expect(
        findViolations(stockCn, {
          'src/a.tsx': `import { cn } from "cn"`,
          'src/b.tsx': `import { cn } from 'cn'`,
          'src/c.ts': `import { createCn } from 'cn/config'`,
          'src/d.ts': `const { cn } = await import('cn')`,
          'src/e.test.ts': `vi.mock("cn")`,
          'src/f.ts': `import {
  cn,
} from "cn"`,
          'src/lib/utils.ts': `import { createCn } from "cn/config"`,
          'src/g.tsx': `import { cn } from '@/lib/utils'`,
          'src/h.tsx': `import { cn } from './cn-helpers'
import x from 'cnn'`,
        }),
      ).toEqual(['src/a.tsx', 'src/b.tsx', 'src/c.ts', 'src/d.ts', 'src/e.test.ts', 'src/f.ts'])
    })

    it('Pit Board rule flags the removed tokens and utilities, not radius aliases or an AbortSignal', () => {
      expect(
        findViolations(pitBoard, {
          'src/a.css': '--signal: #ffd21f;',
          'src/b.css': '--plate-foreground: #fff;',
          'src/c.css': '--color-signal: var(--signal);',
          'src/d.tsx': '<b className="bg-signal text-signal-foreground" />',
          'src/e.tsx': '<i className="bg-plate" />',
          'src/f.tsx': '<Badge variant="signal" />',
          'src/g.tsx': '<i className="rounded-plate" />',
          'src/h.ts': 'fetch(url, { signal: controller.signal })',
          'src/i.ts': 'const aborted = new AbortSignal()',
        }),
      ).toEqual(['src/a.css', 'src/b.css', 'src/c.css', 'src/d.tsx', 'src/e.tsx', 'src/f.tsx'])
    })

    it('Pit Board rule flags --signal and @apply bg-signal planted in CSS and in a string, and the plate equivalents', () => {
      for (const text of [
        '--signal: #ffd21f;',
        '.x { @apply bg-signal; }',
        'const c = "@apply bg-signal"',
        '--color-plate-foreground: var(--plate-foreground);',
        '.x { @apply text-plate-foreground border-plate; }',
        'hover:bg-signal',
      ]) {
        expect(findViolations(pitBoard, { 'src/x.css': text }), text).toEqual(['src/x.css'])
        expect(REMOVED_COLOUR_TOKEN.test(text), text).toBe(true)
      }
      expect(REMOVED_COLOUR_TOKEN.test('--radius-plate: 9999px; .x { @apply rounded-plate; }')).toBe(false)
    })

    describe('src server rule', () => {
      it.each([
        ['src/data/a.ts', `import { x } from '../../api/_db/client.ts'`],
        ['src/a.ts', `import { x } from '../api/_lib/env.ts'`],
        ['src/features/x/a.tsx', `import { x } from "../../../api/health"`],
        ['src/a.ts', `import { x } from './../api/x.ts'`],
        ['src/a.ts', `import { x } from 'api/_db/schema'`],
        ['src/a.ts', `import { x } from '@/../api/_db/schema'`],
        ['src/a.ts', `import { x } from '/api/_db/schema.ts'`],
        ['src/a.ts', `const m = await import('../api/_db/client.ts')`],
        ['src/a.test.ts', `vi.mock('../../api/_db/client.ts')`],
        ['src/a.ts', `import { Pool } from 'pg'`],
        ['src/a.ts', `import pg from "pg/lib/index.js"`],
        ['src/a.ts', `import { sql } from 'drizzle-orm'`],
        ['src/a.ts', `import { pgTable } from 'drizzle-orm/pg-core'`],
        ['src/a.ts', `import { drizzle } from "drizzle-orm/node-postgres"`],
        ['src/a.ts', `const t = process.env.GITHUB_TOKEN`],
        ['src/a.ts', `const u = process.env.DATABASE_URL`],
        ['src/a.ts', `const u = process.env.DATABASE_URL_UNPOOLED`],
        ['src/a.ts', `const s = process.env.BETTER_AUTH_SECRET`],
        ['src/a.ts', `const s = process.env.DEV_AUTH_SECRET`],
        ['src/a.ts', `const s = process.env['GITHUB_TOKEN']`],
        ['src/a.ts', `const n = process.env.NODE_ENV`],
        ['src/a.ts', `const c = import.meta.env.INVITE_CODE`],
        ['src/a.ts', `const a = 'ADMIN_EMAILS'`],
        ['src/a.ts', `const id = import.meta.env.GITHUB_CLIENT_ID`],
        ['src/a.ts', `const s = 'GITHUB_CLIENT_SECRET'`],
        ['src/a.ts', `const id = 'GOOGLE_CLIENT_ID'`],
        ['src/a.ts', `const s = import.meta.env.GOOGLE_CLIENT_SECRET`],
        ['src/a.ts', `import {\n  x,\n} from '../api/_lib/env.ts'`],
        ['src/a.ts', `import { S3Client } from '@aws-sdk/client-s3'`],
        ['src/a.ts', `import { createPresignedPost } from "@aws-sdk/s3-presigned-post"`],
        ['src/a.ts', `const p = await import('@aws-sdk/s3-request-presigner')`],
        ['src/a.test.ts', `vi.mock('@aws-sdk/client-s3')`],
        ['src/a.ts', `const k = process.env.AWS_SECRET_ACCESS_KEY`],
        ['src/a.ts', `const k = import.meta.env.AWS_ACCESS_KEY_ID`],
        ['src/a.ts', `const b = process.env.S3_BUCKET`],
        ['src/a.ts', `const b = 'S3_TEST_BUCKET'`],
      ])('flags %s: %s', (file, text) => {
        expect(findSrcServerViolations({ [file]: text })).toHaveLength(1)
      })
      it('allows API URLs, similar package names, other env variables and the same text outside src/', () => {
        expect(
          findSrcServerViolations({
            'src/lib/api.ts': `const r = await fetch('/api/health')\nconst s = 'api/feed'`,
            'src/a.ts': `import { x } from './api.ts'
import { y } from '../lib/api-client.ts'
import { z } from '@/lib/api'`,
            'src/b.ts': `import { a } from 'pgn-parser'
import { b } from 'drizzle-orm-lookalike'
import { c } from 'pg-promise'
import { d } from 'aws-sdk-lookalike'
import { e } from '@aws/other'
const f = 'S3_BUCKET_URL_PREFIX'`,
            'src/c.ts': `const m = import.meta.env.MODE
const body = { inviteCode: 'x', databaseUrl: 'y' }`,
            'src/architecture.test.ts': `import { Pool } from 'pg'`,
            'shared/a.ts': `import { Pool } from 'pg'
const t = process.env.GITHUB_TOKEN`,
            'api/a.ts': `import { Pool } from 'pg'
import { S3Client } from '@aws-sdk/client-s3'
const t = process.env.GITHUB_TOKEN + process.env.S3_BUCKET`,
          }),
        ).toEqual([])
      })
    })

    describe('shared rule', () => {
      it.each([
        ['shared/a.ts', `import { x } from '@/data'`],
        ['shared/a.ts', `import { x } from 'src/data/types'`],
        ['shared/a.ts', `import { x } from '../../api/_lib/env.ts'`],
        ['shared/domain/a.ts', `import { x } from '../../src/data/types.ts'`],
        ['shared/domain/a.ts', `import { x } from 'api/_db/schema'`],
        ['shared/a.ts', `import { useState } from 'react'`],
        ['shared/a.ts', `import { createRoot } from "react-dom/client"`],
        ['shared/a.ts', `import { jsx } from 'react/jsx-runtime'`],
        ['shared/a.ts', `import { readFileSync } from 'node:fs'`],
        ['shared/a.ts', `import { join } from 'path'`],
        ['shared/a.ts', `import { createHash } from 'crypto'`],
        ['shared/a.ts', `const x = await import('node:crypto')`],
        ['shared/a.ts', `const x = require('fs')`],
        ['shared/a.test.ts', `vi.mock('react')`],
        ['shared/a.ts', `export * from '../src/x.ts'`],
        ['shared/a.ts', `import {\n  a,\n  b,\n} from '@/x'`],
      ])('flags %s: %s', (file, text) => {
        expect(findSharedViolations({ [file]: text })).toHaveLength(1)
      })
      it('allows relative imports inside shared/, packages, and the same text outside shared/', () => {
        expect(
          findSharedViolations({
            'shared/domain/a.ts': `import { z } from 'zod'\nimport { b } from './b.ts'\nimport { c } from '../rules/c.ts'\nimport { monotonicFactory } from 'ulidx'`,
            'shared/rules/b.ts': `import type { T } from '../domain/types.ts'`,
            'shared/x.ts': `import { y } from './domain/y.ts'\nimport { reactive } from 'reactive-lib'\nimport { p } from 'pathe'`,
            'src/ui/A.tsx': `import { useState } from 'react'`,
            'api/a.ts': `import { readFileSync } from 'node:fs'`,
          }),
        ).toEqual([])
      })
    })
  })
})
