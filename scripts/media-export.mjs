// `npm run media:export -- --from s3 --to db [--remote] [--dry-run] [--max-bytes N]` (PLAN IM.25; IM-spec Constraints): copies every
// stored image between the two blob stores, so the cohort can leave AWS S3 (free for 6 months) for the Neon `media_blobs` store
// (IM.24, `BLOB_STORE=db`) without losing a picture. `--from db --to s3` works the same way.
//
// Procedure: 1. export. 2. Set `BLOB_STORE=db` on Render and redeploy. 3. Export again: it copies the pictures uploaded between step 1 and
// the redeploy (they went to the bucket) and must say OK; once the switch is done, new pictures exist only in the target, which is
// allowed. 4. Only then empty the bucket (nothing here deletes from either store).
//
// What is copied: the `media/<id>` original and the `thumbs/<id>.webp` thumbnail of each `media` row that is `ready`, nothing else.
// `uploads/` is staging, a pending row has no checked object, and an object with no row (a stray, or another database's picture in the
// shared `-dev` bucket) is not ours to move; those are counted as `unowned` and left behind (`media:orphans` lists them). Each object
// goes `read` -> `put` with its bytes and type (an empty type from the source falls back to the row's `mime`, a thumbnail to
// `image/webp`). The `state` of an object is not readable from a store, so it comes from the row: attached when the row is attached,
// else unattached (the 24 h sweep of the database store then treats it like S3's lifecycle rule does).
//
// Content, not size: every source object is read and hashed (SHA-256). A target key is skipped only when its bytes hash the same
// (the database store reports that hash as its ETag; for an S3 target the script reads the object). The two stores' ETags differ (MD5
// against SHA-256), so they are never compared with each other. A present key is re-tagged `attached` when its row says so.
//
// The final check (exit code 1 on any difference) lists both stores again and compares: every source key is in the target with the
// same size and the same hash as recorded in this run; the TARGET (the store that will serve) holds the `media/<id>` of every `ready`
// row, its originals add up to `sum(media.bytes)`, and it holds the thumbnail of every row with `thumb = 'ready'`. A target object that
// the source lacks is allowed (an upload made after the switch). A row whose object is in neither store is a problem. Dry run: no
// write, no check; it reports what would be copied and re-tagged.
//
// `--max-bytes` refuses a run when `sum(media.bytes)`, or the bytes of the objects, are over it. Default: 700 MB; with `--to db` the
// default is `DB_STORE_TOTAL_CAP` (Neon free is 0.5 GB) and a larger explicit value is refused.
//
// `--remote` is for the owner only: it follows `db-target.mjs` (the unpooled Neon URL from `.env.production.local`) and the
// production bucket; a local run needs a `-dev` or `-test` bucket. Prints only keys, counts, sizes, the host and the bucket name;
// an AWS error is reduced to its name.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { eq } from 'drizzle-orm'
import { DB_STORE_TOTAL_CAP } from '../shared/rules/media.ts'
import { media } from '../api/_db/schema.ts'
import { resolveMigrationTarget } from './db-target.mjs'
import { describeError, resolveStorage } from './media-orphans.mjs'

export const DEFAULT_MAX_BYTES = 700 * 1024 * 1024
const STORES = ['s3', 'db']
const PROBLEM_LIMIT = 10
const TAG_BATCH = 500

/**
 * `--from`, `--to` (`s3` or `db`, different), `--remote`, `--dry-run`, `--max-bytes N`. Anything else is a mistake worth stopping for.
 * `--max-bytes` defaults to 700 MB, or to `DB_STORE_TOTAL_CAP` when the target is the database store, which an explicit value may not exceed.
 */
