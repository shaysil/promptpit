// Makes a real account friends with seed people, so the chat can be tried (owner request 2026-12-16). Local by default;
// `--remote` is run only by the owner. The rows are seed rows: `npm run db:unseed` removes them. Prints counts and seed
// display names only, never the address, a key or a connection string.
//   npm run db:befriend -- --email <address> [--count N] [--remote]
import { pathToFileURL } from 'node:url'
import { loadTargetEnv } from './db-storage.mjs'
import { describeError } from './media-orphans.mjs'
import { resolveMigrationTarget } from './db-target.mjs'

const DEFAULT_COUNT = 5

/** `{ email, count }` from the arguments after `--`. `--remote` is read by `resolveMigrationTarget`, not here. */
export function parseBefriendArgs(argv) {
  const value = (name) => {
    const at = argv.findIndex((arg) => arg === name || arg.startsWith(`${name}=`))
    if (at === -1) return undefined
    return argv[at].includes('=') ? argv[at].slice(name.length + 1) : (argv[at + 1] ?? '')
  }
  const email = value('--email')?.trim()
  if (!email || email.startsWith('--')) throw new Error('--email <address> is required: npm run db:befriend -- --email <address> [--count N] [--remote]')
  const raw = value('--count')
  if (raw === undefined) return { email, count: DEFAULT_COUNT }
  if (!/^[1-9][0-9]*$/.test(raw.trim())) throw new Error('--count must be a whole number of 1 or more.')
  return { email, count: Number(raw.trim()) }
}

const names = (list) => list.join(', ')

/** One run on an open database. `label` is only for the log lines. Refusals throw a `BefriendError`. */
export async function runBefriend({ db, email, count, label, log = console.log }) {
  const { befriend } = await import('../api/_db/befriend.ts')
  const result = await befriend(db, { email, count })
  log(`Befriended on ${label}.`)
  if (result.target < (count ?? 5)) log(`Only ${result.available} seed people can be friends, so the count is ${result.target}.`)
  if (result.added.length > 0) log(`Added ${result.added.length} seed friends: ${names(result.added)}.`)
  else log('Added no new seed friends.')
  if (result.already.length > 0) log(`Already friends with ${result.already.length} seed people: ${names(result.already)}.`)
  if (result.cleared > 0) log(`Cleared ${result.cleared} pending friend requests.`)
  if (result.added.length > 0) log('Restart the server to show the new friends as online. npm run db:unseed removes them.')
  return result
}

async function main() {
  let handle
  try {
    const argv = process.argv.slice(2)
    const { email, count } = parseBefriendArgs(argv)
    loadTargetEnv(argv)
    const target = resolveMigrationTarget(argv, process.env)
    const { createDb } = await import('../api/_db/client.ts')
    handle = createDb(target.url, { max: 1 })
    await runBefriend({ db: handle.db, email, count, label: `${target.remote ? 'REMOTE' : 'local'} database at ${target.host}` })
  } catch (error) {
    console.error(`db:befriend failed: ${describeError(error)}`)
    process.exitCode = 1
  } finally {
    await handle?.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
