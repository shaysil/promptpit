// A small cast of signed-in people for route tests (PLAN M2.8): real accounts through Better Auth, real session cookies.
// Sign-up hashes a password (scrypt, up to a second), so a file signs its cast up once in `beforeAll` and clears only the
// content between tests with `clearContent`.
import { friendRequests, friendships, mentions, notifications, posts, alertPrefs } from '../_db/schema.ts'
import type { Db } from '../_db/client.ts'
import { cookieOf, type Call, type TestApp } from './request.ts'

export interface Person {
  id: string
  name: string
  email: string
  cookie: string
}

/** Signs up `names` (unique emails; the one with `admin` in `adminIndex` gets the ADMIN_EMAILS address). */
export async function signUpCast(app: TestApp, names: string[], adminIndex = 0): Promise<Person[]> {
  const people: Person[] = []
  for (const [i, name] of names.entries()) {
    const email = i === adminIndex ? 'owner@x.io' : `${name.toLowerCase().replaceAll(' ', '.')}@x.io`
    const call = { ip: `10.0.0.${i + 1}` }
    // The admin's address has to be verified (SEC.1), as it would be after a GitHub or Google sign-in.
    const res = i === adminIndex ? await app.signUpVerified({ name, email }, call) : await app.signUp({ name, email }, call)
    if (res.status !== 200) throw new Error(`sign-up of ${name} failed: ${res.status}`)
    const { user } = (await res.json()) as { user: { id: string } }
    people.push({ id: user.id, name, email, cookie: cookieOf(res) })
  }
  return people
}

/** A second session (another device) for `person`. */
export async function signInAgain(app: TestApp, person: Person): Promise<string> {
  const res = await app.signIn(person.email, 'longenough', { ip: '10.0.1.1' })
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status}`)
  return cookieOf(res)
}

/** Everything the content tests create, but not the people: posts (and their comments, likes, alerts), the rest of the alerts, friendships, requests, and every alert preference back to on. */
export async function clearContent(db: Db): Promise<void> {
  await db.delete(posts)
  await db.delete(mentions)
  await db.delete(notifications)
  await db.delete(friendRequests)
  await db.delete(friendships)
  await db.update(alertPrefs).set({ like: true, comment: true, friendRequest: true, friendAccept: true, friendPost: true, mention: true })
}

export interface Reply<T = unknown> {
  status: number
  data: T
  error?: { code: string; message: string; reason?: string }
  text: string
}

/** Calls the data router and parses the `{ data }` / `{ error }` envelope. */
export function client(app: TestApp, cookie?: string) {
  return async function call<T = unknown>(method: string, path: string, body?: unknown, extra: Call = {}): Promise<Reply<T>> {
    const res = await app.dataFetch(path, {
      method,
      ...(cookie ? { cookie } : {}),
      ...(body !== undefined ? { body } : {}),
      ...extra,
    })
    const text = await res.text()
    const parsed = text ? (JSON.parse(text) as { data?: T; error?: Reply['error'] }) : {}
    return { status: res.status, data: parsed.data as T, ...(parsed.error ? { error: parsed.error } : {}), text }
  }
}
