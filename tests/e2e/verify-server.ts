// A server already listening on the e2e port is reused as it is, so before any account is made through it: is it on
// the e2e database? A session planted there is known only to a server using that database (and the e2e secret). Any
// other server answers 401 and writes nothing.
import { createHmac, randomUUID } from 'node:crypto'
import pg from 'pg'
import { E2E_ENV } from './env.ts'

export async function verifyServerDatabase(baseURL: string): Promise<void> {
  const db = new pg.Client({ connectionString: E2E_ENV.DATABASE_URL })
  await db.connect()
  const id = `probe-${randomUUID()}`
  const token = randomUUID()
  try {
    await db.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [id, 'E2E Probe', `${id}@e2e.test`])
    await db.query(
      `INSERT INTO session (id, token, user_id, expires_at, updated_at) VALUES ($1, $2, $3, now() + interval '1 hour', now())`,
      [id, token, id],
    )
    // Better Auth's signed cookie: the token, a dot, its HMAC.
    const signature = createHmac('sha256', E2E_ENV.BETTER_AUTH_SECRET!).update(token).digest('base64')
    const response = await fetch(new URL('/api/data/me', baseURL), {
      headers: { cookie: `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}` },
    })
    if (response.status !== 200) {
      throw new Error(
        `The server at ${baseURL} is not using the e2e database and settings of .env.e2e (it answered ${response.status}). Stop it and run again.`,
      )
    }
  } finally {
    // Takes the session and the profile the request created with it.
    await db.query('DELETE FROM "user" WHERE id = $1', [id])
    await db.end()
  }
}
