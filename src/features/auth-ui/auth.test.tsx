// Auth screens, route guard and sign out over the real HTTP data layer, with msw as the server (PLAN M2.11).
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/router'
import { DataProvider, createHttpDataLayer } from '@/data'
import { INFO, PATHS, failure, fakeAuth, record, server, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'

let auth: ReturnType<typeof fakeAuth>
let seen: Seen[]
const IDLE = 'You were signed out after 1 hour without activity.'
const OFFLINE = "You're offline. Try again when you're back online."

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await Promise.all([
    import('./WelcomePage'),
    import('./CreateAccountPage'),
    import('./OnboardingPage'),
    import('@/features/people/PeoplePage'),
    import('@/features/alerts/AlertsPage'),
    import('@/features/profile/ProfilePage'),
    import('@/features/settings/SettingsPage'),
  ])
})
afterAll(() => server.close())
beforeEach(async () => {
  // jsdom has no scrolling; Create account brings the code field into view after a refused provider press.
  Element.prototype.scrollIntoView = vi.fn()
  await initI18n('en')
  auth = fakeAuth()
  server.use(...auth.handlers)
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  localStorage.clear()
})

function open(path: string) {
  const queryClient = new QueryClient()
  const layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <RouterProvider router={router} />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  const url = () => router.state.location.pathname + router.state.location.search
  return { router, layer, url }
}

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const posts = (path: string) => seen.filter((r) => r.method === 'POST' && r.path === path)
const type = (label: string, value: string) => userEvent.type(screen.getByLabelText(label), value)
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))

/** The one message on screen. An empty alert region is hidden (`empty:hidden`), which jsdom does not apply. */
function alertMessage() {
  const shown = screen.getAllByRole('alert').filter((region) => region.textContent)
  expect(shown).toHaveLength(1)
  return shown[0]!
}

/** Each element comes after the one before it in the document. */
function inOrder(...elements: Element[]) {
  for (let i = 1; i < elements.length; i++) {
    const follows = elements[i - 1]!.compareDocumentPosition(elements[i]!) & Node.DOCUMENT_POSITION_FOLLOWING
    expect(follows, `element ${i} comes after element ${i - 1}`).toBeTruthy()
  }
}

/** A route that answers only when the returned function is called. */
function hold(method: 'get' | 'post', path: string, reply: () => HttpResponse<never> | HttpResponse<object>) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  server.use(
    http[method](`*${path}`, async () => {
      await gate
      return reply()
    }),
  )
  return release
}

// Held, not `disabled`: a browser moves the focus off a button the moment it is disabled (jsdom does not). `hover` is
// the class that keeps a held button's own fill under the pointer.
function expectHeld(button: HTMLElement, hover = 'aria-disabled:hover:bg-bg') {
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).not.toHaveAttribute('disabled')
  expect(button).toHaveClass('aria-disabled:opacity-50', hover)
}
function expectFree(button: HTMLElement) {
  expect(button).not.toHaveAttribute('aria-disabled', 'true')
  expect(button).not.toHaveAttribute('disabled')
}
const SUBMIT_HOVER = 'aria-disabled:hover:bg-brand'

async function fillSignIn() {
  await type('Email', 'maya@example.test')
  await type('Password', 'password-1')
}

async function fillCreate(password = 'password-1') {
  await type('Name', 'Maya Rosen')
  await type('Email', 'maya@example.test')
  await type('Password', password)
  await type('Invite code', 'cohort')
}

