// Settings: connected sign-ins and the admin's accounts card (PLAN MS.5), over the real HTTP data layer with msw as
// the server.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/router'
import { Toaster } from '@/components/ui/sonner'
import { DataProvider, createHttpDataLayer, type AccountSummary } from '@/data'
import { INFO, ME, OTHER, PATHS, data, empty, failure, fakeAuth, record, server, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { isolate } from '@/lib/bidi'

const ADMIN = { ...INFO, user: { ...ME, role: 'admin' as const } }

const account = (userId: string, displayName: string, extra: Partial<AccountSummary> = {}): AccountSummary => ({
  userId,
  displayName,
  handle: userId,
  email: `${userId}@example.test`,
  createdAt: '2026-01-01T00:00:00.000Z',
  hasPassword: true,
  blocked: false,
  ...extra,
})

let auth: ReturnType<typeof fakeAuth>
let seen: Seen[]
let accounts: AccountSummary[]
let connected: string[]

const setBlocked = (userId: string, blocked: boolean) => {
  accounts = accounts.map((row) => (row.userId === userId ? { ...row, blocked } : row))
  return empty()
}

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await import('./SettingsPage')
})
afterAll(() => server.close())
beforeEach(async () => {
  await initI18n('en')
  auth = fakeAuth()
  connected = ['credential', 'github']
  accounts = [
    account('me', 'Maya'),
    account('noa', 'Noa Levi'),
    account('dan', 'Dan Cohen', { hasPassword: false }),
    account('lior', 'Lior Azulay', { hasPassword: false, blocked: true }),
  ]
  server.use(
    ...auth.handlers,
    http.get(`*${PATHS.connectedProviders}`, () => HttpResponse.json(connected.map((providerId) => ({ providerId })))),
    http.get(`*${PATHS.adminAccounts}`, () => data(accounts as never)),
    http.get(`*${PATHS.unread}`, () => data({ count: 0 })),
    http.get(`*${PATHS.alertPrefs}`, () =>
      data({ userId: 'me', like: true, comment: true, friend_request: true, friend_accept: true, friend_post: true }),
    ),
    http.post(`*${PATHS.adminPassword}`, () => empty()),
    http.post(`*${PATHS.adminBlock}`, ({ params }) => setBlocked(String(params.userId), true)),
    http.post(`*${PATHS.adminUnblock}`, ({ params }) => setBlocked(String(params.userId), false)),
  )
  seen = record()
})
afterEach(() => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  localStorage.clear()
})

function open(path = '/settings') {
  const queryClient = new QueryClient()
  const layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <Toaster />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { router, layer }
}

/** A reply that waits until the test lets it go. */
function held() {
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { gate, release }
}

/** A route of one account. */
const on = (path: string, userId: string) => path.replace(':userId', userId)
const asked = (path: string) => seen.filter((r) => r.path === path)
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))
// The first render in a cold worker (several test files start at once) also loads the lazy layout and route modules, which
// can take more than the 1 s default. The heading is still the condition; only the wait is longer, and only on a slow start.
const COLD_START_MS = 10_000
// A longer wait must fit inside the test's own timeout (5 s by default).
vi.setConfig({ testTimeout: 15_000 })
const settingsShown = () => screen.findByRole('heading', { level: 1, name: 'Settings' }, { timeout: COLD_START_MS })
const card = async (name: string) =>
  (await screen.findByRole('heading', { level: 2, name }, { timeout: COLD_START_MS })).closest<HTMLElement>(
    '[data-slot="card"]',
  )!
const queryCard = (name: string) => screen.queryByRole('heading', { level: 2, name })

