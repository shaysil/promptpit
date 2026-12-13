// The mention input where it is used (PLAN IM.19): the comment field and the caption field. A mention counts as its `@handle`
// (IM-spec §4), Enter picks before it sends, and what is sent is the stored text with `<@ID>` tokens.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { useState } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createHttpDataLayer, DataProvider, type User } from '@/data'
import { PATHS, ME, data, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { CommentComposer } from '@/features/engagement/CommentComposer'
import { CaptionField } from '@/features/composer/fields/CaptionField'
import { fieldErrors } from '@/features/composer/validate'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'

const id = (n: number) => `01J00000000000000000000${String(n).padStart(3, '0')}`
const person = (n: number, handle: string, displayName: string): User => ({ ...ME, id: id(n), handle, displayName })
const OMAR = person(1, 'omar', 'Omar Haddad')
const LONG = person(2, 'a-very-long-handle', 'Long Handle')
const TOKEN = (n: number) => `<@${id(n)}>`

let seen: Seen[]
let queryClient: QueryClient

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  seen = record()
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.users}`, () => data([OMAR, LONG] as never)),
    http.get(`*${PATHS.userFriends}`, () => data([] as never)),
    http.get(`*${PATHS.postComments}`, () => data([] as never)),
    http.post(`*${PATHS.postComments}`, async ({ request }) => data({ id: 'c1', postId: 'p1', authorId: 'me', body: ((await request.json()) as { body: string }).body, createdAt: '2026-01-03T00:00:00.000Z' } as never, 201)),
  )
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  window.matchMedia = original
})

const original = window.matchMedia
/** From 640 px up: Enter sends. */
const wide = () => {
  window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as never
}

function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => (queryClient = new QueryClient()))
  return (
    <QueryClientProvider client={client}>
      <DataProvider layer={createHttpDataLayer({ queryClient: client })}>{children}</DataProvider>
    </QueryClientProvider>
  )
}
async function peopleLoaded() {
  await waitFor(() => {
    expect(seen.some((r) => r.path === PATHS.users)).toBe(true)
    expect(queryClient.isFetching()).toBe(0)
  })
}
const posted = () => seen.filter((r) => r.method === 'POST' && r.path.endsWith('/comments')).map((r) => (r.body as { body: string }).body)

function Comment({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial)
  return <CommentComposer postId="p1" value={value} onChange={setValue} />
}

describe('the comment field', () => {
  it('has the combobox role and the comment name', async () => {
    render(<Providers><Comment /></Providers>)
    const box = screen.getByRole('combobox', { name: en.comments.field })
    // Empty, it takes the page's direction (SPEC §9); with text it is automatic.
    await userEvent.type(box, 'שלום')
    expect(box).toHaveAttribute('dir', 'auto')
  })

  it('Enter picks the person first and does not send; the next Enter sends the stored text', async () => {
    wide()
    render(<Providers><Comment /></Providers>)
    await peopleLoaded()
    const box = screen.getByRole('combobox', { name: en.comments.field })
    await userEvent.type(box, 'thanks @om')
    await screen.findByRole('listbox')
    await userEvent.keyboard('{Enter}')
    expect(posted()).toEqual([])
    expect(box).toHaveValue('thanks @omar ')
    await userEvent.type(box, 'so much{Enter}')
    await waitFor(() => expect(posted()).toEqual([`thanks ${TOKEN(1)} so much`]))
    await waitFor(() => expect(box).toHaveValue(''))
  })

  it('counts a mention as its @handle: the counter and the limit', async () => {
    // 1,790 characters, a space and a mention of @a-very-long-handle (19): 1,810 shown, but 1,819 stored.
    const text = `${'a'.repeat(1790)} ${TOKEN(2)}`
    render(<Providers><Comment initial={text} /></Providers>)
    await peopleLoaded()
    expect(await screen.findByText('1810 / 2000')).toBeInTheDocument()
    // At the limit as shown (not as stored: the stored text is 9 characters longer).
    expect(screen.getByRole('button', { name: en.comments.send })).toBeEnabled()
  })

  it('refuses a comment that is over the limit as shown, even though it is short as stored', async () => {
    // 1,985 + space + @omar (5) = 1,991 shown. With the long handle: 1,985 + 1 + 19 = 2,005 > 2,000, stored 2,014.
    render(<Providers><Comment initial={`${'a'.repeat(1985)} ${TOKEN(2)}`} /></Providers>)
    await peopleLoaded()
    await screen.findByText('2005 / 2000')
    expect(screen.getByRole('button', { name: en.comments.send })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: en.comments.field })).toHaveAttribute('aria-invalid', 'true')
  })
})

describe('the caption field', () => {
  function Caption({ initial }: { initial: string }) {
    const [value, setValue] = useState(initial)
    return <CaptionField type="text" value={value} onChange={setValue} onBlur={() => {}} />
  }

  it('counts a 5,000-character caption with @handle, not the token', async () => {
    // 4,980 + space + @omar = 4,986 shown; the token form is 28 characters, so stored it is 5,009.
    render(<Providers><Caption initial={`${'a'.repeat(4980)} ${TOKEN(1)}`} /></Providers>)
    await peopleLoaded()
    expect(await screen.findByText('4986 / 5000')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: en.composer.caption.text })).not.toHaveAttribute('aria-invalid')
  })

  it('shows the picker in the caption', async () => {
    render(<Providers><Caption initial="" /></Providers>)
    await peopleLoaded()
    await userEvent.type(screen.getByRole('combobox', { name: en.composer.caption.text }), 'with @om')
    expect(await screen.findByRole('option', { name: /Omar Haddad/ })).toBeInTheDocument()
  })
})

describe('the composer rule for a caption length', () => {
  const state = (caption: string) => ({ type: 'text' as const, caption, fields: {}, images: [] })
  const handleOf = (userId: string) => (userId === id(2) ? 'a-very-long-handle' : userId === id(1) ? 'omar' : undefined)

  it('measures a mention as its handle when handles are known', () => {
    const caption = `${'a'.repeat(4985)} ${TOKEN(2)}`
    expect(fieldErrors(state(caption), {}, { handleOf })).toEqual({ caption: 'composer.error.tooLong' })
    expect(fieldErrors(state(`${'a'.repeat(4985)} ${TOKEN(1)}`), {}, { handleOf })).toEqual({})
  })

  it('assumes the shortest handle when they are not known, so nothing is refused wrongly', () => {
    expect(fieldErrors(state(`${'a'.repeat(4985)} ${TOKEN(2)}`))).toEqual({})
    expect(fieldErrors(state(`${'a'.repeat(4997)} ${TOKEN(2)}`))).toEqual({ caption: 'composer.error.tooLong' })
  })
})
