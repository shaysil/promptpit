// Which database a db:* script may touch (PLAN Global constraints). Pure, so it is unit-tested.
import { isLocalDbUrl, LOCAL_DB_URL } from '../api/_lib/env.ts'

/**
 * Local by default. `--remote` is for the owner only: it uses DATABASE_URL_UNPOOLED from the env
 * (the caller loads `.env.production.local` first). Never returns or prints a password.
 */
export function resolveMigrationTarget(argv, env) {
  if (argv.includes('--remote')) {
    const url = env.DATABASE_URL_UNPOOLED?.trim()
    if (!url) throw new Error('DATABASE_URL_UNPOOLED is not set (expected in .env.production.local).')
    return { url, remote: true, host: safeHost(url) }
  }
  const url = env.DATABASE_URL?.trim() || LOCAL_DB_URL
  if (!isLocalDbUrl(url)) {
    throw new Error('DATABASE_URL is not a local database. db:* scripts only touch the local container; the owner passes --remote for Neon.')
  }
  return { url, remote: false, host: safeHost(url) }
}

export function safeHost(url) {
  try {
    return new URL(url).hostname
  } catch {
    return 'unknown host'
  }
}
