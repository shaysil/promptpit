// `npm run media:orphans` (PLAN IM.11; IM-spec §3): finds the stored image objects that no `media` row owns, and `media`
// rows that were never attached to anything. A dry run by default; `--delete` removes what it lists. `--remote` is for the
// owner only: it follows `db-target.mjs` (the unpooled Neon URL from `.env.production.local`) and the production bucket.
//
// Orphans:
//   - `orphan <key> <bytes>`: an object under `uploads/`, `media/` or `thumbs/` whose id has no `media` row. Causes: a
//     failed commit after tagging, a failed object delete, an account deletion (the rows cascade, the objects do not), a
//     stray staging upload. A pending row's own `uploads/` object has a row, so it is never listed. Keys outside the three
//     prefixes are never listed, so never deleted; a `thumbs/` key that is not `<id>.webp` is an orphan.
//   - `stale <id> <bytes>`: a row older than 24 h (by the database clock) that was never attached (no post image, no
//     avatar). Its objects are tagged `attached` after a failed commit or tag, so the bucket lifecycle rule never removes
//     them, and the per-owner sweep runs only on that person's next upload. `--delete` removes the row, then its
//     `uploads/`, `media/` and `thumbs/` objects.
//
// Two databases, one bucket (local runs only): the local `-dev` bucket serves both the dev database (`promptpit`) and the
// e2e database (`promptpit_e2e`). A local run therefore looks every object up in both, when the e2e database exists: an
// object is an orphan only if neither database has its row. Each stale row is judged, and deleted, in the database it
// lives in. A `--remote` run uses the one production database.
//
// Order matters: the objects of a page are listed first and their rows looked up after. An upload inserts its row before
// the browser POSTs, so a listed object always had a row; one that has none now is an orphan.
// Prints only object keys, ids, sizes, the host and the bucket name; an AWS error is reduced to its name.
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { media, messageImages, postImages, profiles } from '../api/_db/schema.ts'
import { resolveMigrationTarget } from './db-target.mjs'

