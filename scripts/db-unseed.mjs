// Removes the seed world, leaving real people's own rows. Local by default; `--remote` is run only by the owner.
// With the S3 settings in the environment it also deletes the seed images' objects, after the rows (IM.21). Without
// them the objects stay and `npm run media:orphans -- --delete` removes them later; the log says how many images.
import { pathToFileURL } from 'node:url'
import { ORPHANS_COMMAND, ORPHANS_COMMAND_REMOTE } from '../api/_db/unseed.ts'
import { loadTargetEnv, resolveSeedStorage } from './db-storage.mjs'
import { describeError } from './media-orphans.mjs'
import { resolveMigrationTarget } from './db-target.mjs'

/** One unseed run on an open database. `label` and `bucket` are only for the log lines. */
export async function runUnseed({ db, blobs, label, remote = false, log = console.log }) {
  const { unseed } = await import('../api/_db/unseed.ts')
  const result = await unseed(db, blobs, remote)
  log(`Unseeded ${label}: ${result.deleted} rows deleted.`)
  if (result.media > 0 && blobs) log(`The objects of ${result.media} images were deleted from the bucket.`)
  if (result.objectsLeft > 0) log(`The objects of ${result.objectsLeft} images were left in the bucket (no S3 settings here). Set them and run ${remote ? ORPHANS_COMMAND_REMOTE : ORPHANS_COMMAND}.`)
  return result
}

async function main() {
  let handle
  try {
    const argv = process.argv.slice(2)
    loadTargetEnv(argv)
    const target = resolveMigrationTarget(argv, process.env)
    const storage = resolveSeedStorage(argv, process.env)
    const [{ createDb }, { S3BlobStore }] = await Promise.all([import('../api/_db/client.ts'), import('../api/_lib/s3.ts')])
    handle = createDb(target.url, { max: 1 })
    const blobs = storage ? new S3BlobStore(storage) : undefined
    await runUnseed({ db: handle.db, blobs, remote: target.remote, label: `${target.remote ? 'REMOTE' : 'local'} database at ${target.host}` })
  } catch (error) {
    console.error(`db:unseed failed: ${describeError(error)}`)
    process.exitCode = 1
  } finally {
    await handle?.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
