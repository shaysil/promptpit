// The Message button (PLAN RC.18, RC-spec §1): friends only, secondary; opens the conversation that exists, or the unsent thread.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CHAT_ROUTES, type ConversationWire } from '@shared/chat-api.ts'
import { createHttpDataLayer } from '@/data'
import { PATHS, data, failure, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { OMAR, directWith, mountWith, resetViewport, setViewport } from '@/test/thread-test-kit'
import { MessageButton } from './MessageButton'

const DIRECT = `*${new URL(CHAT_ROUTES.direct('u2'), 'http://x').pathname}`
let friendState: { state: string }
let existing: ConversationWire | null
let seen: Seen[]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  friendState = { state: 'friends' }
  existing = null
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.friendState}`, () => data(friendState as never)),
    http.get(DIRECT, () => data(existing as never)),
  )
  seen = record()
  setViewport(390)
})
afterEach(async () => {
  server.resetHandlers()
  resetViewport()
  await initI18n('en')
})

const mount = (ui = <MessageButton userId="u2" handle="omar" name="Omar Haddad" />, path = '/start') =>
  mountWith(ui, path, '/start', (queryClient) => createHttpDataLayer({ queryClient }))

describe('MessageButton (RC-spec §1)', () => {
  it('is a neutral button named for the person, for a friend', async () => {
    mount()
    const button = await screen.findByRole('button', { name: `Message ${isolate('Omar Haddad')}` })
    expect(button).toHaveTextContent(en.chat.start.message)
    expect(button.className).not.toMatch(/\bbg-brand\b/)
  })

  it('is absent for a friend whose account is blocked (SPEC §6.12)', async () => {
    mount(<MessageButton userId="u2" handle="omar" name="Omar Haddad" blocked />)
    await waitFor(() => expect(seen.some((s) => s.path.includes('/friends/state/'))).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([['none'], ['incoming'], ['outgoing'], ['self']])('is absent when the state is %s (friends only)', async (state) => {
    friendState = { state }
    mount()
    await waitFor(() => expect(seen.some((s) => s.path.includes('/friends/state/'))).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('opens the conversation that exists, with a pushed history entry and no unsent thread', async () => {
    existing = directWith(OMAR)
    const { router } = mount()
    await userEvent.click(await screen.findByRole('button', { name: /Message/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/c1'))
    expect(router.state.historyAction).toBe('PUSH')
  })

  it('opens the unsent thread /messages/to/:handle when there is no conversation yet, and creates nothing', async () => {
    const { router } = mount()
    await userEvent.click(await screen.findByRole('button', { name: /Message/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/to/omar'))
    expect(seen.filter((s) => s.method !== 'GET')).toHaveLength(0)
  })

  it('holds the button while the lookup runs: a double click opens the thread once', async () => {
    server.use(
      http.get(DIRECT, async () => {
        await delay(150)
        return data(null)
      }),
    )
    const { router } = mount()
    const button = await screen.findByRole('button', { name: /Message/ })
    await userEvent.dblClick(button)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/to/omar'))
    expect(seen.filter((s) => s.method === 'GET' && s.path.includes('/conversations/direct'))).toHaveLength(1)
    await router.navigate(-1)
    expect(router.state.location.pathname).toBe('/start')
  })

  it('goes to the unsent thread (which finds the conversation) when the lookup fails', async () => {
    server.use(http.get(DIRECT, () => failure(500, 'server')))
    const { router } = mount()
    await userEvent.click(await screen.findByRole('button', { name: /Message/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/to/omar'))
  })

  it('reads the handle and name from the person when only the id is given', async () => {
    server.use(http.get(`*${PATHS.user}`, () => data(OMAR as never)))
    const { router } = mount(<MessageButton userId="u2" />)
    await userEvent.click(await screen.findByRole('button', { name: `Message ${isolate('Omar Haddad')}` }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/to/omar'))
  })

  it('has its Hebrew label', async () => {
    await initI18n('he')
    mount()
    const button = await screen.findByRole('button', { name: he.chat.start.messageTo.replace('{{name}}', isolate('Omar Haddad')) })
    expect(within(button).getByText(he.chat.start.message)).toBeInTheDocument()
  })
})
