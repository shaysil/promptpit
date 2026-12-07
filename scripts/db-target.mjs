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

const DB_NAME = /^[a-z][a-z0-9_]{0,62}$/

/**
 * `db:reset` is destructive, so it is stricter than the other db:* scripts: it never accepts `--remote`, and refuses
 * any DATABASE_URL that is not this machine. An optional database name (first argument that is not a flag, for the e2e
 * database) replaces the one in the URL. Never returns or prints a password.
 */
export function resolveResetTarget(argv, env) {
  if (argv.includes('--remote')) {
    throw new Error('db:reset only touches the local container and never takes --remote.')
  }
  const url = env.DATABASE_URL?.trim() || LOCAL_DB_URL
  if (!isLocalDbUrl(url)) {
    throw new Error('DATABASE_URL is not a local database. db:reset only touches the local container.')
  }
  const name = argv.find((arg) => !arg.startsWith('-'))
  if (name !== undefined && !DB_NAME.test(name)) {
    throw new Error('The database name must be lowercase letters, digits and underscores, starting with a letter.')
  }
  const parsed = new URL(url)
  if (name !== undefined) parsed.pathname = `/${name}`
  const database = decodeURIComponent(parsed.pathname.slice(1))
  if (database === '' || database === 'postgres') {
    throw new Error('db:reset needs an application database, not the postgres maintenance database.')
  }
  const admin = new URL(parsed)
  admin.pathname = '/postgres' // the maintenance database, where CREATE DATABASE runs
  return { url: parsed.toString(), adminUrl: admin.toString(), database, host: safeHost(url) }
}
