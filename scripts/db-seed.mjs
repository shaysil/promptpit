// Inserts the seed world. Idempotent. Local by default; `--remote` is run only by the owner (PLAN M2.5).
// With the S3 settings in the environment (.env.local: the `-dev` bucket; .env.production.local with --remote: the
// production bucket) it also writes the seed images and inserts the six image posts and the three avatars. Without them
// it seeds the rest and says so (IM.21): it never inserts an image row whose object is missing.
import { pathToFileURL } from 'node:url'
import { loadTargetEnv, resolveSeedStorage } from './db-storage.mjs'
import { describeError } from './media-orphans.mjs'
import { resolveMigrationTarget } from './db-target.mjs'

/** One seed run on an open database. `label` and `bucket` are only for the log lines. */
export async function runSeed({ db, blobs, label, bucket, now = new Date(), log = console.log }) {
  const { seed } = await import('../api/_db/seed/index.ts')
  const mediaRows = async () => Number((await db.$client.query('select count(*) as n from media where is_seed')).rows[0].n)
  const before = await mediaRows()
  const { inserted, images, skipped = [] } = await seed(db, now, blobs ? { blobs } : {})
  log(`Seeded ${label}: ${inserted} new rows.`)
  for (const pair of skipped) log(`Skipped the seed chat of ${pair}: a real chat between them already exists.`)
  if (images) {
    const added = (await mediaRows()) - before
    log(`The seed images are in the bucket ${bucket ?? 'given'}.${added === 0 ? ' This run added no image rows.' : ` This run added ${added} image rows.`}`)
  }
  else log('No image storage is configured, so the seed has no image posts and no avatars. Set the S3 variables (npm run aws:setup -- --dev) and run npm run db:seed again to add them.')
  return { inserted, images }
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
    await runSeed({ db: handle.db, blobs, label: `${target.remote ? 'REMOTE' : 'local'} database at ${target.host}`, bucket: storage?.bucket })
  } catch (error) {
    console.error(`db:seed failed: ${describeError(error)}`)
    process.exitCode = 1
  } finally {
    await handle?.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
