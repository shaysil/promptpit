// `npm run media:orphans` (PLAN IM.11; IM-spec §3): finds the stored image objects that no `media` row owns, and `media`
// rows that were never attached to anything. A dry run by default; `--delete` removes what it lists. `--remote` is for the
// owner only: it follows `db-target.mjs` (the unpooled Neon URL from `.env.production.local`) and the production bucket.
//
// Orphans:
//   - `orphan <key> <bytes>`: an object under `uploads/`, `media/` or `thumbs/` whose id has no `media` row. Causes: a
//     failed commit after tagging, a failed object delete, an account deletion (the rows cascade, the objects do not), a
//     stray staging upload. A pending row's own `uploads/` object has a row, so it is never listed.
//   - `stale <id> <bytes>`: a row older than 24 h that was never attached (no post image, no avatar). Its objects are tagged
//     `attached` after a failed commit or tag, so the bucket lifecycle rule never removes them, and the per-owner sweep runs
//     only on that person's next upload. `--delete` removes the row, then its `uploads/`, `media/` and `thumbs/` objects.
//
// Order matters: the objects of a page are listed first and their rows looked up after. An upload inserts its row before
// the browser POSTs, so a listed object always had a row; one that has none now is an orphan.
// Never prints a key, a password or a URL of the environment: only object keys, ids, sizes, the host and the bucket name.
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { media, postImages, profiles } from '../api/_db/schema.ts'
import { resolveMigrationTarget } from './db-target.mjs'

const PREFIXES = ['uploads/', 'media/', 'thumbs/']
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000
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
 * neither, so a mix-up of the two cannot delete from the wrong bucket. Messages name a variable, never a value.
 */
export function resolveStorage(argv, env) {
  const { remote } = parseArgs(argv)
  const read = (name) => env[name]?.trim() || undefined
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

/** The media id inside an object key: `uploads/<id>`, `media/<id>`, `thumbs/<id>.webp`. */
export function idOfKey(key) {
  const rest = key.slice(key.indexOf('/') + 1)
  return key.startsWith('thumbs/') && rest.endsWith('.webp') ? rest.slice(0, -'.webp'.length) : rest
}

/** Every object key a media id can own. */
export const keysOfId = (id) => [`uploads/${id}`, `media/${id}`, `thumbs/${id}.webp`]

async function* listAll(blobs, prefix) {
  let cursor
  do {
    const page = await blobs.list(prefix, cursor)
    yield page.items
    cursor = page.next
  } while (cursor !== undefined)
}

/**
 * What is orphaned right now: `orphans` (objects with no row) and `stale` (unattached rows older than 24 h that no post
 * image and no avatar uses). Reads only; deletes nothing.
 */
export async function scanOrphans({ db, blobs, now = new Date() }) {
  const orphans = []
  for (const prefix of PREFIXES) {
    for await (const items of listAll(blobs, prefix)) {
      for (let i = 0; i < items.length; i += ID_BATCH) {
        const chunk = items.slice(i, i + ID_BATCH)
        const ids = [...new Set(chunk.map((item) => idOfKey(item.key)))]
        const known = new Set((await db.select({ id: media.id }).from(media).where(inArray(media.id, ids))).map((row) => row.id))
        for (const item of chunk) if (!known.has(idOfKey(item.key))) orphans.push({ key: item.key, bytes: item.bytes })
      }
    }
  }
  const cutoff = new Date(now.getTime() - STALE_AFTER_MS)
  const stale = await db
    .select({ id: media.id, bytes: media.bytes })
    .from(media)
    .where(
      and(
        isNull(media.attachedAt),
        lt(media.createdAt, cutoff),
        sql`not exists (select 1 from ${postImages} where ${postImages.mediaId} = ${media.id})`,
        sql`not exists (select 1 from ${profiles} where ${profiles.avatarMediaId} = ${media.id})`,
      ),
    )
    .orderBy(media.id)
  return { orphans, stale }
}

async function deleteKeys(blobs, keys) {
  for (let i = 0; i < keys.length; i += DELETE_BATCH) await blobs.delete(keys.slice(i, i + DELETE_BATCH))
}

/**
 * Removes what `scanOrphans` found. A stale row goes first (re-checked in the delete, so a row attached in the meantime is
 * kept), then its three objects; a failure between the two leaves orphan objects that the next run lists.
 */
export async function removeOrphans({ db, blobs, found, now = new Date() }) {
  const cutoff = new Date(now.getTime() - STALE_AFTER_MS)
  const keys = found.orphans.map((o) => o.key)
  let staleRows = 0
  for (const { id } of found.stale) {
    const gone = await db
      .delete(media)
      .where(
        and(
          eq(media.id, id),
          isNull(media.attachedAt),
          lt(media.createdAt, cutoff),
          sql`not exists (select 1 from ${postImages} where ${postImages.mediaId} = ${media.id})`,
          sql`not exists (select 1 from ${profiles} where ${profiles.avatarMediaId} = ${media.id})`,
        ),
      )
      .returning({ id: media.id })
    if (gone.length > 0) {
      staleRows += 1
      keys.push(...keysOfId(id))
    }
  }
  await deleteKeys(blobs, [...new Set(keys)])
  return { objects: new Set(keys).size, staleRows }
}

/** One run: scan, print, and delete when asked. `log` takes one line. Returns the counts. */
export async function runOrphans({ db, blobs, remove = false, now = new Date(), log = console.log }) {
  const found = await scanOrphans({ db, blobs, now })
  for (const o of found.orphans) log(`orphan ${o.key} ${o.bytes}`)
  for (const s of found.stale) log(`stale ${s.id} ${s.bytes}`)
  const orphanBytes = found.orphans.reduce((sum, o) => sum + o.bytes, 0)
  const staleBytes = found.stale.reduce((sum, s) => sum + s.bytes, 0)
  log(`Total: ${found.orphans.length} orphan objects (${orphanBytes} bytes), ${found.stale.length} stale rows (${staleBytes} bytes).`)
  if (!remove) {
    if (found.orphans.length + found.stale.length > 0) log('Dry run: nothing was deleted. Run again with --delete to remove them.')
    return { orphans: found.orphans.length, stale: found.stale.length, deleted: false }
  }
  const done = await removeOrphans({ db, blobs, found, now })
  log(`Deleted ${done.objects} objects and ${done.staleRows} stale rows.`)
  return { orphans: found.orphans.length, stale: found.stale.length, deleted: true }
}

async function main() {
  let handle
  try {
    const argv = process.argv.slice(2)
    const { remove, remote } = parseArgs(argv)
    // The environment file of the chosen target only: a remote run never reads the local dev keys.
    const envFile = remote ? '.env.production.local' : '.env.local'
    if (remote || existsSync(envFile)) process.loadEnvFile(envFile)
    const target = resolveMigrationTarget(argv, process.env)
    const storage = resolveStorage(argv, process.env)
    const [{ createDb }, { S3BlobStore }] = await Promise.all([import('../api/_db/client.ts'), import('../api/_lib/s3.ts')])
    handle = createDb(target.url, { max: 1 })
    const blobs = new S3BlobStore(storage)
    console.log(`media:orphans on the ${remote ? 'REMOTE' : 'local'} database at ${target.host}, bucket ${storage.bucket}${remove ? ' (--delete)' : ' (dry run)'}`)
    await runOrphans({ db: handle.db, blobs, remove })
  } catch (error) {
    console.error(`media:orphans failed: ${error instanceof Error ? error.message : 'unknown error'}`)
    process.exitCode = 1
  } finally {
    await handle?.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