describe('route guard', () => {
  it('sends a signed-out deep link to /welcome and back after signing in', async () => {
    auth.set(null)
    const { url } = open('/people?x=1')
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome?next=%2Fpeople%3Fx%3D1')
    await fillSignIn()
    await press('Sign in')
    await heading('People')
    expect(url()).toBe('/people?x=1')
  })

  it('leaves out next for the feed', async () => {
    auth.set(null)
    const { url } = open('/')
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome')
  })

  it('shows a loading state, not the sign-in page, while the session is unknown', async () => {
    server.use(http.get(`*${PATHS.session}`, () => new Promise<never>(() => {})))
    const { router, url } = open('/alerts')
    // The router's start-up fallback shows the same status while the page's code loads; the guard's is the one after.
    await waitFor(() => expect(router.state.initialized).toBe(true))
    expect(await screen.findByRole('status', { name: 'Loading' })).toBeInTheDocument()
    expect(url()).toBe('/alerts')
  })

  it('offers Retry when the session cannot be read', async () => {
    server.use(http.get(`*${PATHS.session}`, () => failure(500, 'server_error'), { once: true }))
    server.use(http.get(`*${PATHS.session}`, () => failure(500, 'server_error'), { once: true }))
    open('/alerts')
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }, { timeout: 4000 }))
    expect(await heading('Alerts')).toBeInTheDocument()
  })

  it('sends an account that is not onboarded to /onboarding', async () => {
    auth.set({ ...INFO, onboarded: false })
    const { url } = open('/')
    await heading('Set up your profile')
    expect(url()).toBe('/onboarding')
  })

  it('sends an onboarded account from /onboarding to the feed', async () => {
    const { url } = open('/onboarding')
    await heading('Feed')
    expect(url()).toBe('/')
  })

  it('sends a signed-in visitor of /welcome to the feed', async () => {
    const { url } = open('/welcome')
    await heading('Feed')
    expect(url()).toBe('/')
  })

  it('after an idle sign-out, lands on plain /welcome (no next) with the notice', async () => {
    const { url, layer } = open('/alerts')
    await heading('Alerts')
    localStorage.setItem('pp.idleOut', String(Date.now()))
    auth.set(null)
    await act(() => layer.session.expire?.())
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome')
    expect(screen.getByRole('status')).toHaveTextContent(IDLE)
  })

  it('a failed idle sign-out request does not let a reload back in (the sign-out stays owed)', async () => {
    server.use(http.post(`*${PATHS.signOut}`, () => HttpResponse.error()))
    const first = open('/alerts')
    await heading('Alerts')
    // What the idle watcher does: the marker, the screen, then the request, which fails.
    localStorage.setItem('pp.idleOut', String(Date.now()))
    await act(async () => {
      first.layer.session.expire?.()
      await first.layer.session.signOut().catch(() => {})
    })
    await heading('Welcome to PromptPit')
    cleanup()
    // The cookie is still valid on the server; the next page load must not show the app.
    server.resetHandlers()
    server.use(...auth.handlers)
    seen.length = 0
    const { url } = open('/alerts')
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome')
    await waitFor(() => expect(posts(PATHS.signOut)).toHaveLength(1))
    expect(screen.queryByRole('heading', { level: 1, name: 'Alerts' })).toBeNull()
  })

  it('an app reopened after the idle limit never shows the feed: it asks to sign out and lands on /welcome with the notice', async () => {
    localStorage.setItem('pp.lastActive', String(Date.now() - 3 * 3_600_000))
    localStorage.setItem('pp.signedIn', INFO.user.id)
    const { url } = open('/')
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome')
    expect(screen.getByRole('status')).toHaveTextContent(IDLE)
    expect(screen.queryByRole('heading', { level: 1, name: 'Feed' })).toBeNull()
    // Nothing was read with the old cookie: no session read, no /me.
    expect(seen.filter((r) => r.path === PATHS.session || r.path === PATHS.me)).toHaveLength(0)
    await waitFor(() => expect(posts(PATHS.signOut)).toHaveLength(1))
  })

  it('opened offline after the idle limit, shows the notice and not the shell', async () => {
    localStorage.setItem('pp.lastActive', String(Date.now() - 3 * 3_600_000))
    localStorage.setItem('pp.signedIn', INFO.user.id)
    onlineManager.setOnline(false)
    open('/')
    await screen.findByText(OFFLINE)
    expect(screen.queryByRole('heading', { level: 1, name: 'Feed' })).toBeNull()
  })

  it('an old idle marker owes a sign-out but shows no notice and keeps next', async () => {
    localStorage.setItem('pp.idleOut', String(Date.now() - 30 * 60_000))
    const { url } = open('/alerts')
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome?next=%2Falerts')
    expect(screen.queryByText(IDLE)).toBeNull()
  })

  it('Connect (from Settings) keeps the idle count and an owed sign-out; a provider sign-in clears them', async () => {
    server.use(
      http.post(`*${PATHS.connectStart}`, () => HttpResponse.json({ url: 'https://example.test/connect', redirect: true })),
      http.post(`*${PATHS.socialStart}`, () => HttpResponse.json({ url: 'https://example.test/start', redirect: true })),
    )
    const { layer } = open('/settings')
    await heading('Settings')
    localStorage.setItem('pp.lastActive', '12345')
    localStorage.setItem('pp.idleOut', '67890')
    await layer.session.startConnect('github')
    expect(localStorage.getItem('pp.lastActive')).toBe('12345')
    expect(localStorage.getItem('pp.idleOut')).toBe('67890')
    await layer.session.startSocial('github', { next: '/' })
    expect(localStorage.getItem('pp.lastActive')).toBeNull()
    expect(localStorage.getItem('pp.idleOut')).toBeNull()
  })

  it('a failed sign-in keeps the owed sign-out, and a sign-in waits for the owed sign-out request first', async () => {
    auth.set(null)
    localStorage.setItem('pp.idleOut', String(Date.now() - 3_600_000))
    server.use(http.post(`*${PATHS.signIn}`, () => failure(401, 'unauthenticated', 'bad_credentials')))
    open('/welcome')
    await heading('Welcome to PromptPit')
    await fillSignIn()
    await press('Sign in')
    await waitFor(() => expect(alertMessage()).toHaveTextContent("That email and password don't match."))
    expect(localStorage.getItem('pp.idleOut')).not.toBeNull()
    const order = seen.filter((r) => r.method === 'POST').map((r) => r.path)
    expect(order.indexOf(PATHS.signOut)).toBeGreaterThanOrEqual(0)
    expect(order.indexOf(PATHS.signOut)).toBeLessThan(order.indexOf(PATHS.signIn))
  })

  it('a fresh sign-in is not ended by an old idle count or an owed sign-out', async () => {
    auth.set(null)
    localStorage.setItem('pp.lastActive', String(Date.now() - 3 * 3_600_000))
    localStorage.setItem('pp.idleOut', String(Date.now() - 3_600_000))
    const { url } = open('/welcome')
    await heading('Welcome to PromptPit')
    await fillSignIn()
    await press('Sign in')
    await heading('Feed')
    expect(localStorage.getItem('pp.idleOut')).toBeNull()
    expect(localStorage.getItem('pp.lastActive')).toBeNull()
    expect(url()).toBe('/')
  })

  it('a 401 while on /alerts lands on /welcome and comes back (Review focus 3)', async () => {
    const { url, layer } = open('/alerts')
    await heading('Alerts')
    server.use(http.get(`*${PATHS.users}`, () => failure(401, 'unauthenticated')))
    auth.set(null)
    await act(() => layer.users.list().catch(() => {}))
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome?next=%2Falerts')
    await fillSignIn()
    await press('Sign in')
    await heading('Alerts')
  })

  it('keeps the screen when the connection drops', async () => {
    const { url } = open('/alerts')
    await heading('Alerts')
    act(() => onlineManager.setOnline(false))
    expect(await heading('Alerts')).toBeInTheDocument()
    expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument()
    expect(url()).toBe('/alerts')
  })

  it('opened offline, shows a notice instead of the app, and the screen once back online', async () => {
    act(() => onlineManager.setOnline(false))
    const { url } = open('/alerts')
    expect(await screen.findByText(OFFLINE)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Alerts' })).not.toBeInTheDocument()
    expect(url()).toBe('/alerts')
    // Pit, offline, and nothing else: no hint, no button (it clears itself).
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="offline"]')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByRole('button')).toBeNull()
    act(() => onlineManager.setOnline(true))
    expect(await heading('Alerts')).toBeInTheDocument()
  })

  it('opened offline after an earlier visit, opens the shell with the screen’s own offline state (§6.13)', async () => {
    open('/alerts')
    await heading('Alerts')
    cleanup()
    act(() => onlineManager.setOnline(false))
    open('/alerts')
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(await screen.findByText("You're offline")).toBeInTheDocument()
    expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument()
  })

  it('forgets the earlier visit once the session is gone, so opening offline shows the notice again', async () => {
    open('/alerts')
    await heading('Alerts')
    cleanup()
    auth.set(null)
    open('/alerts')
    await heading('Welcome to PromptPit')
    cleanup()
    act(() => onlineManager.setOnline(false))
    open('/alerts')
    expect(await screen.findByText(OFFLINE)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })

  it('does not keep the screen offline for an account that is not onboarded', async () => {
    auth.set({ ...INFO, onboarded: false })
    open('/onboarding')
    await heading('Set up your profile')
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(OFFLINE)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Set up your profile' })).not.toBeInTheDocument()
  })

  it.each(['/welcome?next=//evil.com', '/welcome?next=%2F%2Fevil.com'])(
    'sends a signed-in visitor of %s to the feed, not to another site',
    async (path) => {
      const { url } = open(path)
      await heading('Feed')
      expect(url()).toBe('/')
    },
  )
})

/** The field is marked invalid and its description includes the message on screen. */
function expectInvalid(label: string, message: string) {
  const field = screen.getByLabelText(label)
  expect(field).toHaveAttribute('aria-invalid', 'true')
  expect(field).toHaveAccessibleDescription(expect.stringContaining(message))
}
const expectValid = (label: string) => expect(screen.getByLabelText(label)).not.toHaveAttribute('aria-invalid')

