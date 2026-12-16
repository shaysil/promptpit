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

// The server-side trees, read the same way, for the `ws` rules only (RC.1). Kept apart from `raw` so the browser rules above
// do not start scanning api/. Plus the manifests the dependency assertions read.
const rawServer = import.meta.glob<string>(
  [
    '/api/**/*.{ts,mts,cts,js,mjs,cjs}',
    '/server/**/*.{ts,mts,cts,js,mjs,cjs}',
    '/vite/**/*.{ts,mts,cts,js,mjs,cjs}',
    '/scripts/**/*.{ts,mts,cts,js,mjs,cjs}',
    '/lambda/**/*.{ts,mts,cts,js,mjs,cjs}',
    '/*.{ts,mts,cts,js,mjs,cjs}',
    '!/lambda/**/node_modules/**',
    '!/lambda/**/dist/**',
  ],
  { query: '?raw', import: 'default', eager: true },
)
// Scripts the browser loads as they are (public/ is copied to dist/ unbundled), so they are browser code too.
const rawPublic = import.meta.glob<string>('/public/**/*.{js,mjs,cjs}', { query: '?raw', import: 'default', eager: true })
const manifests = import.meta.glob<string>(['/package.json', '/package-lock.json', '/scripts/deps-policy.json'], {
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

// The i18n files, read only by the emoji rule (UX-spec D10): a glyph in a string is the likeliest place for one to slip in.
const rawJson = import.meta.glob<string>('/src/**/*.json', { query: '?raw', import: 'default', eager: true })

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
    // src/lib/cn-tables.ts is generated (npm run cn:build); only its header comment shows how to import 'cn/engine'.
    applies: (file) => file !== THIS_FILE && file !== 'src/lib/utils.ts' && file !== 'src/lib/cn-tables.ts',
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
    // IM.14: the browser's POST to the presigned bucket URL is a storage request, so it stays in src/data/ with the rest of the
    // data layer's network calls (`src/data/http/media.ts`).
    name: 'XMLHttpRequest appears only under src/data/',
    applies: (file) => file.startsWith('src/') && !file.startsWith('src/data/') && file !== THIS_FILE,
    pattern: /\bXMLHttpRequest\b/,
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
  {
    // §10.2: the browser build strips zod's JSON Schema generation (vite/zod-slim.ts, about 4 KB gzip). Using it in src/ or
    // shared/ would find it missing at run time.
    name: 'no toJSONSchema or Standard Schema jsonSchema in src/ or shared/ (the build strips them from zod)',
    applies: (file) => file !== THIS_FILE,
    pattern: /\b(?:toJSONSchema|jsonSchema)\b/,
  },
  {
    // §10.2: the browser build also strips zod's read-only introspection getters (vite/zod-slim.ts). Only files that use zod are
    // checked, so a DOM `input.minLength` elsewhere is fine; a method call such as `.minLength(` is not a getter read.
    name: 'no zod introspection getter (minLength, maxLength, minValue, maxValue, isInt, minDate, maxDate) in src/ or shared/ zod code',
    applies: (file) => file !== THIS_FILE && !/\.test\.tsx?$/.test(file),
    pattern: /^(?=[\s\S]*\bfrom\s+['"]zod['"])[\s\S]*\.(?:minLength|maxLength|minValue|maxValue|isInt|minDate|maxDate)\b(?!\s*\()/,
  },
  {
    // §10.2: the hooks of the lazy screens sit in files that only lazy chunks import, directly. The shell, the feed and the
    // post card are in the first-paint chunk (the home side column is its own lazy chunk), so importing one of these files
    // there would pull the hooks back into the entry. Tests are not part of the bundle.
    name: 'the shell, the feed and the post card do not import the lazy-only hook files (chat-, screen-, github-, market-hooks)',
    applies: (file) =>
      !/\.test\.tsx?$/.test(file) &&
      (file.startsWith('src/app/layouts/') ||
        file.startsWith('src/features/post-card/') ||
        (file.startsWith('src/features/feed/') && file !== 'src/features/feed/SideColumn.tsx')),
    pattern: /['"]@\/data\/(?:chat|screen|github|market)-hooks['"]/,
  },
  {
    // UX-spec D10, D20: the five reaction glyphs are the only emoji of the UI and they are \u{...} escapes in
    // shared/rules/reactions.ts, so no source file of src/ or shared/ (that one included) holds an emoji character.
    // Tests may use emoji as data (code-point counting, mentions); src/lib/cn-tables.ts is generated binary-like text.
    // The pattern also flags regional indicators (flags) and the keycap mark, and, on purpose, the old symbols that
    // Unicode lists as pictographic: the copyright, registered and trademark signs, the left-right arrow, the play
    // triangle and the black star. Write one of them as an escape, or use a lucide icon.
    name: 'no emoji literal in src/ or shared/ source (the reaction glyphs are escapes in shared/rules/reactions.ts)',
    applies: (file) => !/\.test\.tsx?$/.test(file) && file !== 'src/lib/cn-tables.ts',
    pattern: /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u{20E3}/u,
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

// RC.1 (RC-spec Constraints): `ws` is the one server-side WebSocket library. Only server/realtime.ts and server-side tests
// import it; browser code never does. The browser WebSocket is named in exactly one place, src/data/realtime.ts (and the
// tests next to it in src/data/).
const WS_SERVER_FILE = 'server/realtime.ts'
const WS_CLIENT_FILE = 'src/data/realtime.ts'
const isBrowserFile = (file: string) => file.startsWith('src/') || file.startsWith('shared/') || file.startsWith('public/')
const isTestFile = (file: string) => /\.test\.[cm]?[jt]sx?$/.test(file) || file.startsWith('tests/')
/** Test code that may import `ws`: server-side only. api/_test/ holds test helpers (a ws client) without a .test name. */
const isServerTestCode = (file: string) => !isBrowserFile(file) && (isTestFile(file) || file.startsWith('api/_test/'))
// Any mention: `new WebSocket(`, an alias (`const WS = globalThis.WebSocket`), a cast, `window['WebSocket']`.
// FakeWebSocket, WebSocketLike and the like are other identifiers and do not match.
const WS_NAME = /\bWebSocket\b/

// The shared SPECIFIER pattern does not read backtick strings; for `ws` they count too.
const WS_SPECIFIER = /(?:\bfrom|\bimport|\brequire|\bmock|\bdoMock)\s*\(?\s*['"`]([^'"`\n]+)['"`]/g
// createRequire(import.meta.url)('ws'): the call is not spelled `require(`.
const WS_CREATE_REQUIRE = /\bcreateRequire\s*\([^)]*\)\s*\(\s*['"`]([^'"`\n]+)['"`]\s*\)/g

function isWsSpecifier(specifier: string): boolean {
  return (
    specifier === 'ws' ||
    specifier.startsWith('ws/') ||
    specifier === '@types/ws' ||
    specifier.startsWith('@types/ws/') ||
    /(?:^|\/)node_modules\/ws(?:\/|$)/.test(specifier)
  )
}

/** `file: 'specifier'` for every `ws` import that is not allowed where it stands. */
function findWsImportViolations(files: Record<string, string>): string[] {
  const out = new Set<string>()
  for (const [file, text] of Object.entries(files)) {
    if (file === THIS_FILE || file === WS_SERVER_FILE || isServerTestCode(file)) continue
    for (const match of [...text.matchAll(WS_SPECIFIER), ...text.matchAll(WS_CREATE_REQUIRE)]) {
      const specifier = match[1] ?? ''
      if (isWsSpecifier(specifier)) out.add(`${file}: '${specifier}'`)
    }
  }
  return [...out].sort()
}

/** Browser files (src/, shared/, public/) that name WebSocket anywhere but src/data/realtime.ts; tests only inside src/data/. */
function findBrowserSocketViolations(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([file, text]) => {
      if (!isBrowserFile(file) || file === THIS_FILE || file === WS_CLIENT_FILE) return false
      if (isTestFile(file) && file.startsWith('src/data/')) return false
      return WS_NAME.test(text)
    })
    .map(([file]) => file)
    .sort()
}

/** Every key of the lockfile's `packages` map that installs one of the two optional native add-ons of `ws`. */
function findNativeAddons(lockText: string): string[] {
  const lock = JSON.parse(lockText) as { packages?: Record<string, unknown> }
  return Object.keys(lock.packages ?? {}).filter((key) => /(?:^|\/)(?:bufferutil|utf-8-validate)$/.test(key))
}

const EXACT_VERSION = /^\d+\.\d+\.\d+$/

const sources: Record<string, string> = Object.fromEntries(
  Object.entries(raw).map(([path, text]) => [path.replace(/^\//, ''), text]),
)

const jsonSources: Record<string, string> = Object.fromEntries(
  Object.entries(rawJson).map(([path, text]) => [path.replace(/^\//, ''), text]),
)

const serverSources: Record<string, string> = Object.fromEntries(
  Object.entries({ ...rawServer, ...rawPublic }).map(([path, text]) => [path.replace(/^\//, ''), text]),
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
      const violations = findViolations(rule, rule.name.startsWith('no emoji literal') ? { ...sources, ...jsonSources } : sources)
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

    it('zod getter rule flags a getter read in a file that uses zod, not a DOM read or a method call', () => {
      const rule = RULES.find((r) => r.name.startsWith('no zod introspection getter'))!
      const zod = `import { z } from 'zod'\n`
      expect(
        findViolations(rule, {
          'shared/a.ts': `${zod}const n = schema.minLength`,
          'src/b.ts': `${zod}const m = z.number().maxValue ?? 0`,
          'src/c.ts': `${zod}if (s.isInt) {}`,
          'src/d.tsx': `const n = input.minLength`,
          'src/e.ts': `${zod}const ok = z.string().min(1); const f = x.minLength(2)`,
          'src/f.test.ts': `${zod}schema.minLength`,
        }),
      ).toEqual(['shared/a.ts', 'src/b.ts', 'src/c.ts'])
    })

    it('lazy hooks rule flags the shell, the feed and the post card, not the lazy screens, SideColumn or tests', () => {
      const rule = RULES.find((r) => r.name.startsWith('the shell, the feed and the post card'))!
      const text = `import { useMessages } from '@/data/chat-hooks'`
      expect(
        findViolations(rule, {
          'src/app/layouts/A.tsx': text,
          'src/features/feed/B.tsx': `import { useLikers } from "@/data/screen-hooks"`,
          'src/features/post-card/C.tsx': `import { useReadme } from '@/data/github-hooks'`,
          'src/features/feed/D.tsx': `import { useMarket } from '@/data/market-hooks'`,
          'src/features/feed/SideColumn.tsx': `import { useSuggestions } from '@/data/screen-hooks'`,
          'src/features/feed/E.test.tsx': text,
          'src/features/messages/F.tsx': text,
          'src/features/feed/G.tsx': `import { useFeed } from '@/data'`,
        }),
      ).toEqual(['src/app/layouts/A.tsx', 'src/features/feed/B.tsx', 'src/features/feed/D.tsx', 'src/features/post-card/C.tsx'])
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

    it('XMLHttpRequest rule flags it outside src/data/ (IM.14), in tests too', () => {
      const rule = RULES.find((r) => r.name.startsWith('XMLHttpRequest'))!
      expect(
        findViolations(rule, {
          'src/features/a.tsx': `const xhr = new XMLHttpRequest()`,
          'src/lib/b.ts': `vi.stubGlobal('XMLHttpRequest', Fake)`,
          'src/data/http/media.ts': `const xhr = new XMLHttpRequest()`,
          'src/features/c.tsx': `const ok = 'XMLHttpRequestLike'`,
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
    it('zod JSON Schema rule flags toJSONSchema and jsonSchema, not the words in prose', () => {
      const rule = RULES.find((r) => r.name.startsWith('no toJSONSchema'))!
      expect(
        findViolations(rule, {
          'src/a.ts': `const json = schema.toJSONSchema()`,
          'shared/b.ts': `const j = schema['~standard'].jsonSchema.input()`,
          'src/c.ts': `// a JSON Schema document`,
        }),
      ).toEqual(['shared/b.ts', 'src/a.ts'])
    })
    it('emoji rule flags an emoji character in src/ and shared/, not an escape or plain symbols', () => {
      const rule = RULES.find((r) => r.name.startsWith('no emoji literal'))!
      const fire = String.fromCodePoint(0x1f525)
      const heart = String.fromCodePoint(0x2764, 0xfe0f)
      expect(
        findViolations(rule, {
          'src/a.tsx': `<span>${fire}</span>`,
          'shared/b.ts': `const x = '${heart}'`,
          'shared/rules/reactions.ts': `laugh: '${String.fromCodePoint(0x1f602)}'`,
          'src/a.test.ts': `const x = '${fire}'`,
          'src/i18n/en.json': `{ "like": "${fire}" }`,
          'src/e.ts': `const c = '${String.fromCodePoint(0xa9)}'`,
          'src/f.ts': `const a = '${String.fromCodePoint(0x2194)}'`,
          'src/g.tsx': `<b>${String.fromCodePoint(0x1f1ee, 0x1f1f1)}</b>`,
          'src/h.ts': `const k = '1${String.fromCodePoint(0x20e3)}'`,
          'src/c.ts': "const g = '\\u{1F525}'",
          'src/d.ts': "// a heart, an arrow \u2192 and a check \u2713 are not emoji",
        }),
      ).toEqual([
        'shared/b.ts',
        'shared/rules/reactions.ts',
        'src/a.tsx',
        'src/e.ts',
        'src/f.ts',
        'src/g.tsx',
        'src/h.ts',
        'src/i18n/en.json',
      ])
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

  describe('ws (RC.1)', () => {
    const all = { ...sources, ...serverSources }
    const manifest = (name: string) => manifests[`/${name}`] ?? ''

    it('scans the server tree', () => {
      expect(Object.keys(serverSources).length).toBeGreaterThan(20)
      for (const file of ['server/index.ts', 'api/_lib/http.ts', 'vite.config.ts', 'lambda/thumbnails/index.mjs', 'public/theme-boot.js']) {
        expect(all, file).toHaveProperty([file])
      }
      // Dependencies of the lambda are not our code.
      expect(Object.keys(all).filter((file) => file.includes('node_modules/') || file.startsWith('lambda/thumbnails/dist/'))).toEqual([])
    })

    it("only server/realtime.ts and server-side tests import 'ws' (never src/, shared/, public/ or their tests)", () => {
      const violations = findWsImportViolations(all)
      expect(
        violations,
        `Rule broken: 'ws' is imported only by server/realtime.ts and tests\nOffending imports:\n  ${violations.join('\n  ')}`,
      ).toEqual([])
    })

    it('only src/data/realtime.ts (and tests in src/data/) name the browser WebSocket', () => {
      const violations = findBrowserSocketViolations(all)
      expect(
        violations,
        `Rule broken: WebSocket is named only in src/data/realtime.ts and tests in src/data/\nOffending files:\n  ${violations.join('\n  ')}`,
      ).toEqual([])
    })

    it('the lockfile installs neither bufferutil nor utf-8-validate', () => {
      expect(manifest('package-lock.json')).toContain('"node_modules/ws"')
      expect(findNativeAddons(manifest('package-lock.json'))).toEqual([])
    })

    it('ws is a direct dependency and @types/ws a dev dependency, both pinned exactly', () => {
      const pkg = JSON.parse(manifest('package.json')) as {
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
      }
      expect(pkg.dependencies?.ws).toMatch(EXACT_VERSION)
      expect(pkg.devDependencies?.['@types/ws']).toMatch(EXACT_VERSION)
      expect(pkg.dependencies).not.toHaveProperty('@types/ws')
      expect(pkg.devDependencies).not.toHaveProperty('ws')
      for (const addon of ['bufferutil', 'utf-8-validate']) {
        expect(pkg.dependencies).not.toHaveProperty(addon)
        expect(pkg.devDependencies).not.toHaveProperty(addon)
      }
    })

    it('both packages are reviewed in scripts/deps-policy.json at the installed version', () => {
      const pkg = JSON.parse(manifest('package.json')) as {
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
      }
      const policy = JSON.parse(manifest('scripts/deps-policy.json')) as {
        allowedInstallScripts: Record<string, string>
        reviewed: Record<string, { repo: string; reviewedVersion: string }>
      }
      expect(policy.reviewed.ws?.repo).toBe('github.com/websockets/ws')
      expect(policy.reviewed.ws?.reviewedVersion).toBe(pkg.dependencies?.ws)
      expect(policy.reviewed['@types/ws']?.repo).toBe('github.com/definitelytyped/definitelytyped')
      expect(policy.reviewed['@types/ws']?.reviewedVersion).toBe(pkg.devDependencies?.['@types/ws'])
      // Neither package, nor an add-on, may run an install script.
      for (const name of ['ws', '@types/ws', 'bufferutil', 'utf-8-validate']) {
        expect(policy.allowedInstallScripts, name).not.toHaveProperty(name)
      }
    })

    describe('the ws rules do catch violations', () => {
      it('flags a ws import anywhere but server/realtime.ts and tests, in every import form', () => {
        expect(
          findWsImportViolations({
            'src/a.ts': `import { WebSocket } from 'ws'`,
            'src/b.ts': `import type { WebSocket } from "ws"`,
            'src/c.ts': `const ws = await import('ws')`,
            'api/d.ts': `import { WebSocketServer } from 'ws'`,
            'server/index.ts': `import WebSocket from 'ws'`,
            'api/_data/e.ts': `const { WebSocketServer } = require('ws')`,
            'shared/f.ts': `import wrapper from 'ws/wrapper.mjs'`,
            'vite/g.ts': `import type { WebSocketServer } from '@types/ws'`,
            'api/h.ts': `import {\n  WebSocketServer,\n} from 'ws'`,
            'api/i.ts': 'const ws = await import(`ws`)',
            'api/j.ts': 'const { WebSocketServer } = require(`ws`)',
            'scripts/k.mjs': `const ws = createRequire(import.meta.url)('ws')`,
            'scripts/l.mjs': `import { createRequire } from 'node:module'\nconst w = createRequire(\n  import.meta.url,\n)("ws")`,
            'lambda/m.mjs': `import w from '../node_modules/ws/index.js'`,
            'api/n.ts': `import w from '../../node_modules/ws/wrapper.mjs'`,
            'src/data/realtime.test.ts': `import { WebSocket } from 'ws'`,
            'shared/rules/o.test.ts': `import { WebSocket } from 'ws'`,
            'public/p.js': `import w from 'ws'`,
          }),
        ).toEqual([
          `api/_data/e.ts: 'ws'`,
          `api/d.ts: 'ws'`,
          `api/h.ts: 'ws'`,
          `api/i.ts: 'ws'`,
          `api/j.ts: 'ws'`,
          `api/n.ts: '../../node_modules/ws/wrapper.mjs'`,
          `lambda/m.mjs: '../node_modules/ws/index.js'`,
          `public/p.js: 'ws'`,
          `scripts/k.mjs: 'ws'`,
          `scripts/l.mjs: 'ws'`,
          `server/index.ts: 'ws'`,
          `shared/f.ts: 'ws/wrapper.mjs'`,
          `shared/rules/o.test.ts: 'ws'`,
          `src/a.ts: 'ws'`,
          `src/b.ts: 'ws'`,
          `src/c.ts: 'ws'`,
          `src/data/realtime.test.ts: 'ws'`,
          `vite/g.ts: '@types/ws'`,
        ])
      })

      it('allows server/realtime.ts, tests and lookalike specifiers', () => {
        expect(
          findWsImportViolations({
            'server/realtime.ts': `import { WebSocketServer } from 'ws'`,
            'server/realtime.test.ts': `import { WebSocket } from 'ws'`,
            'api/_data/chat.test.ts': `vi.mock('ws', () => ({}))`,
            'api/_test/ws-client.ts': `import { WebSocket } from 'ws'`,
            'lambda/thumbnails/thumbnail.test.ts': `import { WebSocket } from 'ws'`,
            'tests/e2e/x.spec.ts': `import { WebSocket } from 'ws'`,
            'src/architecture.test.ts': `import { WebSocket } from 'ws'`,
            'src/a.ts': `import { x } from 'ws-lookalike'\nimport { y } from './ws.ts'\nimport { z } from '@/lib/ws'\nimport w from 'wsl'`,
            'api/b.ts': `const ws = 'ws'\nconst text = "see the ws package"`,
            'api/c.ts': `import x from '../node_modules/wsl/index.js'\nconst s = createRequire(url)('wsl')`,
          }),
        ).toEqual([])
      })

      it('flags any mention of WebSocket in browser code outside src/data/realtime.ts, tests only inside src/data/', () => {
        expect(
          findBrowserSocketViolations({
            'src/a.ts': `const s = new WebSocket(url)`,
            'src/features/b.tsx': `const s = new  WebSocket (url, ['v1'])`,
            'src/c.ts': `const s = new window.WebSocket(url)`,
            'src/d.ts': `const s = new globalThis.WebSocket(url)`,
            'shared/e.ts': `const s = new WebSocket(url)`,
            'src/f.ts': `class WebSocketLike {}\nconst s = new WebSocketLike()\ntype T = WebSocket`,
            'src/g.ts': `const WS = globalThis.WebSocket\nconst s = new WS(url)`,
            'src/h.ts': `const WS = (globalThis as any).WebSocket`,
            'src/i.ts': `const WS = window['WebSocket']`,
            'src/j.ts': `const WS = self["WebSocket"]`,
            'src/k.ts': 'const WS = globalThis[`WebSocket`]',
            'public/theme-boot.js': `const s = new WebSocket(url)`,
            'public/sw.js': `const WS = self.WebSocket`,
            'src/lib/x.test.ts': `vi.stubGlobal('WebSocket', Fake)`,
            'shared/rules/y.test.ts': `const s = new WebSocket(url)`,
            'src/data/realtime.ts': `const s = new WebSocket(url)`,
            'src/data/realtime.test.ts': `const s = new FakeWebSocket(url)\nvi.stubGlobal('WebSocket', Fake)`,
            'src/data/other.test.tsx': `vi.stubGlobal('WebSocket', Fake)`,
            'src/data/other.ts': `const s = new WebSocket(url)`,
            'src/l.ts': `class FakeWebSocket {}\nconst WebSockets = []\nconst s = new FakeWebSocket()`,
            'server/realtime.test.ts': `const s = new WebSocket(url)`,
            'src/architecture.test.ts': `new WebSocket(`,
          }),
        ).toEqual([
          'public/sw.js',
          'public/theme-boot.js',
          'shared/e.ts',
          'shared/rules/y.test.ts',
          'src/a.ts',
          'src/c.ts',
          'src/d.ts',
          'src/data/other.ts',
          'src/f.ts',
          'src/features/b.tsx',
          'src/g.ts',
          'src/h.ts',
          'src/i.ts',
          'src/j.ts',
          'src/k.ts',
          'src/lib/x.test.ts',
        ])
      })

      it('finds an add-on at any depth of the lockfile and ignores the optional peer declaration', () => {
        const lock = (keys: string[], peers = '') =>
          JSON.stringify({
            packages: {
              '': {},
              'node_modules/ws': { version: '8.23.2', ...(peers ? { peerDependencies: { [peers]: '^4' } } : {}) },
              ...Object.fromEntries(keys.map((k) => [k, { version: '1.0.0' }])),
            },
          })
        expect(findNativeAddons(lock([], 'bufferutil'))).toEqual([])
        expect(findNativeAddons(lock(['node_modules/bufferutil']))).toEqual(['node_modules/bufferutil'])
        expect(findNativeAddons(lock(['node_modules/utf-8-validate']))).toEqual(['node_modules/utf-8-validate'])
        expect(findNativeAddons(lock(['node_modules/ws/node_modules/bufferutil']))).toHaveLength(1)
        expect(findNativeAddons(lock(['node_modules/bufferutil-lookalike', 'node_modules/@x/utf-8-validate-x']))).toEqual([])
      })
    })
  })
})
