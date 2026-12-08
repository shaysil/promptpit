// Auth screens, route guard and sign out over the real HTTP data layer, with msw as the server (PLAN M2.11).
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { DataProvider, createHttpDataLayer } from '@/data'
import { INFO, PATHS, failure, fakeAuth, record, server, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'

let auth: ReturnType<typeof fakeAuth>
let seen: Seen[]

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
  await initI18n('en')
  auth = fakeAuth()
  server.use(...auth.handlers)
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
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
    const { url } = open('/alerts')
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
    expect(url()).toBe('/alerts')
  })
})

describe('/welcome', () => {
  beforeEach(() => {
    auth.set(null)
  })

  it.each([
    [401, 'unauthenticated', 'bad_credentials', "That email and password don't match."],
    [429, 'rate_limited', undefined, 'Too many attempts. Wait a minute and try again.'],
  ])('shows the message for %i %s', async (status, code, reason, message) => {
    server.use(http.post(`*${PATHS.signIn}`, () => failure(status, code, reason)))
    open('/welcome')
    await heading('Welcome to PromptPit')
    await fillSignIn()
    await press('Sign in')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(message))
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('asks for both fields without sending', async () => {
    open('/welcome')
    await heading('Welcome to PromptPit')
    await press('Sign in')
    expect(screen.getByRole('alert')).toHaveTextContent('Fill in every field.')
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
    [409, 'conflict', 'email_taken', "There's already an account with this email. Sign in instead."],
    [400, 'invalid_input', 'weak_password', 'Use at least 8 characters.'],
  ])('shows the message for %i %s %s', async (status, code, reason, message) => {
    server.use(http.post(`*${PATHS.signUp}`, () => failure(status, code, reason)))
    open('/welcome/create')
    await heading('Create account')
    await fillCreate()
    await press('Create account')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(message))
  })

  it('does not send a short password', async () => {
    open('/welcome/create')
    await heading('Create account')
    await fillCreate('short')
    await press('Create account')
    expect(screen.getByRole('alert')).toHaveTextContent('Use at least 8 characters.')
    expect(posts(PATHS.signUp)).toHaveLength(0)
  })

  it('shows a taken handle, and refuses a bad one without sending', async () => {
    auth.set({ ...INFO, onboarded: false })
    server.use(http.post(`*${PATHS.onboarding}`, () => failure(409, 'conflict', 'handle_taken')))
    open('/onboarding')
    await heading('Set up your profile')
    await press('Finish setup')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('That handle is taken. Try another.'))
    await userEvent.clear(screen.getByLabelText('Handle'))
    await type('Handle', 'a b')
    await press('Finish setup')
    expect(screen.getByRole('alert')).toHaveTextContent('Use 3 to 30 lowercase letters, digits or hyphens.')
    expect(posts(PATHS.onboarding)).toHaveLength(1)
  })
})

describe('signed-in screens', () => {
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
