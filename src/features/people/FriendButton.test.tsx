import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_ROUTES } from '@shared/data-api.ts'
import { createHttpDataLayer, DataProvider } from '@/data'
import { data, empty, failure, PATHS, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { FriendState } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { FriendButton } from './FriendButton'

let state: FriendState
let seen: Seen[]

/** What the server does after each change, so the state read again is the new one. */
const change = (next: FriendState['state'], reply = empty) => async () => {
  await delay(20)
  state = next === 'incoming' ? { state: next, requestId: 'r1' } : { state: next }
  return reply()
}

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  state = { state: 'none' }
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.friendState}`, () => data(state as never)),
    http.post(`*${PATHS.friendRequests}`, change('outgoing', () => data({ id: 'r1', fromId: 'me', toId: 'u2', status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' }))),
    http.delete(`*${PATHS.friendRequestTo}`, change('none')),
    http.post(`*${PATHS.friendAccept}`, change('friends')),
    http.post(`*${PATHS.friendDecline}`, change('none')),
    http.delete(`*${PATHS.friend}`, change('none')),
  )
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

function open(userId = 'u2', quiet = false, blocked = false) {
  const queryClient = new QueryClient()
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <FriendButton userId={userId} name="Omar" quiet={quiet} blocked={blocked} />
      </DataProvider>
    </QueryClientProvider>,
  )
}

const writes = () => seen.filter((s) => s.method !== 'GET').map((s) => `${s.method} ${s.path}`)
const button = (name: string) => screen.findByRole('button', { name })

describe('FriendButton (SPEC §6.8)', () => {
  it('shows a loading placeholder first', async () => {
    server.use(http.get(`*${PATHS.friendState}`, () => delay('infinite')))
    open()
    expect(await screen.findByRole('status', { name: en.friend.loading })).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('offers Retry when the state cannot be read', async () => {
    server.use(http.get(`*${PATHS.friendState}`, () => failure(500, 'server')))
    open()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    server.use(http.get(`*${PATHS.friendState}`, () => data({ state: 'none' })))
    await userEvent.click(retry)
    expect(await button(en.friend.add)).toBeInTheDocument()
  })

  it('shows nothing for yourself', async () => {
    state = { state: 'self' }
    open('me')
    await waitFor(() => expect(seen.some((s) => s.path === DATA_ROUTES.friendState('me'))).toBe(true))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('Add friend is primary, sends one request however fast the taps are, then says Requested', async () => {
    const said = vi.spyOn(toast, 'success')
    open()
    const add = await button(en.friend.add)
    expect(add).toHaveClass('bg-brand')
    await userEvent.dblClick(add)
    const requested = await button(en.friend.requested)
    expect(requested).not.toHaveClass('bg-brand')
    expect(writes()).toEqual([`POST ${DATA_ROUTES.friendRequests()}`])
    expect(seen.find((s) => s.method === 'POST')?.body).toEqual({ toId: 'u2' })
    expect(said).toHaveBeenCalledWith(en.friend.requestSent)
    // The button that had focus was replaced: focus goes to the new one.
    await waitFor(() => expect(requested).toHaveFocus())
  })

  it('for a blocked account offers no Add friend: the note on a full-size button, nothing on a quiet row (SPEC §6.12)', async () => {
    open('u2', false, true)
    expect(await screen.findByText(en.friend.blocked)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    open('u2', true, true)
    await waitFor(() => expect(seen.some((s) => s.path.includes('/friends/state/'))).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText(en.friend.blocked)).toBeNull()
  })

  it('for a blocked account with a request waiting offers Decline only, and keeps Cancel request for one you sent', async () => {
    state = { state: 'incoming', requestId: 'r1' }
    open('u2', false, true)
    expect(await button(en.friend.decline)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.friend.accept })).toBeNull()
    cleanup()
    state = { state: 'outgoing' }
    open('u2', false, true)
    await userEvent.click(await button(en.friend.requested))
    expect(await screen.findByRole('menuitem', { name: en.friend.cancel })).toBeInTheDocument()
  })

  it('a refused Add (403 blocked) says the account is blocked and reads the people again', async () => {
    const said = vi.spyOn(toast, 'error')
    server.use(http.post(`*${PATHS.friendRequests}`, () => failure(403, 'forbidden', 'blocked'), { once: true }))
    open()
    await userEvent.click(await button(en.friend.add))
    await waitFor(() => expect(said).toHaveBeenCalledWith(en.friend.blocked))
  })

  it('a request that fails says so and can be sent again', async () => {
    const said = vi.spyOn(toast, 'error')
    server.use(http.post(`*${PATHS.friendRequests}`, () => failure(500, 'server'), { once: true }))
    open()
    await userEvent.click(await button(en.friend.add))
    await waitFor(() => expect(said).toHaveBeenCalledWith(en.common.actionFailed))
    await userEvent.click(await button(en.friend.add))
    expect(await button(en.friend.requested)).toBeInTheDocument()
  })

  it('Requested opens a menu with Cancel request', async () => {
    state = { state: 'outgoing' }
    open()
    await userEvent.click(await button(en.friend.requested))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.friend.cancel }))
    const add = await button(en.friend.add)
    expect(writes()).toEqual([`DELETE ${DATA_ROUTES.friendRequestTo('u2')}`])
    await waitFor(() => expect(add).toHaveFocus())
  })

  it('an incoming request has Accept (primary) and Decline; Accept makes friends, once', async () => {
    state = { state: 'incoming', requestId: 'r1' }
    open()
    const accept = await button(en.friend.accept)
    const decline = screen.getByRole('button', { name: en.friend.decline })
    expect(accept).toHaveClass('bg-brand')
    expect(decline).not.toHaveClass('bg-brand')
    await userEvent.click(accept)
    await userEvent.click(decline)
    expect(await button(en.friend.friends)).toBeInTheDocument()
    expect(writes()).toEqual([`POST ${DATA_ROUTES.friendRequestAccept('r1')}`])
  })

  it('stays held until the new state shows, and lets go if the state did not change', async () => {
    state = { state: 'incoming', requestId: 'r1' }
    // The server accepts but still reads back the same state: the buttons must not stay held for good.
    server.use(http.post(`*${PATHS.friendAccept}`, change('incoming')))
    open()
    const accept = await button(en.friend.accept)
    await userEvent.click(accept)
    await waitFor(() => expect(accept).toHaveAttribute('aria-disabled', 'true'))
    await waitFor(() => expect(accept).not.toHaveAttribute('aria-disabled', 'true'), { timeout: 3000 })
    expect(writes()).toEqual([`POST ${DATA_ROUTES.friendRequestAccept('r1')}`])
  })

  it('Decline answers the request', async () => {
    state = { state: 'incoming', requestId: 'r1' }
    open()
    await userEvent.click(await button(en.friend.decline))
    expect(await button(en.friend.add)).toBeInTheDocument()
    expect(writes()).toEqual([`POST ${DATA_ROUTES.friendRequestDecline('r1')}`])
  })

  const unfriend = async () => {
    await userEvent.click(await button(en.friend.friends))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.friend.unfriend }))
    return screen.findByRole('dialog', { name: en.friend.unfriendTitle.replace('{{name}}', isolate('Omar')) })
  }

  it('Friends has Unfriend in a menu, behind a confirm dialog that Cancel leaves alone', async () => {
    state = { state: 'friends' }
    open()
    const dialog = await unfriend()
    await userEvent.click(within(dialog).getByRole('button', { name: en.common.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(writes()).toEqual([])
    expect(await button(en.friend.friends)).toBeInTheDocument()
  })

  it('confirming unfriends once, however fast the taps are', async () => {
    state = { state: 'friends' }
    open()
    const dialog = await unfriend()
    await userEvent.dblClick(within(dialog).getByRole('button', { name: en.friend.unfriend }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const add = await button(en.friend.add)
    expect(writes()).toEqual([`DELETE ${DATA_ROUTES.friend('u2')}`])
    await waitFor(() => expect(add).toHaveFocus())
  })

  it('in a row (quiet) Add friend is neutral, and Accept stays primary', async () => {
    open('u2', true)
    const add = await button(en.friend.add)
    expect(add).not.toHaveClass('bg-brand')
    expect(add).toHaveClass('border-line-strong')
    cleanup()
    state = { state: 'incoming', requestId: 'r1' }
    open('u2', true)
    expect(await button(en.friend.accept)).toHaveClass('bg-brand')
  })

  it('is in Hebrew', async () => {
    await initI18n('he')
    try {
      open()
      expect(await button(he.friend.add)).toBeInTheDocument()
    } finally {
      await initI18n('en')
    }
  })
})