describe('connected sign-ins', () => {
  const PROVIDER_URL = 'https://provider.test/authorize?client_id=x'
  const realLocation = window.location
  const assign = vi.fn()

  beforeEach(() => {
    assign.mockReset()
    // jsdom cannot navigate. `href` stays: relative requests are resolved against it.
    vi.stubGlobal('location', { href: realLocation.href, origin: realLocation.origin, assign })
    server.use(
      http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: ['github', 'google'] })),
      http.post(`*${PATHS.connectStart}`, () => HttpResponse.json({ url: PROVIDER_URL, redirect: true })),
    )
  })
  afterEach(() => {
    // Not unstubAllGlobals: the setup file's stubs have to survive.
    vi.stubGlobal('location', realLocation)
  })

  const connect = (name: string) => screen.findByRole('button', { name: `Connect ${name}` })
  const row = (name: string) => screen.getByText(name).closest('li')!
  // Held, not `disabled`: a browser moves the focus off a button the moment it is disabled (jsdom does not).
  const expectHeld = (button: HTMLElement) => {
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toHaveAttribute('disabled')
    expect(button).toHaveClass('aria-disabled:opacity-50', 'aria-disabled:hover:bg-bg')
  }
  const expectFree = (button: HTMLElement) => {
    expect(button).not.toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toHaveAttribute('disabled')
  }

  it('shows what is connected, and Connect for the rest', async () => {
    open()
    const section = await card('Connected sign-ins')
    expect(within(section).getByText('Sign in with one tap on any device.')).toBeInTheDocument()
    expect(within(section).getByRole('alert').parentElement).not.toHaveClass('mt-2')
    expect(await connect('Google')).toHaveTextContent('Connect')
    expect(row('GitHub')).toHaveTextContent('Connected')
    expect(within(row('GitHub')).queryByRole('button')).not.toBeInTheDocument()
    expect(row('Google')).not.toHaveTextContent('Connected')
    // A password is not a row: changing it is in the Account card above (sections.test.tsx).
    expect(within(section).getAllByRole('listitem')).toHaveLength(2)
    expect(within(section).queryByRole('button', { name: 'Change password' })).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Change password' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('Connect starts the connection and leaves for the provider', async () => {
    open()
    await userEvent.click(await connect('Google'))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(PROVIDER_URL))
    expect(asked(PATHS.connectStart)).toHaveLength(1)
    expect(asked(PATHS.connectStart)[0]?.body).toEqual({
      provider: 'google',
      callbackURL: '/settings',
      errorCallbackURL: '/settings',
    })
  })

  it('two quick presses start once, and Back from the provider frees the buttons', async () => {
    connected = ['credential']
    open()
    await userEvent.dblClick(await connect('GitHub'))
    await userEvent.click(await connect('Google'))
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
    expect(asked(PATHS.connectStart)).toHaveLength(1)
    expectHeld(await connect('GitHub'))
    expectHeld(await connect('Google'))
    // A first load's pageshow releases nothing; only a page restored from the back/forward cache does.
    act(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })))
    expectHeld(await connect('GitHub'))
    act(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
    expectFree(await connect('GitHub'))
    await userEvent.click(await connect('Google'))
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(2))
  })

  it('says why a start failed and keeps the button usable', async () => {
    server.use(http.post(`*${PATHS.connectStart}`, () => failure(429, 'rate_limited')))
    open()
    await userEvent.click(await connect('Google'))
    expect(await screen.findByText('Too many attempts. Try again later.')).toBeInTheDocument()
    expectFree(await connect('Google'))
    expect(assign).not.toHaveBeenCalled()
    // The focus stays where the press was.
    expect(await connect('Google')).toHaveFocus()
  })

  it('has no row for a provider that is not set up', async () => {
    server.use(http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: ['google'] })))
    open()
    const section = await card('Connected sign-ins')
    expect(await connect('Google')).toBeInTheDocument()
    expect(within(section).getAllByRole('listitem')).toHaveLength(1)
    expect(within(section).queryByText('GitHub')).not.toBeInTheDocument()
  })

  it('has no card, and asks for nothing, without providers', async () => {
    server.use(http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: [] })))
    open()
    await settingsShown()
    await waitFor(() => expect(asked(PATHS.providers)).toHaveLength(1))
    await settle()
    expect(queryCard('Connected sign-ins')).not.toBeInTheDocument()
    // Not for this card. The Account card reads the list once, to know whether there is a password to change.
    expect(asked(PATHS.connectedProviders)).toHaveLength(1)
  })

  it('shows the message for the error it came back with', async () => {
    open('/settings?error=account_already_linked_to_different_user')
    const message = await screen.findByText('That sign-in is already connected to another account.')
    expect(message.parentElement).toHaveClass('mt-2')
  })

  it('renders nothing from a hand-edited address', async () => {
    open(`/settings?error=${encodeURIComponent('<img src=x>')}&error_description=Call+555-0100`)
    expect(await screen.findByText("Sign-in didn't finish. Try again.")).toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain('img src')
    expect(document.body.textContent).not.toContain('555-0100')
  })

  it('shows a loading state while the list is read', async () => {
    server.use(http.get(`*${PATHS.connectedProviders}`, () => new Promise<never>(() => {})))
    open()
    const section = await card('Connected sign-ins')
    expect(within(section).getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    expect(within(section).queryByRole('button')).not.toBeInTheDocument()
  })

  it('offers Retry when the list cannot be read', async () => {
    let broken = true
    server.use(
      http.get(`*${PATHS.connectedProviders}`, () =>
        broken ? failure(500, 'server_error') : HttpResponse.json([{ providerId: 'github' }]),
      ),
    )
    open()
    const retry = await screen.findByRole('button', { name: 'Retry' }, { timeout: 4000 })
    broken = false
    await userEvent.click(retry)
    expect(await connect('Google')).toBeInTheDocument()
  })

  it('offers Retry when the providers cannot be read, and fills the card from it', async () => {
    let broken = true
    server.use(
      http.get(`*${PATHS.providers}`, () =>
        broken ? failure(404, 'not_found') : HttpResponse.json({ providers: ['google'] }),
      ),
    )
    open()
    const section = await card('Connected sign-ins')
    const retry = await within(section).findByRole('button', { name: 'Retry' })
    broken = false
    await userEvent.click(retry)
    expect(await connect('Google')).toBeInTheDocument()
  })

  it('says so when the connection drops', async () => {
    open()
    await connect('Google')
    act(() => onlineManager.setOnline(false))
    const section = await card('Connected sign-ins')
    expect(within(section).getByRole('status')).toHaveTextContent("You're offline")
    expect(screen.queryByRole('button', { name: 'Connect Google' })).not.toBeInTheDocument()
  })

  it('keeps the language toggle neutral: it is only a link on the signed-out screens', async () => {
    open()
    await settingsShown()
    expect(screen.getByRole('button', { name: 'עברית' })).toHaveClass('text-ink')
  })

  it('reads in Hebrew', async () => {
    await initI18n('he')
    open()
    const section = await card('דרכי כניסה מחוברות')
    expect(await within(section).findByRole('button', { name: 'חיבור Google' })).toHaveTextContent('חיבור')
    expect(within(section).getByText('מחובר')).toBeInTheDocument()
  })
})

