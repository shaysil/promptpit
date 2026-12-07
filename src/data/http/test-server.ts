// msw for data-layer tests: a server that records every request, and fixtures in the wire shapes of shared/data-api.ts.
import { HttpResponse, http, type JsonBodyType } from 'msw'
import { setupServer } from 'msw/node'
import type { Comment, Post, User } from '@shared/domain/types.ts'

export const server = setupServer()

export interface Seen {
  method: string
  /** Path and query, as sent. */
  path: string
  body: unknown
}

export const ME: User = { id: 'me', handle: 'maya', displayName: 'Maya', role: 'member', locale: 'en', createdAt: '2026-01-01T00:00:00.000Z' }
export const OTHER: User = { ...ME, id: 'u2', handle: 'omar', displayName: 'Omar' }
export const INFO = { user: ME, email: 'maya@example.test', onboarded: true }
export const post = (id: string, extra: Partial<Post> = {}): Post =>
  ({
    id,
    authorId: 'me',
    type: 'text',
    caption: id,
    createdAt: '2026-01-02T00:00:00.000Z',
    likeCount: 0,
    commentCount: 0,
    ...extra,
  }) as Post
export const COMMENT: Comment = { id: 'c1', postId: 'p1', authorId: 'me', body: 'Nice', createdAt: '2026-01-03T00:00:00.000Z' }
export const page = (items: Post[], extra: Record<string, unknown> = {}) => ({
  items,
  hasMore: false,
  nextCursor: null,
  likedIds: [],
  latestComments: {},
  latestLiker: {},
  ...extra,
})

export const data = (value: JsonBodyType, status = 200) => HttpResponse.json({ data: value }, { status })
export const empty = () => new HttpResponse(null, { status: 204 })
export const failure = (status: number, code: string, reason?: string) =>
  HttpResponse.json({ error: { code, message: code, ...(reason ? { reason } : {}) } }, { status })

/** The signed-in session (get-session and /me), put behind whatever a test adds. */
export const sessionHandlers = () => [
  http.get('*/api/auth/get-session', () => HttpResponse.json({ user: { id: 'me' }, session: { expiresAt: null } })),
  http.get('*/api/data/me', () => data(INFO as unknown as JsonBodyType)),
]

/** Records every request the server receives. Returns the live list. */
export function record(): Seen[] {
  const seen: Seen[] = []
  server.events.on('request:start', async ({ request }) => {
    const url = new URL(request.url)
    const entry: Seen = { method: request.method, path: url.pathname + url.search, body: undefined }
    seen.push(entry)
    const text = await request.clone().text()
    if (text) entry.body = JSON.parse(text)
  })
  return seen
}