describe('failing fields', () => {
  beforeEach(() => {
    auth.set(null)
  })

  it('marks only the empty field, and nothing before a submit', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    expectValid('Email')
    expectValid('Password')
    await type('Email', 'maya@example.test')
    await press('Sign in')
    expectInvalid('Password', 'Fill in every field.')
    expectValid('Email')
  })

  it('marks both sign-in fields for wrong credentials, and none for a rate limit', async () => {
    // msw tries the handler added last first.
    server.use(http.post(`*${PATHS.signIn}`, () => failure(429, 'rate_limited'), { once: true }))
    server.use(http.post(`*${PATHS.signIn}`, () => failure(401, 'unauthenticated', 'bad_credentials'), { once: true }))
    open('/welcome')
    await heading('Welcome to PromptPit')
    await fillSignIn()
    await press('Sign in')
    await waitFor(() => expectInvalid('Email', "That email and password don't match."))
    expectInvalid('Password', "That email and password don't match.")
    await press('Sign in')
    await waitFor(() => expect(alertMessage()).toHaveTextContent('Too many attempts.'))
    expectValid('Email')
    expectValid('Password')
  })

  it.each([
    [403, 'forbidden', 'bad_invite', 'Invite code', "That invite code doesn't match."],
    [409, 'conflict', 'email_taken', 'Email', "There's already an account with this email."],
    [400, 'invalid_input', 'weak_password', 'Password', 'Use at least 8 characters.'],
  ])('%i %s %s marks %s', async (status, code, reason, label, message) => {
    server.use(http.post(`*${PATHS.signUp}`, () => failure(status, code, reason)))
    open('/welcome/create')
    await heading('Create account')
    await fillCreate()
    await press('Create account')
    await waitFor(() => expectInvalid(label, message))
    for (const other of ['Name', 'Email', 'Password', 'Invite code']) if (other !== label) expectValid(other)
    // The hint stays part of the description.
    if (label === 'Password') expect(screen.getByLabelText(label)).toHaveAccessibleDescription(/At least 8 characters\./)
  })

  it('refuses a password over 128 characters with its own message', async () => {
    open('/welcome/create')
    await heading('Create account')
    await type('Name', 'Maya Rosen')
    await type('Email', 'maya@example.test')
    await userEvent.click(screen.getByLabelText('Password'))
    await userEvent.paste('x'.repeat(129))
    await type('Invite code', 'cohort')
    await press('Create account')
    expectInvalid('Password', 'Use 128 characters or fewer for your password.')
    expect(posts(PATHS.signUp)).toHaveLength(0)
  })

  it('accepts a password of exactly 128 characters', async () => {
    open('/welcome/create')
    await heading('Create account')
    await type('Name', 'Maya Rosen')
    await type('Email', 'maya@example.test')
    await userEvent.click(screen.getByLabelText('Password'))
    await userEvent.paste('x'.repeat(128))
    await type('Invite code', 'cohort')
    await press('Create account')
    await heading('Set up your profile')
  })

  it('asks onboarding only for the handle, bio and GitHub username, with the hints', async () => {
    auth.set({ ...INFO, onboarded: false })
    open('/onboarding')
    await heading('Set up your profile')
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Website')).not.toBeInTheDocument()
    expect(screen.getByLabelText('GitHub username')).toHaveAccessibleDescription('Also sets your avatar.')
    expect(screen.getByLabelText('Handle')).toHaveAccessibleDescription(
      '3 to 30 lowercase letters, digits or hyphens.',
    )
    // The title is the ordinary one, not the display size of the sign-in pages.
    expect(screen.getByRole('heading', { level: 1 })).toHaveClass('text-title')
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveClass('display-title')
  })

  it('counts the bio and turns the count red past the limit', async () => {
    auth.set({ ...INFO, onboarded: false })
    open('/onboarding')
    await heading('Set up your profile')
    await userEvent.click(screen.getByLabelText('Short bio'))
    await userEvent.paste('x'.repeat(160))
    const count = await screen.findByText('160 of 160 characters')
    expect(count).not.toHaveClass('text-danger')
    await userEvent.paste('x')
    expect(await screen.findByText('161 of 160 characters')).toHaveClass('text-danger')
  })

  it('marks the failing onboarding field', async () => {
    auth.set({ ...INFO, onboarded: false })
    open('/onboarding')
    await heading('Set up your profile')
    await userEvent.click(screen.getByLabelText('Short bio'))
    await userEvent.paste('x'.repeat(161))
    await press('Finish setup')
    expectInvalid('Short bio', 'Use 160 characters or fewer for your bio.')
    expectValid('Handle')
    await userEvent.clear(screen.getByLabelText('Short bio'))
    await type('GitHub username', '-nope')
    await press('Finish setup')
    expectInvalid('GitHub username', "That isn't a GitHub username.")
    expectValid('Short bio')
    await userEvent.clear(screen.getByLabelText('Handle'))
    await press('Finish setup')
    expectInvalid('Handle', 'Use 3 to 30 lowercase letters, digits or hyphens.')
    expectValid('GitHub username')
  })
})

describe('/welcome', () => {
  beforeEach(() => {
    auth.set(null)
  })

  it.each([
    [401, 'unauthenticated', 'bad_credentials', "That email and password don't match."],
    [429, 'rate_limited', undefined, 'Too many attempts. Try again later.'],
  ])('shows the message for %i %s', async (status, code, reason, message) => {
    server.use(http.post(`*${PATHS.signIn}`, () => failure(status, code, reason)))
    open('/welcome')
    await heading('Welcome to PromptPit')
    await fillSignIn()
    await press('Sign in')
    await waitFor(() => expect(alertMessage()).toHaveTextContent(message))
    expectFree(screen.getByRole('button', { name: 'Sign in' }))
  })

  it('shows no idle notice for a plain visit', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    expect(screen.queryByText(IDLE)).toBeNull()
  })

  it('shows the idle notice after an idle sign-out, until someone signs in', async () => {
    localStorage.setItem('pp.idleOut', String(Date.now()))
    open('/welcome')
    await heading('Welcome to PromptPit')
    expect(screen.getByRole('status')).toHaveTextContent(IDLE)
    auth.set(null)
    await fillSignIn()
    auth.set(INFO)
    await press('Sign in')
    await heading('Feed')
    expect(localStorage.getItem('pp.idleOut')).toBeNull()
  })

  it('asks for both fields without sending', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    await press('Sign in')
    expect(alertMessage()).toHaveTextContent('Fill in every field.')
    expect(posts(PATHS.signIn)).toHaveLength(0)
  })

  it('explains the admin reset behind "Forgot password?"', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    const note = screen.getByText(/There's no email reset yet. Ask your course admin/)
    expect(note).not.toBeVisible()
    await press('Forgot password?')
    expect(note).toBeVisible()
  })

  it('switches to Hebrew and back', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    await press('עברית')
    expect(await screen.findByRole('button', { name: 'כניסה' })).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('rtl')
    await press('English')
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})

describe('/welcome/create and onboarding', () => {
  beforeEach(() => {
    auth.set(null)
  })

  it('creates an account, prefills the handle and finishes at next', async () => {
    const { url } = open('/welcome/create?next=%2Falerts')
    await heading('Create account')
    await fillCreate()
    await press('Create account')
    await heading('Set up your profile')
    expect(url()).toBe('/onboarding?next=%2Falerts')
    expect(posts(PATHS.signUp)[0]?.body).toEqual({
      name: 'Maya Rosen',
      email: 'maya@example.test',
      password: 'password-1',
      inviteCode: 'cohort',
    })
    expect(screen.getByLabelText('Handle')).toHaveValue('maya')
    await type('Short bio', 'Hello')
    await press('Finish setup')
    await heading('Alerts')
    expect(url()).toBe('/alerts')
    expect(posts(PATHS.onboarding)[0]?.body).toEqual({
      handle: 'maya',
      bio: 'Hello',
      githubUsername: '',
      locale: 'en',
    })
  })

  it('calls sign-up once for a double click', async () => {
    open('/welcome/create')
    await heading('Create account')
    await fillCreate()
    await userEvent.dblClick(screen.getByRole('button', { name: 'Create account' }))
    await heading('Set up your profile')
    expect(posts(PATHS.signUp)).toHaveLength(1)
  })

  it.each([
    [403, 'forbidden', 'bad_invite', "That invite code doesn't match. Ask your course admin for the current one."],
    [
      409,
      'conflict',
      'email_taken',
      "There's already an account with this email. Sign in instead, with your password or the GitHub or Google button.",
    ],
    [400, 'invalid_input', 'weak_password', 'Use at least 8 characters.'],
  ])('shows the message for %i %s %s', async (status, code, reason, message) => {
    server.use(http.post(`*${PATHS.signUp}`, () => failure(status, code, reason)))
    open('/welcome/create')
    await heading('Create account')
    await fillCreate()
    await press('Create account')
    await waitFor(() => expect(alertMessage()).toHaveTextContent(message))
  })

  it('does not send a short password', async () => {
    open('/welcome/create')
    await heading('Create account')
    await fillCreate('short')
    await press('Create account')
    expect(alertMessage()).toHaveTextContent('Use at least 8 characters.')
    expect(posts(PATHS.signUp)).toHaveLength(0)
  })

  it('shows a taken handle, and refuses a bad one without sending', async () => {
    auth.set({ ...INFO, onboarded: false })
    server.use(http.post(`*${PATHS.onboarding}`, () => failure(409, 'conflict', 'handle_taken')))
    open('/onboarding')
    await heading('Set up your profile')
    await press('Finish setup')
    await waitFor(() => expect(alertMessage()).toHaveTextContent('That handle is taken. Try another.'))
    await userEvent.clear(screen.getByLabelText('Handle'))
    await type('Handle', 'a b')
    await press('Finish setup')
    expect(alertMessage()).toHaveTextContent('Use 3 to 30 lowercase letters, digits or hyphens.')
    expect(posts(PATHS.onboarding)).toHaveLength(1)
  })
})