export function parseArgs(argv) {
  const out = { from: undefined, to: undefined, remote: false, dryRun: false, maxBytes: undefined }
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
  if (out.to === 'db' && out.maxBytes !== undefined && out.maxBytes > DB_STORE_TOTAL_CAP) {
    throw new Error(`--max-bytes ${out.maxBytes} is over the database store limit of ${DB_STORE_TOTAL_CAP} bytes (Neon's free plan holds 0.5 GB in all).`)
  }
  out.maxBytes ??= out.to === 'db' ? DB_STORE_TOTAL_CAP : DEFAULT_MAX_BYTES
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
const sha256 = (body) => createHash('sha256').update(body).digest('hex')

/**
 * What a store holds under `media/` and `thumbs/` that `owned` (a Map keyed by object key) names: `{ media: Map, thumbs: Map, unowned }`,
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

/** The ready rows as `owned` (every key a row can own, with its state and type) and the total the check needs. */
async function loadRows(db) {
  const rows = await db.select({ id: media.id, bytes: media.bytes, mime: media.mime, thumb: media.thumb, attachedAt: media.attachedAt }).from(media).where(eq(media.status, 'ready')).orderBy(media.id)
  const owned = new Map()
  for (const row of rows) {
    const attached = row.attachedAt !== null
    owned.set(`media/${row.id}`, { attached, mime: row.mime })
    owned.set(`thumbs/${row.id}.webp`, { attached, mime: 'image/webp' })
  }
  return { rows, owned, rowBytes: rows.reduce((total, row) => total + row.bytes, 0) }
}

/** True when the target holds `key` with exactly these bytes. A SHA-256 ETag (the database store) is compared as it is; any other store is read. */
async function targetMatches(to, key, hash, bytes) {
  const head = await to.head(key)
  if (head === null || head.bytes !== bytes) return false
  const etag = head.etag.replace(/^"|"$/g, '')
  if (/^[0-9a-f]{64}$/.test(etag)) return etag === hash
  const there = await to.read(key)
  return there !== null && sha256(there.body) === hash
}

/** The final check. Returns every problem (an empty list means the stores agree and the target serves every ready row). */
function compare({ rows, rowBytes, recorded, source, target, differing }) {
  const problems = []
  const sourceKeys = new Set([...source.media.keys(), ...source.thumbs.keys()])
  const targetSize = new Map([...target.media, ...target.thumbs])
  for (const key of sourceKeys) {
    if (!recorded.has(key)) problems.push(`${key}: it appeared in the source during the run, run again`)
    else if (!targetSize.has(key)) problems.push(`${key} is missing from the target`)
    else if (targetSize.get(key) !== recorded.get(key).bytes) problems.push(`${key} has ${targetSize.get(key)} bytes in the target, ${recorded.get(key).bytes} in the source`)
    else if (differing.has(key)) problems.push(`${key} has the same size but other bytes in the target`)
  }
  for (const row of rows) {
    const key = `media/${row.id}`
    if (!target.media.has(key)) problems.push(`${key}: the row is ready, the target has no object${sourceKeys.has(key) ? '' : ' and neither has the source'}`)
  }
  const targetBytes = mapBytes(target.media)
  if (targetBytes !== rowBytes) problems.push(`media: ${rows.length} ready rows with ${rowBytes} bytes, the target holds ${target.media.size} originals with ${targetBytes} bytes`)
  for (const row of rows) {
    const key = `thumbs/${row.id}.webp`
    if (row.thumb === 'ready' && !target.thumbs.has(key)) problems.push(`${key}: the row has a thumbnail, the target has none`)
  }
  return problems
}

/**
 * One run. `db` has the `media` rows, `from` and `to` are BlobStores. `log` takes one line. Throws when the size guard refuses.
 * Returns `{ copied, present, wouldCopy, wouldRetag, unowned, bytesCopied, ok, problems, dryRun }`; `problems` is the whole list.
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
  const recorded = new Map() // key -> { hash, bytes } of the source object as read in this run
  const retag = []
  const failures = []
  for (const [key] of [...source.media, ...source.thumbs]) {
    const { attached, mime } = owned.get(key)
    const object = await from.read(key)
    if (object === null) {
      failures.push(`${key}: it vanished from the source while it was copied`)
      continue
    }
    const hash = sha256(object.body)
    recorded.set(key, { hash, bytes: object.body.length })
    if (await targetMatches(to, key, hash, object.body.length)) {
      present += 1
      if (attached) retag.push(key)
      continue
    }
    if (dryRun) {
      wouldCopy += 1
      log(`would copy ${key} ${object.body.length}`)
      continue
    }
    await to.put(key, object.body, object.contentType || mime, attached ? 'attached' : 'unattached')
    copied += 1
    bytesCopied += object.body.length
    log(`copied ${key} ${object.body.length}`)
  }
  if (!dryRun) {
    for (let i = 0; i < retag.length; i += TAG_BATCH) await to.setStateTag(retag.slice(i, i + TAG_BATCH), 'attached')
  }
  const base = { copied, present, wouldCopy, wouldRetag: dryRun ? retag.length : 0, unowned: source.unowned, bytesCopied, dryRun }
  if (dryRun) {
    log(`Dry run: ${wouldCopy} objects would be copied, ${present} are already in the target, ${retag.length} would be re-tagged attached. Nothing was written.`)
    return { ...base, ok: true, problems: [] }
  }

  // The final check reads both stores again, not what this run remembers (apart from the source hashes).
  const after = { source: await inventory(from, owned), target: await inventory(to, owned) }
  const differing = new Set()
  for (const [key, { hash, bytes }] of recorded) {
    const there = after.target.media.has(key) || after.target.thumbs.has(key)
    if (there && !(await targetMatches(to, key, hash, bytes))) differing.add(key)
  }
  const problems = [...failures, ...compare({ rows, rowBytes, recorded, source: after.source, target: after.target, differing })]
  log(`Copied ${copied} objects (${fmt(bytesCopied)} bytes), ${present} were already in the target.`)
  if (problems.length > 0) {
    problems.slice(0, PROBLEM_LIMIT).forEach((problem) => log(`problem: ${problem}`))
    if (problems.length > PROBLEM_LIMIT) log(`and ${problems.length - PROBLEM_LIMIT} more`)
    log('Check FAILED: the target does not serve every ready row, or the two stores differ. Run again to repair, or look at the problems above.')
    return { ...base, ok: false, problems }
  }
  log(`Check OK: the target holds ${after.target.media.size} originals and ${after.target.thumbs.size} thumbnails, with the bytes of the source and of the rows.`)
  return { ...base, ok: true, problems: [] }
}

/** Opens the database and the two stores for a real run. Returns what `cli` needs, with a `close`. */
async function connect(args, env, argv) {
  const target = resolveMigrationTarget(argv, env)
  const { s3 } = resolveEnvironment(args, env)
  const [{ createDb }, { S3BlobStore }, { DbBlobStore }] = await Promise.all([
    import('../api/_db/client.ts'),
    import('../api/_lib/s3.ts'),
    import('../api/_lib/db-blob-store.ts'),
  ])
  const handle = createDb(target.url, { max: 2 })
  // The database store never signs here, so its key is a placeholder, not a secret.
  const open = (name) => (name === 's3' ? new S3BlobStore(s3) : new DbBlobStore({ db: () => handle.db, secret: 'media-export-no-signing' }))
  return {
    db: handle.db,
    from: open(args.from),
    to: open(args.to),
    close: () => handle.close(),
    banner: `${args.remote ? 'REMOTE' : 'local'} database at ${target.host}${s3 ? `, bucket ${s3.bucket}` : ''}`,
  }
}

/**
 * The command: arguments and environment in, exit code out (0 = done and the check passed, 1 = anything else). `deps.connect(args, env, argv)`
 * replaces the real database and stores in tests; it returns `{ db, from, to, close?, banner? }`.
 */
export async function cli(argv, env, { connect: open = connect, log = console.log, error = console.error } = {}) {
  let session
  try {
    const args = parseArgs(argv)
    session = await open(args, env, argv)
    log(`media:export ${args.from} -> ${args.to} on the ${session.banner ?? 'given stores'}${args.dryRun ? ' (dry run)' : ''}`)
    const result = await runExport({ db: session.db, from: session.from, to: session.to, dryRun: args.dryRun, maxBytes: args.maxBytes, log })
    return result.ok ? 0 : 1
  } catch (e) {
    error(`media:export failed: ${describeError(e)}`)
    return 1
  } finally {
    await session?.close?.()
  }
}

async function main() {
  const argv = process.argv.slice(2)
  try {
    const { remote } = parseArgs(argv)
    // The environment file of the chosen target only: a remote run never reads the local dev keys.
    const envFile = remote ? '.env.production.local' : '.env.local'
    if (remote || existsSync(envFile)) process.loadEnvFile(envFile)
  } catch (e) {
    console.error(`media:export failed: ${describeError(e)}`)
    process.exitCode = 1
    return
  }
  process.exitCode = await cli(argv, process.env)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