const PREFIXES = ['uploads/', 'media/', 'thumbs/']
export const E2E_DATABASE = 'promptpit_e2e'
const ID_BATCH = 500
const DELETE_BATCH = 1000
const S3_VARIABLES = ['AWS_REGION', 'S3_BUCKET', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']

/** `--delete` and `--remote` are the only flags. Anything else is a mistake worth stopping for. */
export function parseArgs(argv) {
  const unknown = argv.filter((arg) => arg !== '--delete' && arg !== '--remote')
  if (unknown.length > 0) throw new Error(`Unknown argument ${unknown[0]}. Use --delete to remove what is listed, --remote for the production database and bucket.`)
  return { remove: argv.includes('--delete'), remote: argv.includes('--remote') }
}

/**
 * The bucket settings from the environment. A local run needs a `-dev` or `-test` bucket and `--remote` needs one that is
 * neither, so a mix-up of the two cannot delete from the wrong bucket. The script reads S3 only, so `BLOB_STORE` must be
 * unset or `s3`. Messages name a variable, never a value.
 */
export function resolveStorage(argv, env) {
  const { remote } = parseArgs(argv)
  const read = (name) => env[name]?.trim() || undefined
  const store = read('BLOB_STORE')
  if (store !== undefined && store !== 's3') throw new Error('BLOB_STORE is set to something other than s3. media:orphans only reads S3: unset BLOB_STORE.')
  const missing = S3_VARIABLES.find((name) => read(name) === undefined)
  if (missing) {
    throw new Error(`${missing} is not set. ${remote ? 'It belongs in .env.production.local.' : 'Run npm run aws:setup -- --dev first; the keys go to .env.local.'}`)
  }
  const bucket = read('S3_BUCKET')
  const nonProduction = /-(dev|test)$/.test(bucket)
  if (remote && nonProduction) throw new Error('--remote needs the production bucket, but S3_BUCKET is a -dev or -test bucket.')
  if (!remote && !nonProduction) throw new Error('S3_BUCKET must be a -dev or -test bucket without --remote.')
  return {
    region: read('AWS_REGION'),
    bucket,
    credentials: { accessKeyId: read('AWS_ACCESS_KEY_ID'), secretAccessKey: read('AWS_SECRET_ACCESS_KEY') },
  }
}

/**
 * The media id inside an object key: `uploads/<id>`, `media/<id>`, `thumbs/<id>.webp`. A `thumbs/` key that is not
 * `<id>.webp` has no id (`null`): the Lambda never writes such a key, so it is an orphan.
 */
export function idOfKey(key) {
  const rest = key.slice(key.indexOf('/') + 1)
  if (!key.startsWith('thumbs/')) return rest
  return rest.endsWith('.webp') && rest.length > '.webp'.length ? rest.slice(0, -'.webp'.length) : null
}

/** Every object key a media id can own. */
export const keysOfId = (id) => [`uploads/${id}`, `media/${id}`, `thumbs/${id}.webp`]

/** The URL of the e2e database next to the one in `url`, or `null` when `url` already is it. */
export function e2eDatabaseUrl(url) {
  const parsed = new URL(url)
  if (decodeURIComponent(parsed.pathname.slice(1)) === E2E_DATABASE) return null
  parsed.pathname = `/${E2E_DATABASE}`
  return parsed.toString()
}

/** An error as it may be printed: an AWS SDK error is only its name (its message can carry request details). */
export function describeError(error) {
  if (!(error instanceof Error)) return 'unknown error'
  const fromAws = '$metadata' in error || '$fault' in error || '$response' in error
  return fromAws ? error.name : error.message
}

// A row nothing uses: no attach time, 24 h old by the database clock, no post image, no chat message image, no avatar.
const staleRows = () =>
  and(
    isNull(media.attachedAt),
    lt(media.createdAt, sql`now() - interval '24 hours'`),
    sql`not exists (select 1 from ${postImages} where ${postImages.mediaId} = ${media.id})`,
    sql`not exists (select 1 from ${messageImages} where ${messageImages.mediaId} = ${media.id})`,
    sql`not exists (select 1 from ${profiles} where ${profiles.avatarMediaId} = ${media.id})`,
  )

async function* listAll(blobs, prefix) {
  let cursor
  do {
    const page = await blobs.list(prefix, cursor)
    yield page.items
    cursor = page.next
  } while (cursor !== undefined)
}

/**
 * What is orphaned right now. `dbs` are the databases that share the bucket: `orphans` are objects with a row in none of
 * them, `stale` are unattached rows (each tagged with the `db` it lives in) that nothing uses. Reads only.
 */
export async function scanOrphans({ dbs, blobs }) {
  const orphans = []
  for (const prefix of PREFIXES) {
    for await (const items of listAll(blobs, prefix)) {
      for (let i = 0; i < items.length; i += ID_BATCH) {
        const chunk = items.slice(i, i + ID_BATCH)
        const ids = [...new Set(chunk.map((item) => idOfKey(item.key)).filter((id) => id !== null))]
        const known = new Set()
        for (const db of ids.length > 0 ? dbs : []) {
          for (const row of await db.select({ id: media.id }).from(media).where(inArray(media.id, ids))) known.add(row.id)
        }
        for (const item of chunk) {
          const id = idOfKey(item.key)
          if (id === null || !known.has(id)) orphans.push({ key: item.key, bytes: item.bytes })
        }
      }
    }
  }
  const stale = []
  for (const db of dbs) {
    for (const row of await db.select({ id: media.id, bytes: media.bytes }).from(media).where(staleRows()).orderBy(media.id)) {
      stale.push({ ...row, db })
    }
  }
  return { orphans, stale }
}

async function deleteKeys(blobs, keys) {
  for (let i = 0; i < keys.length; i += DELETE_BATCH) await blobs.delete(keys.slice(i, i + DELETE_BATCH))
}

/**
 * Removes what `scanOrphans` found. A stale row goes first, in its own database (the conditions are checked again in the
 * DELETE, so a row attached, used or removed since the scan is left alone and its objects are kept), then its three
 * objects. A failure between the two leaves orphan objects that the next run lists. `requested` counts the keys passed to
 * the store, which ignores a missing one.
 */
export async function removeOrphans({ blobs, found }) {
  const keys = found.orphans.map((o) => o.key)
  let staleDeleted = 0
  for (const { id, db } of found.stale) {
    const gone = await db
      .delete(media)
      .where(and(eq(media.id, id), staleRows()))
      .returning({ id: media.id })
    if (gone.length > 0) {
      staleDeleted += 1
      keys.push(...keysOfId(id))
    }
  }
  const unique = [...new Set(keys)]
  await deleteKeys(blobs, unique)
  return { requested: unique.length, staleRows: staleDeleted }
}

/** One run: scan, print, and delete when asked. `log` takes one line. Returns the counts. */
export async function runOrphans({ dbs, blobs, remove = false, log = console.log }) {
  const found = await scanOrphans({ dbs, blobs })
  for (const o of found.orphans) log(`orphan ${o.key} ${o.bytes}`)
  for (const s of found.stale) log(`stale ${s.id} ${s.bytes}`)
  const orphanBytes = found.orphans.reduce((sum, o) => sum + o.bytes, 0)
  const staleBytes = found.stale.reduce((sum, s) => sum + s.bytes, 0)
  log(`Total: ${found.orphans.length} orphan objects (${orphanBytes} bytes), ${found.stale.length} stale rows (${staleBytes} bytes).`)
  if (!remove) {
    if (found.orphans.length + found.stale.length > 0) log('Dry run: nothing was deleted. Run again with --delete to remove them.')
    return { orphans: found.orphans.length, stale: found.stale.length, deleted: false }
  }
  const done = await removeOrphans({ blobs, found })
  log(`Requested deletion of ${done.requested} keys and deleted ${done.staleRows} stale rows.`)
  return { orphans: found.orphans.length, stale: found.stale.length, deleted: true }
}

async function main() {
  const handles = []
  try {
    const argv = process.argv.slice(2)
    const { remove, remote } = parseArgs(argv)
    // The environment file of the chosen target only: a remote run never reads the local dev keys.
    const envFile = remote ? '.env.production.local' : '.env.local'
    if (remote || existsSync(envFile)) process.loadEnvFile(envFile)
    const target = resolveMigrationTarget(argv, process.env)
    const storage = resolveStorage(argv, process.env)
    const [{ createDb }, { S3BlobStore }] = await Promise.all([import('../api/_db/client.ts'), import('../api/_lib/s3.ts')])
    const main = createDb(target.url, { max: 1 })
    handles.push(main)
    const dbs = [main.db]
    const names = [target.host]
    const e2eUrl = remote ? null : e2eDatabaseUrl(target.url)
    if (e2eUrl) {
      const found = await main.db.$client.query('select 1 from pg_database where datname = $1', [E2E_DATABASE])
      if (found.rowCount > 0) {
        const e2e = createDb(e2eUrl, { max: 1 })
        handles.push(e2e)
        dbs.push(e2e.db)
        names.push(E2E_DATABASE)
      }
    }
    const blobs = new S3BlobStore(storage)
    console.log(`media:orphans on the ${remote ? 'REMOTE' : 'local'} database at ${names.join(' + ')}, bucket ${storage.bucket}${remove ? ' (--delete)' : ' (dry run)'}`)
    await runOrphans({ dbs, blobs, remove })
  } catch (error) {
    console.error(`media:orphans failed: ${describeError(error)}`)
    process.exitCode = 1
  } finally {
    for (const handle of handles) await handle.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
