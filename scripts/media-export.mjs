// `npm run media:export -- --from s3 --to db [--remote] [--dry-run] [--max-bytes N]` (PLAN IM.25; IM-spec Constraints): copies every
// stored image between the two blob stores, so the cohort can leave AWS S3 (free for 6 months) for the Neon `media_blobs` store
// (IM.24, `BLOB_STORE=db`) without losing a picture. `--from db --to s3` works the same way. After the export: set
// `BLOB_STORE=db` on Render, then empty the bucket (nothing here deletes from either store).
//
// What is copied: the `media/<id>` original and the `thumbs/<id>.webp` thumbnail of each `media` row that is `ready`, nothing else.
// `uploads/` is staging, a pending row has no checked object, and an object with no row (a stray, or another database's picture in the
// shared `-dev` bucket) is not ours to move; those are counted as `unowned` and left behind (`media:orphans` lists them). Each object
// goes `read` -> `put` with its bytes and type. The `state` of an object is not readable from a store, so it comes from the row: attached
// when the row is attached, else unattached (the 24 h sweep of the database store then treats it like S3's lifecycle rule does).
//
// Resumable: a key the target already holds with the same size is skipped (it is only re-tagged `attached` when the row says so).
// Sizes are compared, not ETags: S3 gives an MD5 and the database store a SHA-256.
//
// The final check lists both stores again and fails (exit code 1) on any difference: the same keys and sizes in both; the originals
// equal the `ready` rows in count and in `sum(bytes)`; every row with a ready thumbnail has one. Dry run: no write, no check.
// `--max-bytes` (default 700 MB) refuses a run when `sum(media.bytes)`, or the bytes of the objects to copy, are over it.
//
// `--remote` is for the owner only: it follows `db-target.mjs` (the unpooled Neon URL from `.env.production.local`) and the
// production bucket; a local run needs a `-dev` or `-test` bucket. Prints only keys, counts, sizes, the host and the bucket name;
// an AWS error is reduced to its name.
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { eq } from 'drizzle-orm'
import { media } from '../api/_db/schema.ts'
import { resolveMigrationTarget } from './db-target.mjs'
import { describeError, resolveStorage } from './media-orphans.mjs'

export const DEFAULT_MAX_BYTES = 700 * 1024 * 1024
const STORES = ['s3', 'db']
const PROBLEM_LIMIT = 10
const TAG_BATCH = 500

/** `--from`, `--to` (`s3` or `db`, different), `--remote`, `--dry-run`, `--max-bytes N`. Anything else is a mistake worth stopping for. */
export function parseArgs(argv) {
  const out = { from: undefined, to: undefined, remote: false, dryRun: false, maxBytes: DEFAULT_MAX_BYTES }
  const valueOf = (arg, name, next) => (arg === name ? { value: next, used: 1 } : arg.startsWith(`${name}=`) ? { value: arg.slice(name.length + 1), used: 0 } : null)
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--remote') out.remote = true
    else if (arg === '--dry-run') out.dryRun = true
    else {
      const hit = ['--from', '--to', '--max-bytes'].map((name) => [name, valueOf(arg, name, argv[i + 1])]).find(([, v]) => v !== null)
      if (!hit) throw new Error(`Unknown argument ${arg}. Use --from s3 --to db, and optionally --remote, --dry-run, --max-bytes N.`)
      const [name, { value, used }] = hit
      i += used
      if (value === undefined) throw new Error(`${name} needs a value.`)
      if (name === '--max-bytes') {
        if (!/^\d{1,15}$/.test(value) || Number(value) < 1) throw new Error('--max-bytes must be a whole number of bytes, 1 or more.')
        out.maxBytes = Number(value)
      } else out[name.slice(2)] = value
    }
  }
  if (out.from === undefined) throw new Error(`--from is required: ${STORES.join(' or ')}.`)
  if (out.to === undefined) throw new Error(`--to is required: ${STORES.join(' or ')}.`)
  for (const [name, value] of [['--from', out.from], ['--to', out.to]]) {
    if (!STORES.includes(value)) throw new Error(`${name} must be ${STORES.join(' or ')}.`)
  }
  if (out.from === out.to) throw new Error('--from and --to must be different stores.')
  return out
}

/**
 * The S3 settings, when S3 is one of the two stores, with the `media:orphans` rules (a `-dev` or `-test` bucket locally, the
 * production bucket with `--remote`). `BLOB_STORE` is ignored: `--from` and `--to` name the stores. Messages name a variable, never a value.
 */