describe("a form's own button while its request is on its way", () => {
  it.each([
    { path: '/welcome', title: 'Welcome to PromptPit', route: PATHS.signIn, name: 'Sign in', field: 'Password', fill: () => fillSignIn() },
    { path: '/welcome/create', title: 'Create account', route: PATHS.signUp, name: 'Create account', field: 'Password', fill: () => fillCreate() },
    { path: '/onboarding', title: 'Set up your profile', route: PATHS.onboarding, name: 'Finish setup', field: 'GitHub username', fill: async () => {} },
  ])('$path keeps the focus on the pressed button and takes no second submit', async ({ path, title, route, name, field, fill }) => {
    auth.set(path === '/onboarding' ? { ...INFO, onboarded: false } : null)
    const answer = hold('post', route, () => failure(429, 'rate_limited') as HttpResponse<object>)
    open(path)
    await heading(title)
    await fill()
    await press(name)
    const button = () => screen.getByRole('button', { name })
    await waitFor(() => expect(posts(route)).toHaveLength(1))
    expectHeld(button(), SUBMIT_HOVER)
    expect(button()).toHaveFocus()
    await userEvent.click(button())
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    await userEvent.type(screen.getByLabelText(field), '{Enter}')
    expect(posts(route)).toHaveLength(1)
    act(() => button().focus())
    answer()
    await waitFor(() => expectFree(button()))
    expect(button()).toHaveFocus()
  })
})

