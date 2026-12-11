// Server configuration (SPEC §8.6). Server-only: never import this from src/.
// Error messages name a variable and never include its value.
import { SOCIAL_PROVIDERS, type SocialProvider } from '../../shared/domain/social.ts'

export const LOCAL_DB_URL = 'postgres://promptpit:promptpit@127.0.0.1:5432/promptpit'

// Fixed, non-secret values used only for local and e2e databases (SPEC §8.6).
const DEV_AUTH_SECRET = 'promptpit-local-dev-secret-not-for-production-0123456789'
const DEV_INVITE_CODE = 'local-invite'
// The e2e value committed in .env.e2e. Both are public, so neither may sign a real session.
const E2E_AUTH_SECRET = 'promptpit-e2e-only-secret-not-for-production-0123456789'
const PUBLIC_SECRETS = new Set([DEV_AUTH_SECRET, E2E_AUTH_SECRET])
/** The Vite dev server's origin: the default public origin when not deployed, with a local database. */
export const DEV_AUTH_URL = 'http://localhost:5173'
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * True only for a `postgres:` / `postgresql:` URL whose host is this machine. Other schemes, lookalike hosts,
 * socket paths, a missing host and `?host=` overrides all count as remote.
 */
export function isLocalDbUrl(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') return false
  // node-postgres lets `?host=` / `?hostaddr=` override the authority, so a local-looking URL could still dial out.
  if (parsed.searchParams.has('host') || parsed.searchParams.has('hostaddr')) return false
  return LOCAL_HOSTS.has(parsed.hostname.toLowerCase())
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigError'
  }
}

export interface ServerEnv {
  databaseUrl: string
  authSecret: string
  /** The app's public origin (SPEC §8.6): required when deployed (https), `http://localhost:5173` by default when not deployed, with a local database. */
  authUrl: string
  inviteCode: string | undefined
  adminEmails: string[]
  githubToken: string | undefined
  /** The sign-in providers that are on: those with both a client id and a client secret (SPEC §6.2). */
  oauth: Partial<Record<SocialProvider, { clientId: string; clientSecret: string }>>
  /** Running on Vercel (`VERCEL=1`) or Render (`RENDER=true`): a remote database is intended and no dev defaults apply. */
  deployed: boolean
  devTools: boolean
  /**
   * `PP_GITHUB_FIXTURES=1` (local e2e only, PLAN M6.5): the GitHub client answers from the recorded seed-repo fixtures
   * and never calls api.github.com. A deployed server refuses to start with it.
   */
  githubFixtures: boolean
}

type Source = Record<string, string | undefined>

function read(source: Source, name: string): string | undefined {
  const value = source[name]?.trim()
  return value ? value : undefined
}

function readOAuth(source: Source): ServerEnv['oauth'] {
  const oauth: ServerEnv['oauth'] = {}
  for (const provider of SOCIAL_PROVIDERS) {
    const clientId = read(source, `${provider.toUpperCase()}_CLIENT_ID`)
    const clientSecret = read(source, `${provider.toUpperCase()}_CLIENT_SECRET`)
    if (clientId && clientSecret) oauth[provider] = { clientId, clientSecret }
  }
  return oauth
}

function parse(source: Source): ServerEnv {
  const deployed = read(source, 'VERCEL') === '1' || read(source, 'RENDER') === 'true'
  const configuredUrl = read(source, 'DATABASE_URL')
  if (deployed && !configuredUrl) throw new ConfigError('DATABASE_URL is not set')
  const databaseUrl = configuredUrl ?? LOCAL_DB_URL
  const local = isLocalDbUrl(databaseUrl)
  if (!deployed && !local && read(source, 'PP_ALLOW_REMOTE_DB') !== '1') {
    throw new ConfigError(
      'DATABASE_URL points at a non-local database. Local development and tests never use the shared database; set PP_ALLOW_REMOTE_DB=1 to opt in explicitly.',
    )
  }

  // Dev-only defaults apply when not deployed and only with a local database.
  const devDefaults = !deployed && local
  const configuredSecret = read(source, 'BETTER_AUTH_SECRET')
  const secret = configuredSecret ?? (devDefaults ? DEV_AUTH_SECRET : undefined)
  if (secret === undefined) throw new ConfigError('BETTER_AUTH_SECRET is not set')
  // Any secret you set must be strong, deployed or not; only the built-in dev default is exempt.
  if (configuredSecret !== undefined && configuredSecret.length < 32) {
    throw new ConfigError('BETTER_AUTH_SECRET must be at least 32 characters')
  }
  if (!devDefaults && PUBLIC_SECRETS.has(secret)) {
    throw new ConfigError('BETTER_AUTH_SECRET is a public development value; set a private one')
  }

  // The public origin: Better Auth builds its cookies, origin checks and links from it, so it is always explicit.
  const configuredAuthUrl = read(source, 'BETTER_AUTH_URL')
  const authUrl = configuredAuthUrl ?? (devDefaults ? DEV_AUTH_URL : undefined)
  if (authUrl === undefined) throw new ConfigError('BETTER_AUTH_URL is not set')
  if (configuredAuthUrl !== undefined) {
    let parsedUrl: URL | undefined
    try {
      parsedUrl = new URL(configuredAuthUrl)
    } catch {
      parsedUrl = undefined
    }
    if (parsedUrl?.protocol !== 'https:' && parsedUrl?.protocol !== 'http:') {
      throw new ConfigError('BETTER_AUTH_URL must be an absolute http(s) URL')
    }
    if (deployed && parsedUrl.protocol !== 'https:') throw new ConfigError('BETTER_AUTH_URL must be https when deployed')
  }

  const githubFixtures = read(source, 'PP_GITHUB_FIXTURES') === '1'
  if (deployed && githubFixtures) throw new ConfigError('PP_GITHUB_FIXTURES is for local e2e only; unset it on a deployed server')

  return {
    databaseUrl,
    authSecret: secret,
    authUrl,
    inviteCode: read(source, 'INVITE_CODE') ?? (devDefaults ? DEV_INVITE_CODE : undefined),
    adminEmails: (source.ADMIN_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
    githubToken: read(source, 'GITHUB_TOKEN'),
    oauth: readOAuth(source),
    deployed,
    devTools: !deployed && local,
    githubFixtures,
  }
}

let memo: ServerEnv | undefined

/** Reads `process.env` (memoized) or an explicit source (never memoized, for tests). */
export function serverEnv(source?: Source): ServerEnv {
  if (source) return parse(source)
  memo ??= parse(process.env)
  return memo
}