export function resolveEnvironment(args, env) {
  const usesS3 = args.from === 's3' || args.to === 's3'
  if (!usesS3) return { s3: null }
  return { s3: resolveStorage(args.remote ? ['--remote'] : [], { ...env, BLOB_STORE: undefined }) }
}

async function listPrefix(store, prefix) {
  const items = []
  let cursor
  do {
    const page = await store.list(prefix, cursor)
    items.push(...page.items)
    cursor = page.next
  } while (cursor !== undefined)
  return items
}

const mapBytes = (map) => [...map.values()].reduce((total, n) => total + n, 0)
const fmt = (n) => n.toLocaleString('en-US')

/**
 * What a store holds under `media/` and `thumbs/` that `owned` (a Map: key -> { attached }) names: `{ media: Map, thumbs: Map, unowned }`,
 * each Map key -> bytes. `unowned` counts the listed objects that no ready row owns.
 */
async function inventory(store, owned) {
  const result = { media: new Map(), thumbs: new Map(), unowned: 0 }
  for (const [prefix, bucket] of [['media/', result.media], ['thumbs/', result.thumbs]]) {
    for (const item of await listPrefix(store, prefix)) {
      if (owned.has(item.key)) bucket.set(item.key, item.bytes)
      else result.unowned += 1
    }
  }
  return result
}

/** The ready rows as `owned` (every key a row can own, with the state its object must have) and the totals the check needs. */
async function loadRows(db) {
  const rows = await db.select({ id: media.id, bytes: media.bytes, thumb: media.thumb, attachedAt: media.attachedAt }).from(media).where(eq(media.status, 'ready')).orderBy(media.id)
  const owned = new Map()
  for (const row of rows) {
    const attached = row.attachedAt !== null
    owned.set(`media/${row.id}`, { attached, bytes: row.bytes })
    owned.set(`thumbs/${row.id}.webp`, { attached, bytes: null })
  }
  return { rows, owned, rowBytes: rows.reduce((total, row) => total + row.bytes, 0) }
}

/** Both stores against each other and against the rows. Returns the problems (an empty list means they agree). */
function compare({ rows, rowBytes, source, target }) {
  const problems = []
  const add = (text) => problems.length < PROBLEM_LIMIT && problems.push(text)
  const unlisted = []
  for (const [name, a, b] of [['media', source.media, target.media], ['thumbs', source.thumbs, target.thumbs]]) {
    for (const [key, bytes] of a) {
      if (!b.has(key)) unlisted.push(`${key} is missing from the target`)
      else if (b.get(key) !== bytes) unlisted.push(`${key} has ${b.get(key)} bytes in the target, ${bytes} in the source`)
    }
    for (const key of b.keys()) if (!a.has(key)) unlisted.push(`${key} is in the target but not in the source`)
    if (a.size !== b.size || mapBytes(a) !== mapBytes(b)) {
      add(`${name}: the source has ${a.size} objects, the target ${b.size}, or their bytes differ`)
    }
  }
  unlisted.forEach(add)
  const sourceBytes = mapBytes(source.media)
  if (source.media.size !== rows.length || sourceBytes !== rowBytes) {
    add(`media: ${rows.length} ready rows with ${rowBytes} bytes, the source holds ${source.media.size} originals with ${sourceBytes} bytes`)
  }
  for (const row of rows) {
    if (row.thumb === 'ready' && !source.thumbs.has(`thumbs/${row.id}.webp`)) add(`thumbs/${row.id}.webp: the row has a thumbnail, the source has none`)
  }
  for (const row of rows) if (!source.media.has(`media/${row.id}`)) add(`media/${row.id}: the row is ready, the source has no object`)
  return problems
}

/**
 * One run. `db` has the `media` rows, `from` and `to` are BlobStores. `log` takes one line. Throws when the size guard refuses.
 * Returns `{ copied, present, wouldCopy, unowned, bytesCopied, ok, problems, dryRun }`.
 */