describe('GitHub and Google', () => {
  const PROVIDER_URL = 'https://provider.test/authorize?client_id=x'
  const NO_ACCOUNT = 'No account yet. Create one with the cohort code.'
  const FAILED = "Sign-in didn't finish. Try again."
  const BAD_INVITE = "That invite code doesn't match."
  const BLOCKED = 'This account is blocked. Ask your course admin.'
  const realLocation = window.location
  const assign = vi.fn()

  beforeEach(() => {
    auth.set(null)
    assign.mockReset()
    // jsdom cannot navigate. `href` stays: relative requests are resolved against it.
    vi.stubGlobal('location', { href: realLocation.href, origin: realLocation.origin, assign })
    server.use(
      http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: ['github', 'google'] })),
      http.post(`*${PATHS.socialStart}`, () => HttpResponse.json({ url: PROVIDER_URL, redirect: true })),
    )
  })
  afterEach(() => {
    // Not unstubAllGlobals: the setup file's stubs have to survive.
    vi.stubGlobal('location', realLocation)
  })

  const provider = (name: 'GitHub' | 'Google') => screen.getByRole('button', { name: `Continue with ${name}` })
  const loaded = () => screen.findByRole('button', { name: 'Continue with GitHub' })
  const starts = () => posts(PATHS.socialStart)
  const placeholder = () => document.querySelector('[data-slot="social-placeholder"]')
  const pageshow = (persisted: boolean) =>
    act(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted })))

  // SIGN-IN.md §3: the provider row sits under the form's own button on both pages.
  it('Sign in: the form, then the divider and the providers', async () => {
    open('/welcome')
    await loaded()
    inOrder(
      screen.getByLabelText('Email'),
      screen.getByLabelText('Password'),
      screen.getByRole('button', { name: 'Sign in' }),
      screen.getByText('or'),
      provider('GitHub'),
      provider('Google'),
    )
  })

  it('Create account: invite code, name, email and password, the submit, then the divider and the providers', async () => {
    open('/welcome/create')
    await loaded()
    inOrder(
      screen.getByLabelText('Invite code'),
      screen.getByLabelText('Name'),
      screen.getByLabelText('Email'),
      screen.getByLabelText('Password'),
      screen.getByRole('button', { name: 'Create account' }),
      screen.getByText('or'),
      provider('GitHub'),
      provider('Google'),
    )
  })

  it.each(['/welcome', '/welcome/create'])('%s shows no buttons and no divider without providers', async (path) => {
    server.use(http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: [] })))
    open(path)
    await screen.findByLabelText('Password')
    await waitFor(() => expect(seen.some((r) => r.path === PATHS.providers)).toBe(true))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument()
    expect(screen.queryByText('or')).not.toBeInTheDocument()
    expect(placeholder()).toBeNull()
    expect(retryButton()).not.toBeInTheDocument()
  })

  const retryButton = () => screen.queryByRole('button', { name: 'Try GitHub and Google again' })
  const findRetry = () => screen.findByRole('button', { name: 'Try GitHub and Google again' })
  /** The first request is a network blip; the ones after it get the usual answer. */
  const blip = () => server.use(http.get(`*${PATHS.providers}`, () => HttpResponse.error(), { once: true }))

  it.each([
    ['/welcome', 'Sign in', ['Email', 'Password']],
    ['/welcome/create', 'Create account', ['Invite code', 'Name', 'Email', 'Password']],
  ])('%s: after a failed load the person can ask again, and the buttons come under the form', async (path, name, labels) => {
    blip()
    open(path)
    const retry = await findRetry()
    const submit = screen.getByRole('button', { name })
    const fields = labels.map((label) => screen.getByLabelText(label))
    const form = submit.closest('form')!
    const slotOf = (element: Element) => [...form.children].findIndex((child) => child.contains(element))
    const slots = [...fields, submit].map(slotOf)
    inOrder(...fields, submit, retry)
    expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument()
    await userEvent.click(retry)
    await loaded()
    inOrder(...fields, submit, screen.getByText('or'), provider('GitHub'), provider('Google'))
    expect([...fields, submit].map(slotOf)).toEqual(slots)
    expect(retryButton()).not.toBeInTheDocument()
    // Asking is not sending the form.
    expect(posts(PATHS.signIn)).toHaveLength(0)
    expect(posts(PATHS.signUp)).toHaveLength(0)
  })

  it('keeps offering to ask again after a second failure', async () => {
    server.use(http.get(`*${PATHS.providers}`, () => HttpResponse.error()))
    open('/welcome')
    await userEvent.click(await findRetry())
    await waitFor(() => expect(seen.filter((r) => r.path === PATHS.providers)).toHaveLength(2))
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)))
    expect(retryButton()).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument()
    expect(placeholder()).toBeNull()
  })

  it('still asks for the invite code on buttons that came late', async () => {
    blip()
    open('/welcome/create')
    await userEvent.click(await findRetry())
    await userEvent.click(await loaded())
    expectInvalid('Invite code', 'Enter the invite code first.')
    expect(starts()).toHaveLength(0)
    await type('Invite code', 'cohort')
    await userEvent.click(provider('GitHub'))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(PROVIDER_URL))
    expect(starts()[0]?.body).toMatchObject({ requestSignUp: true, additionalData: { inviteCode: 'cohort' } })
  })

  it('puts recovered buttons in their usual place on the next screen', async () => {
    blip()
    open('/welcome')
    await userEvent.click(await findRetry())
    await loaded()
    await userEvent.click(screen.getByRole('link', { name: 'Create account' }))
    await heading('Create account')
    inOrder(
      screen.getByLabelText('Invite code'),
      screen.getByLabelText('Name'),
      screen.getByRole('button', { name: 'Create account' }),
      screen.getByText('or'),
      provider('GitHub'),
    )
  })

  it('offers to ask again in Hebrew', async () => {
    await initI18n('he')
    blip()
    open('/welcome')
    expect(await screen.findByRole('button', { name: 'ניסיון נוסף עם GitHub ו-Google' })).toBeInTheDocument()
  })

  it.each([
    ['/welcome', 'Email'],
    ['/welcome/create', 'Name'],
  ])('%s holds the place of the buttons while they load, so the fields do not move', async (path, label) => {
    const answer = hold('get', PATHS.providers, () => HttpResponse.json({ providers: ['github', 'google'] }))
    open(path)
    const field = await screen.findByLabelText(label)
    const form = field.closest('form')!
    const slotOf = (element: Element) => [...form.children].findIndex((child) => child.contains(element))
    const standIn = placeholder()!
    expect(standIn).toHaveAttribute('aria-hidden', 'true')
    // Two buttons' worth and the divider's line.
    expect(standIn.querySelectorAll('.h-12.rounded-pill')).toHaveLength(2)
    expect(standIn.children).toHaveLength(3)
    inOrder(field, screen.getByRole('button', { name: path === '/welcome' ? 'Sign in' : 'Create account' }), standIn)
    if (path === '/welcome/create') inOrder(screen.getByLabelText('Invite code'), standIn)
    const [heldSlot, fieldSlot] = [slotOf(standIn), slotOf(field)]
    await type(label, 'x')
    answer()
    expect(slotOf(await loaded())).toBe(heldSlot)
    expect(placeholder()).toBeNull()
    expect(slotOf(field)).toBe(fieldSlot)
    expect(screen.getByLabelText(label)).toBe(field)
    expect(field).toHaveValue('x')
  })

  it('asks for the providers while the session is still being read', async () => {
    server.use(http.get(`*${PATHS.session}`, () => new Promise<never>(() => {})))
    open('/welcome')
    expect(await screen.findByRole('status', { name: 'Loading' })).toBeInTheDocument()
    await waitFor(() => expect(seen.some((r) => r.path === PATHS.providers)).toBe(true))
  })

  it('a failed provider list leaves no buttons, and email sign-in works', async () => {
    server.use(http.get(`*${PATHS.providers}`, () => failure(500, 'server_error')))
    const { url } = open('/welcome?next=%2Falerts')
    await heading('Welcome to PromptPit')
    await waitFor(() => expect(placeholder()).toBeNull(), { timeout: 5000 })
    expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument()
    expect(screen.queryByText('or')).not.toBeInTheDocument()
    await fillSignIn()
    await press('Sign in')
    await heading('Alerts')
    expect(url()).toBe('/alerts')
  })

  it.each([
    ['/welcome', PATHS.signIn, 'Sign in', () => fillSignIn()],
    ['/welcome/create', PATHS.signUp, 'Create account', () => fillCreate()],
  ])('%s holds the provider buttons while the form is being sent', async (path, route, submit, fill) => {
    server.use(http.post(`*${route}`, () => new Promise<never>(() => {})))
    open(path)
    await loaded()
    await fill()
    await press(submit)
    expectHeld(provider('GitHub'))
    expectHeld(provider('Google'))
    await userEvent.click(provider('GitHub'))
    expect(starts()).toHaveLength(0)
  })

  const noButtonsNorPlace = async () => {
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)))
    expect(placeholder()).toBeNull()
    expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument()
  }
  const listRequests = () => seen.filter((r) => r.path === PATHS.providers)

  it('after a failed load, neither focus nor another screen brings the place or the buttons back', async () => {
    const answer = hold('get', PATHS.providers, () => HttpResponse.json({ providers: ['github', 'google'] }))
    server.use(http.get(`*${PATHS.providers}`, () => failure(404, 'not_found'), { once: true }))
    open('/welcome')
    await heading('Welcome to PromptPit')
    await waitFor(() => expect(placeholder()).toBeNull())
    // Away to a password manager and back, with a second answer still on its way.
    act(() => focusManager.setFocused(false))
    act(() => focusManager.setFocused(true))
    await noButtonsNorPlace()
    answer()
    await noButtonsNorPlace()
    await userEvent.click(screen.getByRole('link', { name: 'Create account' }))
    await heading('Create account')
    await noButtonsNorPlace()
    expect(listRequests()).toHaveLength(1)
  })

  it('opened offline, reconnecting puts no buttons above the form', async () => {
    act(() => onlineManager.setOnline(false))
    open('/welcome')
    await heading('Welcome to PromptPit')
    await noButtonsNorPlace()
    act(() => onlineManager.setOnline(true))
    await noButtonsNorPlace()
    await heading('Welcome to PromptPit')
    await noButtonsNorPlace()
    // They are one press away.
    await userEvent.click(await findRetry())
    await loaded()
  })

  it('keeps buttons already shown through a lost connection', async () => {
    open('/welcome')
    const github = await loaded()
    act(() => onlineManager.setOnline(false))
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)))
    expect(provider('GitHub')).toBe(github)
    await userEvent.click(github)
    expect(await screen.findByText(OFFLINE)).toBeInTheDocument()
    expect(starts()).toHaveLength(0)
    act(() => onlineManager.setOnline(true))
    expect(provider('GitHub')).toBe(github)
  })

  it('keeps holding the place when the connection drops during the first load', async () => {
    const answer = hold('get', PATHS.providers, () => HttpResponse.json({ providers: ['github', 'google'] }))
    open('/welcome')
    await heading('Welcome to PromptPit')
    await waitFor(() => expect(listRequests()).toHaveLength(1))
    act(() => onlineManager.setOnline(false))
    expect(placeholder()).not.toBeNull()
    act(() => onlineManager.setOnline(true))
    answer()
    await loaded()
  })

  it('leaves the empty message regions readable to a screen reader', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    // `display: none` would take a region out of the accessibility tree until it has text.
    for (const region of screen.getAllByRole('alert')) {
      expect(region).toHaveClass('empty:sr-only')
      expect(region).not.toHaveClass('empty:hidden')
    }
  })

  it.each(['/welcome', '/welcome/create'])('%s: the message region is there before the message', async (path) => {
    server.use(http.post(`*${PATHS.socialStart}`, () => failure(429, 'rate_limited')))
    open(path)
    await loaded()
    if (path === '/welcome/create') await type('Invite code', 'cohort')
    // A region that arrives together with its text is not reliably announced.
    const regions = screen.getAllByRole('alert')
    await userEvent.click(provider('GitHub'))
    expect(regions).toContain(await screen.findByText('Too many attempts. Try again later.'))
  })

  it('shows only the configured provider', async () => {
    server.use(http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: ['google'] })))
    open('/welcome')
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue with GitHub' })).not.toBeInTheDocument()
  })

  it('Sign in starts without asking to create an account, then leaves for the provider', async () => {
    open('/welcome?next=%2Falerts')
    await userEvent.click(await loaded())
    await waitFor(() => expect(assign).toHaveBeenCalledWith(PROVIDER_URL))
    expect(starts()).toHaveLength(1)
    expect(starts()[0]?.body).toEqual({
      provider: 'github',
      callbackURL: '/alerts',
      errorCallbackURL: '/welcome?next=%2Falerts',
    })
  })

  it('asks for the invite code on the code field and calls nothing', async () => {
    open('/welcome/create')
    await userEvent.click(await loaded())
    expectInvalid('Invite code', 'Enter the invite code first.')
    for (const other of ['Name', 'Email', 'Password']) expectValid(other)
    await type('Invite code', '   ')
    await userEvent.click(provider('Google'))
    expect(starts()).toHaveLength(0)
    expect(assign).not.toHaveBeenCalled()
  })

  it("keeps \"Fill in every field.\" for Create account's own submit", async () => {
    open('/welcome/create')
    await loaded()
    await press('Create account')
    expectInvalid('Invite code', 'Fill in every field.')
    expectInvalid('Name', 'Fill in every field.')
  })

  it('Create account sends the code once, then leaves for the provider', async () => {
    open('/welcome/create?next=%2Falerts')
    await loaded()
    await type('Invite code', ' cohort ')
    await userEvent.click(provider('Google'))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(PROVIDER_URL))
    expect(assign).toHaveBeenCalledTimes(1)
    expect(starts()).toHaveLength(1)
    expect(starts()[0]?.body).toEqual({
      provider: 'google',
      callbackURL: '/alerts',
      errorCallbackURL: '/welcome/create?next=%2Falerts',
      requestSignUp: true,
      additionalData: { inviteCode: 'cohort' },
    })
    expect(posts(PATHS.signUp)).toHaveLength(0)
  })

  it('two quick presses start once and hold every button (Review focus 4)', async () => {
    open('/welcome')
    await userEvent.dblClick(await loaded())
    await userEvent.click(provider('Google'))
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
    expect(starts()).toHaveLength(1)
    expectHeld(provider('GitHub'))
    expectHeld(provider('Google'))
    expectHeld(screen.getByRole('button', { name: 'Sign in' }), SUBMIT_HOVER)
  })

  it('works again when Back restores the frozen screen (Review focus 3)', async () => {
    open('/welcome')
    await userEvent.click(await loaded())
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
    expectHeld(provider('GitHub'))
    pageshow(true)
    expectFree(provider('GitHub'))
    expectFree(provider('Google'))
    expectFree(screen.getByRole('button', { name: 'Sign in' }))
    await userEvent.click(provider('Google'))
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(2))
  })

  it('the pageshow of a first load does not release a start in flight', async () => {
    const answer = hold('post', PATHS.socialStart, () => HttpResponse.json({ url: PROVIDER_URL }))
    open('/welcome')
    await userEvent.click(await loaded())
    pageshow(false)
    expectHeld(provider('GitHub'))
    await userEvent.click(provider('Google'))
    answer()
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
    expect(starts()).toHaveLength(1)
  })

  it('shows a refused invite code on the code field and stays', async () => {
    server.use(http.post(`*${PATHS.socialStart}`, () => failure(403, 'forbidden', 'bad_invite')))
    open('/welcome/create')
    await loaded()
    await type('Invite code', 'wrong')
    await userEvent.click(provider('GitHub'))
    await waitFor(() => expectInvalid('Invite code', BAD_INVITE))
    for (const other of ['Name', 'Email', 'Password']) expectValid(other)
    inOrder(screen.getByLabelText('Invite code'), screen.getByText(new RegExp(BAD_INVITE)), provider('GitHub'))
    expectFree(provider('GitHub'))
    expect(assign).not.toHaveBeenCalled()
  })

  it.each(['/welcome', '/welcome/create'])(
    '%s keeps the focus on the pressed button while it is held and after a refusal',
    async (path) => {
      const answer = hold('post', PATHS.socialStart, () => failure(403, 'forbidden', 'bad_invite') as HttpResponse<object>)
      open(path)
      await loaded()
      if (path === '/welcome/create') await type('Invite code', 'wrong')
      await userEvent.click(provider('GitHub'))
      await waitFor(() => expect(starts()).toHaveLength(1))
      expectHeld(provider('GitHub'))
      expect(provider('GitHub')).toHaveFocus()
      // Pressing again, by pointer or by key, does nothing.
      await userEvent.click(provider('GitHub'))
      await userEvent.keyboard('{Enter}')
      await userEvent.keyboard(' ')
      await userEvent.click(provider('Google'))
      expect(starts()).toHaveLength(1)
      act(() => provider('GitHub').focus())
      answer()
      await waitFor(() => expectFree(provider('GitHub')))
      expect(provider('GitHub')).toHaveFocus()
    },
  )

  it.each(['/welcome', '/welcome/create'])('%s draws the language toggle as a violet link, 44 px tall', async (path) => {
    open(path)
    await loaded()
    const toggle = screen.getByRole('button', { name: 'עברית' })
    expect(toggle).toHaveClass('text-brand-text', 'h-11')
    expect(toggle).not.toHaveClass('text-ink')
  })

  it.each([
    ['/welcome', PATHS.signIn, () => fillSignIn()],
    ['/welcome/create', PATHS.signUp, () => fillCreate()],
  ])('%s: Enter in a field sends nothing while a provider start is on its way', async (path, route, fill) => {
    hold('post', PATHS.socialStart, () => HttpResponse.json({ url: PROVIDER_URL }))
    open(path)
    await loaded()
    await fill()
    await userEvent.click(provider('GitHub'))
    await userEvent.type(screen.getByLabelText('Password'), '{Enter}')
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)))
    expect(posts(route)).toHaveLength(0)
  })

  it('shows a rate limit above the buttons and keeps them usable', async () => {
    server.use(http.post(`*${PATHS.socialStart}`, () => failure(429, 'rate_limited')))
    open('/welcome')
    await userEvent.click(await loaded())
    const message = await screen.findByText('Too many attempts. Try again later.')
    inOrder(message, provider('GitHub'))
    expectFree(provider('GitHub'))
    expectValid('Email')
  })

  it.each([
    ['access_denied', 'Sign-in was cancelled.'],
    ['signup_disabled', NO_ACCOUNT],
    ['account_not_linked', 'There is already an account with this email. Sign in with your password, then connect it in Settings.'],
    ['email_not_found', 'That account has no verified email address. Use another way to sign in.'],
    ['email_not_verified', 'That account has no verified email address. Use another way to sign in.'],
    ['BAD_INVITE', BAD_INVITE],
    ['BANNED_USER', BLOCKED],
    ['banned', BLOCKED],
    ['account_already_linked_to_different_user', 'That sign-in is already connected to another account.'],
    ['sign_in_failed', FAILED],
    ['__proto__', FAILED],
  ])('?error=%s shows its message', async (code, message) => {
    open(`/welcome?error=${code}`)
    await heading('Welcome to PromptPit')
    expect(screen.getByText(message, { exact: false })).toBeInTheDocument()
  })

  it('renders nothing from a hand-edited address (Review focus 5)', async () => {
    const hostile = '<img src=x>'
    open(`/welcome?error=${encodeURIComponent(hostile)}&error_description=${encodeURIComponent('Call 555-0100')}`)
    await loaded()
    expect(screen.getByText(FAILED)).toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain('img src')
    expect(document.body.innerHTML).not.toContain('&lt;img')
    expect(document.body.textContent).not.toContain('555-0100')
    expect(document.title).not.toContain('img')
  })

  it.each(['//evil.test', 'https://evil.test/'])('passes ?next=%s on as the feed', async (next) => {
    open(`/welcome?next=${encodeURIComponent(next)}`)
    await userEvent.click(await loaded())
    await waitFor(() => expect(starts()).toHaveLength(1))
    expect(starts()[0]?.body).toMatchObject({ callbackURL: '/', errorCallbackURL: '/welcome?next=%2F' })
  })

  it('links the no-account message to Create account, keeping next', async () => {
    const { url } = open('/welcome?next=%2Falerts&error=signup_disabled')
    await userEvent.click(await screen.findByRole('link', { name: NO_ACCOUNT }))
    await heading('Create account')
    expect(url()).toBe('/welcome/create?next=%2Falerts')
    expect(screen.queryByText(NO_ACCOUNT)).not.toBeInTheDocument()
  })

  it('marks the code field for ?error=BAD_INVITE on Create account', async () => {
    open('/welcome/create?error=BAD_INVITE')
    await heading('Create account')
    expectInvalid('Invite code', BAD_INVITE)
    expectValid('Name')
  })

  it('drops the message from the address once another attempt is made', async () => {
    open('/welcome?error=access_denied')
    await heading('Welcome to PromptPit')
    await press('Sign in')
    expect(screen.queryByText('Sign-in was cancelled.')).not.toBeInTheDocument()
    expect(alertMessage()).toHaveTextContent('Fill in every field.')
  })

  it('drops the form message when a provider is pressed', async () => {
    open('/welcome')
    await loaded()
    await press('Sign in')
    expect(alertMessage()).toHaveTextContent('Fill in every field.')
    await userEvent.click(provider('GitHub'))
    expect(screen.queryByText('Fill in every field.')).not.toBeInTheDocument()
  })

  it('tells a blocked account so after an email sign-in', async () => {
    server.use(http.post(`*${PATHS.signIn}`, () => failure(403, 'forbidden', 'blocked')))
    open('/welcome')
    await heading('Welcome to PromptPit')
    await fillSignIn()
    await press('Sign in')
    await waitFor(() => expect(alertMessage()).toHaveTextContent(BLOCKED))
  })

  it('reads in Hebrew', async () => {
    open('/welcome?error=signup_disabled')
    await loaded()
    await press('עברית')
    expect(await screen.findByRole('button', { name: 'כניסה עם GitHub' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'כניסה עם Google' })).toBeInTheDocument()
    expect(screen.getByText('או')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'אין עדיין חשבון. אפשר ליצור אחד עם קוד המחזור.' })).toBeInTheDocument()
  })
})

