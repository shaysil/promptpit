// Fails fast with a readable message when the local Postgres container isn't running (PLAN M2.3).
// `npm run check` runs this first. PP_DB_CHECK_PORT lets a test point it at a closed port.
import pg from 'pg'
import { LOCAL_DB_URL } from '../api/_lib/env.ts'

const HINT = 'start Docker: docker compose up -d db'
const url = new URL(LOCAL_DB_URL)
if (process.env.PP_DB_CHECK_PORT) url.port = process.env.PP_DB_CHECK_PORT

const client = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 3000 })
client.on('error', () => {})
try {
  await client.connect()
  await client.query('SELECT 1')
  await client.end()
} catch (error) {
  console.error(`The local database is not reachable at ${url.hostname}:${url.port} (${error?.code ?? error?.name ?? 'error'}).`)
  console.error(HINT)
  process.exit(1)
}