export async function runExport({ db, from, to, dryRun = false, maxBytes = DEFAULT_MAX_BYTES, log = console.log }) {
  const { rows, owned, rowBytes } = await loadRows(db)
  const source = await inventory(from, owned)
  const objectBytes = mapBytes(source.media) + mapBytes(source.thumbs)
  const total = Math.max(rowBytes, objectBytes)
  log(`${rows.length} ready rows (sum of bytes ${fmt(rowBytes)}), ${source.media.size} originals and ${source.thumbs.size} thumbnails in the source (${fmt(objectBytes)} bytes), ${source.unowned} objects with no ready row are left alone.`)
  if (total > maxBytes) {
    throw new Error(`Refused: ${fmt(total)} bytes are over --max-bytes ${fmt(maxBytes)}. Nothing was copied. Raise --max-bytes only if the target has room.`)
  }

  let copied = 0
  let present = 0
  let wouldCopy = 0
  let bytesCopied = 0
  const retag = []
  const failures = []
  for (const [key, bytes] of [...source.media, ...source.thumbs]) {
    const { attached } = owned.get(key)
    const state = attached ? 'attached' : 'unattached'
    const there = await to.head(key)
    if (there !== null && there.bytes === bytes) {
      present += 1
      if (attached) retag.push(key)
      continue
    }
    if (dryRun) {
      wouldCopy += 1
      log(`would copy ${key} ${bytes}`)
      continue
    }
    const object = await from.read(key)
    if (object === null) {
      failures.push(`${key}: it vanished from the source while it was copied`)
      continue
    }
    await to.put(key, object.body, object.contentType, state)
    copied += 1
    bytesCopied += object.body.length
    log(`copied ${key} ${object.body.length}`)
  }
  if (!dryRun) {
    for (let i = 0; i < retag.length; i += TAG_BATCH) await to.setStateTag(retag.slice(i, i + TAG_BATCH), 'attached')
  }
  const base = { copied, present, wouldCopy, unowned: source.unowned, bytesCopied, dryRun }
  if (dryRun) {
    log(`Dry run: ${wouldCopy} objects would be copied, ${present} are already in the target. Nothing was written.`)
    return { ...base, ok: true, problems: [] }
  }

  // The final check reads both stores again, not what this run remembers.
  const after = { source: await inventory(from, owned), target: await inventory(to, owned) }
  const problems = [...failures, ...compare({ rows, rowBytes, source: after.source, target: after.target })].slice(0, PROBLEM_LIMIT)
  log(`Copied ${copied} objects (${fmt(bytesCopied)} bytes), ${present} were already in the target.`)
  if (problems.length > 0) {
    problems.forEach((problem) => log(`problem: ${problem}`))
    log('Check FAILED: the two stores differ. Run again to repair, or look at the problems above.')
    return { ...base, ok: false, problems }
  }
  log(`Check OK: ${after.target.media.size} originals and ${after.target.thumbs.size} thumbnails, the same keys and bytes in both stores and the rows.`)
  return { ...base, ok: true, problems: [] }
}

async function main() {
  const handles = []
  try {
    const argv = process.argv.slice(2)
    const args = parseArgs(argv)
    // The environment file of the chosen target only: a remote run never reads the local dev keys.
    const envFile = args.remote ? '.env.production.local' : '.env.local'
    if (args.remote || existsSync(envFile)) process.loadEnvFile(envFile)
    const target = resolveMigrationTarget(argv, process.env)
    const { s3 } = resolveEnvironment(args, process.env)
    const [{ createDb }, { S3BlobStore }, { DbBlobStore }] = await Promise.all([
      import('../api/_db/client.ts'),
      import('../api/_lib/s3.ts'),
      import('../api/_lib/db-blob-store.ts'),
    ])
    const handle = createDb(target.url, { max: 2 })
    handles.push(handle)
    // The database store never signs here, so its key is a placeholder, not a secret.
    const open = (name) => (name === 's3' ? new S3BlobStore(s3) : new DbBlobStore({ db: () => handle.db, secret: 'media-export-no-signing' }))
    console.log(`media:export ${args.from} -> ${args.to} on the ${args.remote ? 'REMOTE' : 'local'} database at ${target.host}${s3 ? `, bucket ${s3.bucket}` : ''}${args.dryRun ? ' (dry run)' : ''}`)
    const result = await runExport({ db: handle.db, from: open(args.from), to: open(args.to), dryRun: args.dryRun, maxBytes: args.maxBytes })
    if (!result.ok) process.exitCode = 1
  } catch (error) {
    console.error(`media:export failed: ${describeError(error)}`)
    process.exitCode = 1
  } finally {
    for (const handle of handles) await handle.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
