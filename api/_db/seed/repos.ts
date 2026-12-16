// Real, stable public GitHub repos that exercise every path of the repo card and the live-app viewer (SPEC §8.4,
// §6.5). Each was checked on 2026-12-07 with one unauthenticated `GET https://api.github.com/repos/{owner}/{name}` (five
// calls in all, no token). The `snapshot` below is what those responses said then; `fetchedAt` is that moment.
// `expect` is what the viewer should do with the repo: M6 mirrors these API responses as MSW fixtures.
import type { RepoRef } from '../../../shared/domain/types.ts'

export type RepoExpectation = 'pages' | 'homepage' | 'none' | 'frame-blocked'

export interface SeedRepo {
  owner: string
  name: string
  expect: RepoExpectation
  /** What was verified, and when. */
  note: string
  /** The RepoRef a seed post attaches (canonical url, snapshot from the 2026-12-07 response). */
  ref: RepoRef
}

const FETCHED = '2026-12-07T15:20:00.000Z'
const url = (owner: string, name: string) => `https://github.com/${owner}/${name}`

export const SEED_REPOS: SeedRepo[] = [
  {
    owner: 'mdn',
    name: 'dom-examples',
    expect: 'pages',
    note: "2026-12-07: API has_pages=true (homepage field is developer.mozilla.org/.../Web/API, which Pages outranks); https://mdn.github.io/dom-examples/ answers 200 with no X-Frame-Options and no CSP frame-ancestors.",
    ref: {
      owner: 'mdn',
      name: 'dom-examples',
      url: url('mdn', 'dom-examples'),
      liveUrl: 'https://mdn.github.io/dom-examples/',
      liveUrlSource: 'pages',
      snapshot: {
        description: 'Code examples that accompany various MDN DOM and Web API documentation pages',
        language: 'JavaScript',
        stars: 4055,
        pushedAt: '2026-11-18T07:50:22Z',
        defaultBranch: 'main',
        fetchedAt: FETCHED,
      },
    },
  },
  {
    owner: 'mdn',
    name: 'webaudio-examples',
    expect: 'pages',
    note: '2026-12-07: API has_pages=true; https://mdn.github.io/webaudio-examples/ answers 200 with no X-Frame-Options and no CSP frame-ancestors.',
    ref: {
      owner: 'mdn',
      name: 'webaudio-examples',
      url: url('mdn', 'webaudio-examples'),
      liveUrl: 'https://mdn.github.io/webaudio-examples/',
      liveUrlSource: 'pages',
      snapshot: {
        description: 'Code examples that accompany the MDN Web Docs pages relating to Web Audio.',
        language: 'HTML',
        stars: 1443,
        pushedAt: '2026-10-03T13:50:04Z',
        defaultBranch: 'main',
        fetchedAt: FETCHED,
      },
    },
  },
  {
    owner: 'vitejs',
    name: 'vite',
    expect: 'homepage',
    note: '2026-12-07: API has_pages=false, homepage "http://vite.dev" (the server takes an http homepage as its https address, so https://vite.dev); https://vite.dev/ answers 200 with no X-Frame-Options and no CSP frame-ancestors.',
    ref: {
      owner: 'vitejs',
      name: 'vite',
      url: url('vitejs', 'vite'),
      liveUrl: 'https://vite.dev',
      liveUrlSource: 'homepage',
      snapshot: {
        description: "Next generation frontend tooling. It's fast!",
        language: 'TypeScript',
        stars: 84495,
        pushedAt: '2026-12-07T15:03:26Z',
        defaultBranch: 'main',
        fetchedAt: FETCHED,
      },
    },
  },
  {
    owner: 'octocat',
    name: 'Hello-World',
    expect: 'none',
    note: '2026-12-07: API has_pages=false and homepage "" (no live site); the repo is GitHub\'s own sample, unchanged since 2024-08.',
    ref: {
      owner: 'octocat',
      name: 'Hello-World',
      url: url('octocat', 'Hello-World'),
      snapshot: {
        description: 'My first repository on GitHub!',
        stars: 4096,
        pushedAt: '2024-08-20T23:54:42Z',
        defaultBranch: 'master',
        fetchedAt: FETCHED,
      },
    },
  },
  {
    owner: 'vercel',
    name: 'next.js',
    expect: 'frame-blocked',
    note: '2026-12-07: API has_pages=false, homepage https://nextjs.org; `curl -sI https://nextjs.org/` answers 200 with X-Frame-Options: DENY (and a CSP without frame-ancestors), so the live-app viewer cannot frame it.',
    ref: {
      owner: 'vercel',
      name: 'next.js',
      url: url('vercel', 'next.js'),
      liveUrl: 'https://nextjs.org',
      liveUrlSource: 'homepage',
      snapshot: {
        description: 'The React Framework',
        language: 'JavaScript',
        stars: 144019,
        pushedAt: '2026-12-07T15:13:06Z',
        defaultBranch: 'canary',
        fetchedAt: FETCHED,
      },
    },
  },
]

/**
 * The seed's one GitHub template repository (MK.16): `actions/typescript-action`, listed under Templates. Checked 2026-12-16 with
 * one unauthenticated `GET https://api.github.com/repos/actions/typescript-action`: `is_template` true, `has_pages` false, homepage
 * `https://github.com/actions` (not a live app, so no `liveUrl`). It is not in `SEED_REPOS` (those are the live-app cases of M6);
 * its recorded answer is `api/_test/fixtures/github/seed/actions_typescript-action.json`, so the fixture GitHub client says
 * `is_template: true` for it.
 */
export const SEED_TEMPLATE_REPO: RepoRef = {
  owner: 'actions',
  name: 'typescript-action',
  url: url('actions', 'typescript-action'),
  snapshot: {
    description: 'Create a TypeScript Action with tests, linting, workflow, publishing, and versioning',
    language: 'TypeScript',
    stars: 2420,
    pushedAt: '2026-07-20T03:32:43Z',
    defaultBranch: 'main',
    fetchedAt: '2026-12-16T09:00:00.000Z',
  },
}

/** The RepoRef of a seed repo, by `owner/name`. Throws on a typo so a bad seed fails loudly. */
export function repoRef(fullName: string): RepoRef {
  const found = SEED_REPOS.find((r) => `${r.owner}/${r.name}` === fullName)
  if (!found) throw new Error(`Unknown seed repo ${fullName}`)
  return found.ref
}