describe('admin accounts', () => {
  beforeEach(() => auth.set(ADMIN))

  const rowOf = async (name: string) => (await screen.findByText(name, { selector: 'li span' })).closest('li')!
  const named = (action: string, name: string) => screen.queryByRole('button', { name: `${action} ${isolate(name)}` })
  const reset = (name: string) => named('Reset password for', name)
  const block = (name: string) => named('Block', name)
  const unblock = (name: string) => named('Unblock', name)

  it('is not there for a member, who asks for no accounts', async () => {
    auth.set(INFO)
    open()
    await settingsShown()
    await settle()
    expect(queryCard('Accounts')).not.toBeInTheDocument()
    expect(asked(PATHS.adminAccounts)).toHaveLength(0)
  })

  it('goes away, with its dialog, when someone else signs in on the same screen', async () => {
    const { layer } = open()
    await rowOf('Noa Levi')
    await userEvent.click(reset('Noa Levi')!)
    await screen.findByRole('dialog')
    server.use(
      http.post(`*${PATHS.signIn}`, () => {
        auth.set({ ...INFO, user: OTHER })
        return HttpResponse.json({ user: { id: OTHER.id } })
      }),
    )
    await act(() => layer.session.signIn('omar@example.test', 'password-1'))
    await waitFor(() => expect(queryCard('Accounts')).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await settle()
    const before = asked(PATHS.adminAccounts).length
    act(() => onlineManager.setOnline(false))
    expect(queryCard('Accounts')).not.toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    await settle()
    expect(queryCard('Accounts')).not.toBeInTheDocument()
    expect(asked(PATHS.adminAccounts)).toHaveLength(before)
  })

  it('is not there for a member who signs in after the admin signed out', async () => {
    const { router, layer } = open()
    await rowOf('Noa Levi')
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await screen.findByRole('heading', { level: 1, name: 'Welcome to PromptPit' })
    const before = asked(PATHS.adminAccounts).length
    await act(() => layer.session.signIn('maya@example.test', 'password-1'))
    await act(() => router.navigate('/settings'))
    await settingsShown()
    await settle()
    expect(queryCard('Accounts')).not.toBeInTheDocument()
    expect(asked(PATHS.adminAccounts)).toHaveLength(before)
  })

  it('lists each account with the actions it can take', async () => {
    open()
    const section = await card('Accounts')
    expect(within(section).getByText('Only the course admin sees this.')).toBeInTheDocument()
    await rowOf('Noa Levi')
    expect(within(section).getAllByRole('listitem')).toHaveLength(4)

    expect(reset('Noa Levi')).toHaveTextContent('Reset password')
    expect(block('Noa Levi')).toHaveTextContent('Block')
    // No password to reset on a GitHub or Google account.
    expect(reset('Dan Cohen')).not.toBeInTheDocument()
    expect(block('Dan Cohen')).toBeInTheDocument()
    // Nothing on your own row.
    expect(within(await rowOf('Maya')).queryByRole('button')).not.toBeInTheDocument()

    expect(await rowOf('Lior Azulay')).toHaveTextContent('Blocked')
    expect(unblock('Lior Azulay')).toHaveTextContent('Unblock')
    expect(block('Lior Azulay')).not.toBeInTheDocument()
    expect(await rowOf('Noa Levi')).not.toHaveTextContent('Blocked')
  })

  it('keeps emails left to right and takes the direction of a name from its letters', async () => {
    accounts = [account('yael', 'יעל כהן')]
    open()
    const email = await screen.findByText('yael@example.test')
    expect(email).toHaveAttribute('dir', 'ltr')
    expect(email).toHaveClass('break-all')
    expect(email).not.toHaveClass('truncate')
    expect(screen.getByText('יעל כהן')).toHaveAttribute('dir', 'rtl')
  })

  // A wrapped name is aligned by its box, so the box keeps the page's direction and only the letters take their own.
  it.each([
    ['en', 'יעל כהן בן-שושן', 'rtl'],
    ['he', 'Alexandria-Bartholomew Featherstonehaugh Montgomery Jr', 'ltr'],
  ] as const)('aligns a name with the row (%s) and reads it in its own direction', async (lang, displayName, dir) => {
    await initI18n(lang)
    accounts = [account('long', displayName)]
    open()
    const name = await screen.findByText(displayName)
    expect(name).toHaveAttribute('dir', dir)
    expect(name).not.toHaveClass('max-w-full')
    expect(name.parentElement).toHaveClass('max-w-full', 'break-words')
    expect(name.parentElement).not.toHaveAttribute('dir')
  })

  it('Block asks first, in the danger tone', async () => {
    open()
    await rowOf('Noa Levi')
    await userEvent.click(block('Noa Levi')!)
    const dialog = await screen.findByRole('dialog', { name: `Block ${isolate('Noa Levi')}?` })
    expect(dialog).toHaveTextContent(
      "They are signed out everywhere and can't sign in until unblocked. Their posts stay.",
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(seen.filter((r) => r.method === 'POST')).toHaveLength(0)

    await userEvent.click(block('Noa Levi')!)
    const confirm = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Block' })
    expect(confirm).toHaveClass('text-danger')
    await userEvent.click(confirm)
    await waitFor(() => expect(unblock('Noa Levi')).toBeInTheDocument())
    expect(asked(on(PATHS.adminBlock, 'noa'))).toHaveLength(1)
    expect(await rowOf('Noa Levi')).toHaveTextContent('Blocked')
  })

  it('Unblock acts at once, one request however fast the presses', async () => {
    server.use(
      http.post(`*${PATHS.adminUnblock}`, async ({ params }) => {
        await new Promise((resolve) => setTimeout(resolve, 30))
        return setBlocked(String(params.userId), false)
      }),
    )
    open()
    await rowOf('Lior Azulay')
    await userEvent.dblClick(unblock('Lior Azulay')!)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(block('Lior Azulay')).toBeInTheDocument())
    expect(asked(on(PATHS.adminUnblock, 'lior'))).toHaveLength(1)
    expect(await rowOf('Lior Azulay')).not.toHaveTextContent('Blocked')
  })

  it('says so when Unblock fails and stays usable', async () => {
    server.use(http.post(`*${PATHS.adminUnblock}`, () => failure(500, 'server_error')))
    open()
    await rowOf('Lior Azulay')
    await userEvent.click(unblock('Lior Azulay')!)
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument()
    expect(unblock('Lior Azulay')).not.toHaveAttribute('aria-disabled')
  })

  const readOnce = () => {
    let reads = 0
    server.use(
      http.get(`*${PATHS.adminAccounts}`, () => (reads++ === 0 ? data(accounts as never) : new Promise<never>(() => {}))),
    )
  }

  it('Unblock turns the row at once, so another press cannot send it again', async () => {
    readOnce()
    open()
    await rowOf('Lior Azulay')
    await userEvent.click(unblock('Lior Azulay')!)
    await waitFor(() => expect(block('Lior Azulay')).toBeInTheDocument())
    expect(unblock('Lior Azulay')).not.toBeInTheDocument()
    expect(asked(on(PATHS.adminUnblock, 'lior'))).toHaveLength(1)
  })

  it('Block turns the row at once too', async () => {
    readOnce()
    open()
    await rowOf('Noa Levi')
    await userEvent.click(block('Noa Levi')!)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Block' }))
    await waitFor(() => expect(unblock('Noa Levi')).toBeInTheDocument())
    expect(block('Noa Levi')).not.toBeInTheDocument()
  })

  const openReset = async () => {
    await rowOf('Noa Levi')
    await userEvent.click(reset('Noa Levi')!)
    return screen.findByRole('dialog', { name: `Reset password for ${isolate('Noa Levi')}` })
  }

  it('refuses a short or over-long password without sending it', async () => {
    open()
    const dialog = await openReset()
    const field = within(dialog).getByLabelText('New password')
    await userEvent.type(field, '1234567')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set password' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Use at least 8 characters.')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    await userEvent.clear(field)
    await userEvent.click(field)
    await userEvent.paste('x'.repeat(129))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set password' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A password can be at most 128 characters.')
    expect(seen.filter((r) => r.method === 'POST')).toHaveLength(0)
  })

  it('sets the password once and says GitHub and Google were disconnected', async () => {
    open()
    const dialog = await openReset()
    expect(dialog).toHaveTextContent('disconnects GitHub and Google')
    expect(within(dialog).getByRole('heading')).not.toHaveAttribute('dir')
    const field = within(dialog).getByLabelText('New password')
    expect(field).toHaveAttribute('dir', 'ltr')
    expect(field).toHaveClass('font-mono')
    await userEvent.type(field, 'new-pass-1')
    await userEvent.dblClick(within(dialog).getByRole('button', { name: 'Set password' }))
    const done = await within(dialog).findByText(
      'The password was changed. GitHub and Google were disconnected; they can be connected again from Settings.',
    )
    expect(done).toBeInTheDocument()
    expect(asked(on(PATHS.adminPassword, 'noa'))).toHaveLength(1)
    expect(asked(on(PATHS.adminPassword, 'noa'))[0]?.body).toEqual({ newPassword: 'new-pass-1' })
    expect(within(dialog).queryByLabelText('New password')).not.toBeInTheDocument()
    // What was set stays in view, to pass on.
    const shown = within(dialog).getByText('new-pass-1')
    expect(shown).toHaveAttribute('dir', 'ltr')
    expect(shown).toHaveClass('font-mono', 'select-all')
    const close = within(dialog).getByRole('button', { name: 'Close' })
    expect(shown.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(close)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(reset('Noa Levi')).toHaveFocus())
    expect(document.body.innerHTML).not.toContain('new-pass-1')
    // Opened again it starts empty.
    const again = await openReset()
    expect(within(again).getByLabelText('New password')).toHaveValue('')
  })

  it('shows the new password with its spaces kept', async () => {
    open()
    const dialog = await openReset()
    await userEvent.type(within(dialog).getByLabelText('New password'), 'two  spaces  here')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set password' }))
    const shown = await within(dialog).findByText('two  spaces  here', { normalizer: (text) => text })
    expect(shown).toHaveClass('whitespace-pre-wrap')
  })

  const send = async (dialog: HTMLElement) => {
    await userEvent.type(within(dialog).getByLabelText('New password'), 'new-pass-1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set password' }))
  }

  it('holds the dialog buttons while sending without dropping focus', async () => {
    const { gate, release } = held()
    server.use(
      http.post(`*${PATHS.adminPassword}`, async () => {
        await gate
        return empty()
      }),
    )
    open()
    const dialog = await openReset()
    await send(dialog)
    const submit = within(dialog).getByRole('button', { name: 'Set password' })
    for (const button of [submit, within(dialog).getByRole('button', { name: 'Cancel' })]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).toHaveClass('aria-disabled:pointer-events-none')
      expect(button).not.toHaveAttribute('disabled')
    }
    expect(submit).toHaveFocus()
    await userEvent.keyboard('{Enter}{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    release()
    expect(await within(dialog).findByText('new-pass-1')).toBeInTheDocument()
    expect(asked(on(PATHS.adminPassword, 'noa'))).toHaveLength(1)
  })

  it('keeps the reset dialog and what was typed when the connection drops', async () => {
    open()
    const dialog = await openReset()
    await userEvent.type(within(dialog).getByLabelText('New password'), 'new-pass-1')
    act(() => onlineManager.setOnline(false))
    await waitFor(() => expect(screen.queryByText('noa@example.test')).not.toBeInTheDocument())
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(within(dialog).getByLabelText('New password')).toHaveValue('new-pass-1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set password' }))
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent("You're offline."))
    act(() => onlineManager.setOnline(true))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set password' }))
    expect(await within(dialog).findByText('new-pass-1')).toBeInTheDocument()
    expect(asked(on(PATHS.adminPassword, 'noa'))).toHaveLength(1)
  })

  it('still gives the outcome of a reset that was in flight when the connection dropped', async () => {
    const { gate, release } = held()
    server.use(
      http.post(`*${PATHS.adminPassword}`, async () => {
        await gate
        return empty()
      }),
    )
    open()
    const dialog = await openReset()
    await send(dialog)
    act(() => onlineManager.setOnline(false))
    release()
    expect(await within(dialog).findByText('new-pass-1')).toBeInTheDocument()
  })

  it('keeps the Block question when the connection drops', async () => {
    open()
    await rowOf('Noa Levi')
    await userEvent.click(block('Noa Levi')!)
    const dialog = await screen.findByRole('dialog')
    act(() => onlineManager.setOnline(false))
    await waitFor(() => expect(screen.queryByText('noa@example.test')).not.toBeInTheDocument())
    expect(screen.getByRole('dialog')).toBe(dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Block' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
  })

  it('keeps the reset dialog open when the server fails', async () => {
    server.use(http.post(`*${PATHS.adminPassword}`, () => failure(500, 'server_error')))
    open()
    const dialog = await openReset()
    await userEvent.type(within(dialog).getByLabelText('New password'), 'new-pass-1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set password' }))
    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Something went wrong. Try again.'),
    )
    expect(within(dialog).getByRole('button', { name: 'Set password' })).not.toHaveAttribute('aria-disabled')
    expect(dialog).not.toHaveTextContent('The password was changed.')
  })

  it('shows a loading state while the list is read', async () => {
    server.use(http.get(`*${PATHS.adminAccounts}`, () => new Promise<never>(() => {})))
    open()
    const section = await card('Accounts')
    expect(within(section).getByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('offers Retry when the list cannot be read', async () => {
    let broken = true
    server.use(
      http.get(`*${PATHS.adminAccounts}`, () => (broken ? failure(500, 'server_error') : data(accounts as never))),
    )
    open()
    const retry = await screen.findByRole('button', { name: 'Retry' }, { timeout: 4000 })
    broken = false
    await userEvent.click(retry)
    expect(await rowOf('Noa Levi')).toBeInTheDocument()
  })

  it('says offline when the list cannot be reached', async () => {
    server.use(http.get(`*${PATHS.adminAccounts}`, () => HttpResponse.error()))
    open()
    const section = await card('Accounts')
    await waitFor(() => expect(within(section).getByRole('status')).toHaveTextContent("You're offline"))
    expect(within(section).queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('says offline, with no stale rows, once the connection drops', async () => {
    open()
    await rowOf('Noa Levi')
    act(() => onlineManager.setOnline(false))
    const section = await card('Accounts')
    await waitFor(() => expect(within(section).getByRole('status')).toHaveTextContent("You're offline"))
    expect(within(section).queryByRole('listitem')).not.toBeInTheDocument()
    expect(within(section).queryByText('noa@example.test')).not.toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    expect(await rowOf('Noa Levi')).toBeInTheDocument()
  })

  it('reads in Hebrew', async () => {
    await initI18n('he')
    open()
    const section = await card('חשבונות')
    expect(within(section).getByText('מוצג רק למנהל הקורס.')).toBeInTheDocument()
    expect(await within(section).findByText('חסום')).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: `ביטול חסימה: ${isolate('Lior Azulay')}` })).toHaveTextContent(
      'ביטול חסימה',
    )
    await userEvent.click(within(section).getByRole('button', { name: `חסימה: ${isolate('Noa Levi')}` }))
    expect(await screen.findByRole('dialog', { name: `לחסום את ${isolate('Noa Levi')}?` })).toBeInTheDocument()
  })
})