// The page and the card of the two sign-in pages (SIGN-IN.md §2, §3, §5; SPEC §6.2, §7.6).
describe('the sign-in page and card', () => {
  const PAGES = [
    { path: '/welcome', title: 'Welcome to PromptPit', submit: 'Sign in', route: PATHS.signIn },
    { path: '/welcome/create', title: 'Create account', submit: 'Create account', route: PATHS.signUp },
  ]

  beforeEach(() => {
    auth.set(null)
    server.use(http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: ['github', 'google'] })))
  })

  const provider = (name: 'GitHub' | 'Google') => screen.getByRole('button', { name: `Continue with ${name}` })

  it.each(PAGES)('$path: show/hide switches the password field, keeps the focus and sends nothing', async ({ path, title, route }) => {
    open(path)
    await heading(title)
    const field = screen.getByLabelText('Password')
    await userEvent.type(field, 'password-1')
    const toggle = screen.getByRole('button', { name: 'Show password' })
    // Owner decision 2026-12-10 (WAI-ARIA APG): the name says what a press does next, so there is no pressed state.
    expect(toggle).not.toHaveAttribute('aria-pressed')
    expect(toggle).toHaveAttribute('aria-controls', field.id)
    expect(field).toHaveAttribute('type', 'password')

    await userEvent.click(toggle)
    expect(toggle).toHaveAccessibleName('Hide password')
    expect(toggle).not.toHaveAttribute('aria-pressed')
    expect(field).toHaveAttribute('type', 'text')
    expect(field).toHaveValue('password-1')
    expect(toggle).toHaveFocus()

    // By key too: Enter and Space press the button, and neither sends the form.
    await userEvent.keyboard('{Enter}')
    expect(toggle).toHaveAccessibleName('Show password')
    expect(toggle).not.toHaveAttribute('aria-pressed')
    expect(field).toHaveAttribute('type', 'password')
    expect(toggle).toHaveFocus()
    await userEvent.keyboard(' ')
    expect(field).toHaveAttribute('type', 'text')
    expect(toggle).toHaveAccessibleName('Hide password')
    expect(toggle).toHaveFocus()

    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(posts(route)).toHaveLength(0)
    // A sent form with empty fields would say "Fill in every field.".
    expect(screen.getAllByRole('alert').filter((region) => region.textContent)).toHaveLength(0)
  })

  // The button sits at the field's `end` and the field keeps its room at its `end`: both ends have to be the same side,
  // so the button and the field must read one direction, LTR (the field is LTR in both languages).
  it.each(PAGES.flatMap((page) => [{ ...page, lang: 'en' as const }, { ...page, lang: 'he' as const }]))(
    '$path ($lang): the show/hide button and the field it sits in share one direction, left to right',
    async ({ path, lang }) => {
      await initI18n(lang)
      open(path)
      await screen.findByRole('heading', { level: 1 })
      const field = screen.getByLabelText(lang === 'he' ? 'סיסמה' : 'Password')
      const toggle = screen.getByRole('button', { name: lang === 'he' ? 'הצגת הסיסמה' : 'Show password' })
      expect(toggle).toHaveAttribute('type', 'button')
      expect(field).toHaveAttribute('dir', 'ltr')
      // The nearest element that sets a direction for the button is the field's own box, and it says LTR.
      const box = field.parentElement!
      expect(box).toContainElement(toggle)
      expect(toggle.closest('[dir]')).toBe(box)
      expect(box).toHaveAttribute('dir', 'ltr')
    },
  )

  it('/welcome: a provider message sits under Sign in, just above the buttons', async () => {
    server.use(http.post(`*${PATHS.socialStart}`, () => failure(429, 'rate_limited')))
    open('/welcome')
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with GitHub' }))
    const message = await screen.findByText('Too many attempts. Try again later.')
    inOrder(screen.getByRole('button', { name: 'Sign in' }), message, screen.getByText('or'), provider('GitHub'))
    expect(alertMessage()).toBe(message)
  })

  it('/welcome: a message from the address sits there too, with its link', async () => {
    open('/welcome?error=signup_disabled')
    const link = await screen.findByRole('link', { name: 'No account yet. Create one with the cohort code.' })
    inOrder(screen.getByRole('button', { name: 'Sign in' }), link, await screen.findByText('or'))
  })

  it('/welcome/create: a provider message that is not about the code sits above the buttons, not on the code field', async () => {
    server.use(http.post(`*${PATHS.socialStart}`, () => failure(429, 'rate_limited')))
    open('/welcome/create')
    await screen.findByRole('button', { name: 'Continue with GitHub' })
    await type('Invite code', 'cohort')
    await userEvent.click(provider('GitHub'))
    const message = await screen.findByText('Too many attempts. Try again later.')
    inOrder(screen.getByRole('button', { name: 'Create account' }), message, screen.getByText('or'), provider('GitHub'))
    expect(alertMessage()).toBe(message)
    expectValid('Invite code')
    expect(provider('GitHub')).toHaveFocus()
  })

  it.each([
    ['an empty code', '', null, 'Enter the invite code first.'],
    ['a refused code', 'wrong', 'bad_invite', "That invite code doesn't match."],
  ])('/welcome/create: %s is said on the code field, brought into view, and the focus stays on the button', async (_, code, reason, message) => {
    if (reason) server.use(http.post(`*${PATHS.socialStart}`, () => failure(403, 'forbidden', reason)))
    open('/welcome/create')
    await screen.findByRole('button', { name: 'Continue with GitHub' })
    if (code) await type('Invite code', code)
    const scrolled = vi.mocked(Element.prototype.scrollIntoView)
    scrolled.mockClear()
    await userEvent.click(provider('GitHub'))
    await waitFor(() => expectInvalid('Invite code', message))
    // One message, under the code field, announced once.
    expect(alertMessage()).toHaveTextContent(message)
    inOrder(screen.getByLabelText('Invite code'), alertMessage(), screen.getByLabelText('Name'))
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1))
    expect(scrolled.mock.contexts[0]).toBe(screen.getByLabelText('Invite code'))
    expect(provider('GitHub')).toHaveFocus()
  })

  it.each(PAGES)('$path: the provider row comes after the submit button', async ({ path, submit }) => {
    open(path)
    const github = await screen.findByRole('button', { name: 'Continue with GitHub' })
    inOrder(screen.getByRole('button', { name: submit }), screen.getByText('or'), github, provider('Google'))
    // The brand name is the visible label; the accessible name stays "Continue with ...".
    expect(within(github).getByText('GitHub')).toBeInTheDocument()
    expect(within(provider('Google')).getByText('Google')).toBeInTheDocument()
    // One row of equal buttons.
    expect(github.parentElement).toBe(provider('Google').parentElement)
    expect(github).toHaveClass('flex-1', 'h-12')
  })

  it.each(PAGES)('$path: the card opens with the app icon, named PromptPit, then the title', async ({ path, title }) => {
    open(path)
    const h1 = await heading(title)
    const icon = screen.getByRole('img', { name: 'PromptPit' })
    expect(screen.getByRole('main')).toContainElement(icon)
    inOrder(icon, h1)
    // The Ring P inside is drawn, not named again.
    expect(icon.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(h1).toHaveClass('display-title')
  })

  it.each(PAGES)('$path: Pit and the confetti are decoration, and Pit is never mirrored in Hebrew', async ({ path }) => {
    await initI18n('he')
    open(path)
    await screen.findByRole('heading', { level: 1 })
    expect(document.documentElement.dir).toBe('rtl')
    const pits = [...document.querySelectorAll('svg[data-expression]')]
    // 150 px on phones, 200 px from 640 px, 500 px from 1024 px; Pit walks on the sign-in pages (owner decision 2026-12-11).
    expect(pits.map((pit) => pit.getAttribute('width')).sort()).toEqual(['150', '200', '500'])
    expect(pits.map((pit) => pit.getAttribute('data-expression'))).toEqual(['walk', 'walk', 'walk'])
    for (const pit of pits) {
      expect(pit).toHaveAttribute('aria-hidden', 'true')
      expect(pit).toHaveAttribute('direction', 'ltr')
      expect(screen.getByRole('main')).not.toContainElement(pit as HTMLElement)
      expect(pit.querySelector('[data-pit="extras"]')).toBeNull()
      // Nothing on the way up flips it.
      for (let el: Element | null = pit; el && el !== document.body; el = el.parentElement) {
        expect(el.getAttribute('class') ?? '').not.toMatch(/rtl:|scale-x/)
      }
    }
    const decor = [...document.querySelectorAll('[data-slot="sign-in-decor"]')]
    expect(decor.length).toBeGreaterThan(0)
    for (const layer of decor) {
      expect(layer).toHaveAttribute('aria-hidden', 'true')
      expect(layer).toHaveClass('pointer-events-none')
      expect(layer.querySelectorAll('*').length).toBeGreaterThan(0)
    }
  })

  it('the email and password fields stay left to right in Hebrew', async () => {
    await initI18n('he')
    open('/welcome')
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByLabelText('אימייל')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByLabelText('סיסמה')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByRole('button', { name: 'הצגת הסיסמה' })).toBeInTheDocument()
  })

  it('the language toggle sits on the page, outside the card', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    const toggle = screen.getByRole('button', { name: 'עברית' })
    expect(screen.getByRole('main')).not.toContainElement(toggle)
  })

  it('/welcome: "Forgot password?" comes between the password and Sign in', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    inOrder(
      screen.getByLabelText('Password'),
      screen.getByRole('button', { name: 'Forgot password?' }),
      screen.getByRole('button', { name: 'Sign in' }),
    )
  })

  it('/welcome ends with "No account yet? Create account", keeping next', async () => {
    open('/welcome?next=%2Falerts')
    await heading('Welcome to PromptPit')
    const link = screen.getByRole('link', { name: 'Create account' })
    expect(link).toHaveAttribute('href', '/welcome/create?next=%2Falerts')
    expect(link.parentElement).toHaveTextContent(/^No account yet\?\s*Create account$/)
    inOrder(await screen.findByRole('button', { name: 'Continue with Google' }), link)
  })

  it('/welcome/create ends with "Already have an account? Sign in instead", keeping next', async () => {
    open('/welcome/create?next=%2Falerts')
    await heading('Create account')
    const link = screen.getByRole('link', { name: 'Sign in instead' })
    expect(link).toHaveAttribute('href', '/welcome?next=%2Falerts')
    expect(link.parentElement).toHaveTextContent(/^Already have an account\?\s*Sign in instead$/)
    inOrder(await screen.findByRole('button', { name: 'Continue with Google' }), link)
  })

  it('reads in Hebrew', async () => {
    await initI18n('he')
    open('/welcome')
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByRole('link', { name: 'יצירת חשבון' }).parentElement).toHaveTextContent(/^אין עדיין חשבון\?/)
  })
})

