// Shared by the thread's tests (PLAN RC.15): people, wire messages, a viewport width and a mount that gives a component the data layer,
// a router and the theme. Not imported by the app.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import type { ConversationWire, MemberWire, MessageWire } from '@shared/chat-api.ts'
import { ToasterHost } from '@/components/ToasterHost'
import { DataProvider, type DataLayer } from '@/data'
import { OTHER } from '@/data/http/test-server'
import type { User } from '@/data/types'
import { ThemeProvider } from '@/design/theme'

export const person = (id: string, handle: string, displayName: string, extra: Partial<User> = {}): User => ({ ...OTHER, id, handle, displayName, ...extra })
export const ME_USER = person('me', 'maya', 'Maya')
export const OMAR = person('u2', 'omar', 'Omar Haddad')
export const YAEL = person('u3', 'yael', 'יעל כהן', { locale: 'he' })
export const PRIYA = person('u4', 'priya', 'Priya Natarajan')

export const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()

let counter = 0
/** A wire message; ids sort in the order made (the first is `m001`). */
export function wireMessage(extra: Partial<MessageWire> & { id?: string } = {}): MessageWire {
  const id = extra.id ?? `m${String(++counter).padStart(3, '0')}`
  return { id, conversationId: 'c1', authorId: 'u2', clientId: id, body: `text ${id}`, images: [], createdAt: minutesAgo(30), ...extra }
}

export const member = (user: User, extra: Partial<MemberWire> = {}): MemberWire => ({ userId: user.id, user, role: 'member', active: true, blocked: false, ...extra })

export function directWith(other: User, extra: Partial<ConversationWire> = {}): ConversationWire {
  return {
    id: 'c1',
    kind: 'direct',
    other,
    avatars: [other],
    preview: { key: 'chat.preview.text', text: 'hi' },
    unread: 0,
    muted: false,
    members: [member(ME_USER, { role: 'owner' }), member(other)],
    myRole: 'member',
    ...extra,
  }
}

export function groupOf(name: string, others: User[], extra: Partial<ConversationWire> = {}): ConversationWire {
  return {
    id: 'c1',
    kind: 'group',
    name,
    avatars: others.slice(0, 2),
    preview: { key: 'chat.preview.text', text: 'hi' },
    unread: 0,
    muted: false,
    members: [member(ME_USER, { role: 'owner' }), ...others.map((o) => member(o))],
    myRole: 'owner',
    ...extra,
  }
}

const original = window.matchMedia
/** Sets the viewport width the breakpoint hooks see; `reduced` turns on "prefers reduced motion". */
export function setViewport(px: number, { reduced = false }: { reduced?: boolean } = {}) {
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query)
    const matches = query.includes('prefers-reduced-motion') ? reduced : min ? px >= Number(min[1]) : false
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} }
  }) as unknown as typeof window.matchMedia
}
export function resetViewport() {
  window.matchMedia = original
}

/** Renders `ui` as the page of `path` (and every other path as "elsewhere"), inside the data layer and the theme. */
export function mountWith(ui: ReactNode, path: string, route: string, makeLayer: (queryClient: QueryClient) => DataLayer) {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      { path: route, element: ui },
      { path: '*', element: <p>elsewhere</p> },
    ],
    { initialEntries: [path] },
  )
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={makeLayer(queryClient)}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <ToasterHost />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { queryClient, router, ...utils }
}