// A callback that cannot say where it started (used or unreadable state, a server failure) lands on /welcome, also
// for someone who is already signed in, as a connect from Settings is.
describe('a failed provider callback that reaches a signed-in person', () => {
  const FAILED = "Sign-in didn't finish. Try again."

  beforeEach(() => {
    server.use(
      http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: ['github', 'google'] })),
      http.get(`*${PATHS.connectedProviders}`, () => HttpResponse.json([{ providerId: 'credential' }])),
    )
  })

  const connectedCard = async () =>
    (await screen.findByRole('heading', { level: 2, name: 'Connected sign-ins' })).closest<HTMLElement>('[data-slot="card"]')!

  it.each([
    ['/welcome?error=sign_in_failed', 'sign_in_failed', FAILED],
    ['/welcome?error=state_mismatch&next=%2Falerts', 'state_mismatch', FAILED],
    ['/welcome/create?error=access_denied', 'access_denied', 'Sign-in was cancelled.'],
  ])('lands %s on Settings, with the message in the connected sign-ins card', async (path, code, message) => {
    const { url } = open(path)
    await heading('Settings')
    expect(url()).toBe(`/settings?error=${code}`)
    expect(await within(await connectedCard()).findByText(message)).toBeInTheDocument()
  })

  it('renders nothing from a hand-edited address', async () => {
    const hostile = '<img src=x>&next=//evil.test'
    const { url } = open(`/welcome?error=${encodeURIComponent(hostile)}&error_description=${encodeURIComponent('Call 555-0100')}`)
    await heading('Settings')
    expect(url()).toBe(`/settings?error=${encodeURIComponent(hostile)}`)
    expect(await within(await connectedCard()).findByText(FAILED)).toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain('img src')
    expect(document.body.innerHTML).not.toContain('&lt;img')
    expect(document.body.textContent).not.toContain('555-0100')
  })

  it('reads in Hebrew', async () => {
    await initI18n('he')
    open('/welcome?error=sign_in_failed')
    expect(await screen.findByText('הכניסה לא הושלמה. אפשר לנסות שוב.')).toBeInTheDocument()
  })

  it('goes through onboarding first for an account that has not finished it', async () => {
    auth.set({ ...INFO, onboarded: false })
    const { url } = open('/welcome?error=sign_in_failed')
    await heading('Set up your profile')
    expect(url()).toBe(`/onboarding?next=${encodeURIComponent('/settings?error=sign_in_failed')}`)
  })

  it('ignores an empty error', async () => {
    const { url } = open('/welcome?error=&next=%2Falerts')
    await heading('Alerts')
    expect(url()).toBe('/alerts')
  })

  it('leaves a person who signs in on that screen going to where they were headed', async () => {
    auth.set(null)
    const { url } = open('/welcome?next=%2Falerts&error=sign_in_failed')
    await heading('Welcome to PromptPit')
    expect(screen.getByText(FAILED)).toBeInTheDocument()
    await fillSignIn()
    await press('Sign in')
    await heading('Alerts')
    expect(url()).toBe('/alerts')
  })

  it('does so too when the session could not be read as the screen opened', async () => {
    auth.set(null)
    server.use(http.get(`*${PATHS.session}`, () => failure(500, 'server_error'), { once: true }))
    server.use(http.get(`*${PATHS.session}`, () => failure(500, 'server_error'), { once: true }))
    const { url } = open('/welcome?next=%2Falerts&error=sign_in_failed')
    await screen.findByRole('heading', { level: 1, name: 'Welcome to PromptPit' }, { timeout: 4000 })
    await fillSignIn()
    await press('Sign in')
    await heading('Alerts')
    expect(url()).toBe('/alerts')
  })
})

describe('signed-in screens', () => {
  it('signs out from onboarding to plain /welcome', async () => {
    auth.set({ ...INFO, onboarded: false })
    const { url } = open('/onboarding?next=%2Falerts')
    await heading('Set up your profile')
    await press('Sign out')
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome')
    expect(posts(PATHS.signOut)).toHaveLength(1)
    expect(posts(PATHS.onboarding)).toHaveLength(0)
  })

  it('signs out from Settings to plain /welcome, and signing in again opens the feed', async () => {
    const { url } = open('/settings')
    await heading('Settings')
    await press('Sign out')
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome')
    await fillSignIn()
    await press('Sign in')
    await heading('Feed')
  })

  it.each(['/u/me', '/u/maya'])('%s, the own profile, links to Settings', async (path) => {
    const { url } = open(path)
    await heading('Profile')
    const link = await screen.findByRole('link', { name: 'Settings' })
    // A visible secondary border: the base class's transparent one has to be merged away.
    expect(link).toHaveClass('border-line-strong')
    expect(link).not.toHaveClass('border-transparent')
    await userEvent.click(link)
    await heading('Settings')
    expect(url()).toBe('/settings')
  })

  it("another person's profile has no Settings link", async () => {
    open('/u/omar')
    await heading('Profile')
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
  })
})
