// The Settings sections of SPEC §6.11 (PLAN M8.2): profile, language, theme, alerts, install, account. Over the real
// HTTP data layer with msw as the server; the accounts card and connected sign-ins are in settings.test.tsx.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES } from '@shared/chat-api.ts'
import { routes } from '@/app/router'
import { Toaster } from '@/components/ui/sonner'
import { DataProvider, createHttpDataLayer, type AlertPrefs, type DataLayer } from '@/data'
import { INFO, ME, PATHS, data, failure, fakeAuth, record, server, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'

let auth: ReturnType<typeof fakeAuth>
let seen: Seen[]
let alertPrefs: AlertPrefs
let connected: string[]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await import('./SettingsPage')
})
afterAll(() => server.close())
beforeEach(async () => {
  await initI18n('en')
  auth = fakeAuth()
  connected = ['credential']
  alertPrefs = { userId: 'me', like: true, comment: true, friend_request: true, friend_accept: true, friend_post: true, mention: true, listing_saved: true, listing_reviewed: true }
  Element.prototype.scrollIntoView = vi.fn()
  server.use(
    ...auth.handlers,
    http.get(`*${PATHS.connectedProviders}`, () => HttpResponse.json(connected.map((providerId) => ({ providerId })))),
    http.get(`*${PATHS.unread}`, () => data({ count: 0 })),
    http.get(`*${CHAT_ROUTES.privacyPrefs()}`, () => data({ showOnline: true })),
    http.get(`*${PATHS.alertPrefs}`, () => data(alertPrefs)),
    http.patch(`*${PATHS.alertPrefs}`, async ({ request }) => {
      alertPrefs = { ...alertPrefs, ...((await request.json()) as Partial<AlertPrefs>) }
      return data(alertPrefs)
    }),
    http.patch(`*${PATHS.user}`, async ({ request }) => data({ ...ME, ...((await request.json()) as object) })),
    http.post(`*${PATHS.changePassword}`, () => HttpResponse.json({ status: true })),
  )
  seen = record()
})
afterEach(() => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  localStorage.clear()
  document.documentElement.classList.remove('dark')
})

function open(path = '/settings', wrap: (layer: DataLayer) => DataLayer = (layer) => layer) {
  const queryClient = new QueryClient()
  const layer = wrap(createHttpDataLayer({ queryClient, demoEnabled: false }))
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

/** The route of your own profile. */
const MY_USER = PATHS.user.replace(':id', 'me')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))
const asked = (path: string, method?: string) => seen.filter((r) => r.path === path && (!method || r.method === method))
const section = async (name: string) =>
  (await screen.findByRole('heading', { level: 2, name })).closest<HTMLElement>('[data-slot="card"]')!

describe('the page', () => {
  it('is one column of white cards, each with its anchor, in the order of SPEC §6.11', async () => {
    open()
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    const page = document.querySelector('[data-slot="settings"]')!
    expect(page).toHaveClass('max-w-[560px]', 'mx-auto')
    await section('Account')
    const cards = [...page.querySelectorAll('[data-slot="card"]')]
    // No provider is set up here, so no Connected sign-ins card.
    expect(cards.map((c) => c.getAttribute('id'))).toEqual(['profile', 'language', 'theme', 'alerts', 'privacy', 'install', 'account'])
    expect(cards.map((c) => c.querySelector('h2')?.textContent)).toEqual([
      'Profile',
      'Language',
      'Theme',
      'Alerts',
      'Privacy',
      'Install the app',
      'Account',
    ])
    // No demo tools without the local routes, and none for a member's accounts.
    expect(document.getElementById('demo')).toBeNull()
    expect(document.getElementById('accounts')).toBeNull()
  })

  it('moves the focus to the heading of the section the address names, and scrolls to it', async () => {
    open('/settings#theme')
    const heading = await screen.findByRole('heading', { level: 2, name: 'Theme' })
    await waitFor(() => expect(heading).toHaveFocus())
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts.at(-1)).toBe(document.getElementById('theme'))
  })

  it('ignores a hash that names nothing', async () => {
    open('/settings#%')
    await screen.findByRole('heading', { level: 2, name: 'Theme' })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  })
})

describe('profile', () => {
  const nameField = () => screen.findByLabelText('Name')

  it('shows your profile in the form', async () => {
    open()
    const card = await section('Profile')
    expect(await nameField()).toHaveValue('Maya')
    expect(within(card).getByLabelText('Handle')).toHaveValue('maya')
    expect(within(card).getByLabelText('Handle')).toHaveAttribute('dir', 'ltr')
  })

  it('saves only what changed and says so', async () => {
    open()
    await userEvent.clear(await nameField())
    await userEvent.type(screen.getByLabelText('Name'), 'Maya R')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument()
    const patch = asked(MY_USER, 'PATCH')
    expect(patch).toHaveLength(1)
    expect(patch[0]!.body).toEqual({ displayName: 'Maya R' })
    // Typing again clears the message.
    await userEvent.type(screen.getByLabelText('Name'), '!')
    expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()
  })

  it('sends a cleared website and GitHub username as empty strings', async () => {
    server.use(http.get(`*${PATHS.me}`, () => data({ ...INFO, user: { ...ME, website: 'https://maya.dev', githubUsername: 'maya-r' } } as never)))
    open()
    const site = await screen.findByLabelText('Website')
    await waitFor(() => expect(site).toHaveValue('https://maya.dev'))
    await userEvent.clear(site)
    await userEvent.clear(screen.getByLabelText('GitHub username'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Profile saved.')
    expect(asked(MY_USER, 'PATCH')[0]!.body).toEqual({ website: '', githubUsername: '' })
  })

  it('updates you everywhere at once: the GitHub username becomes the avatar in the bar', async () => {
    open()
    await userEvent.type(await screen.findByLabelText('GitHub username'), 'maya-r')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Profile saved.')
    await waitFor(() =>
      expect(document.querySelector('header img, nav img')).toHaveAttribute('src', 'https://github.com/maya-r.png?size=192'),
    )
  })

  it('after saving, the fields show what was kept: "Maya " reads "maya" and sends nothing', async () => {
    open()
    const handle = await screen.findByLabelText('Handle')
    await userEvent.clear(handle)
    await userEvent.type(handle, 'Maya ')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Profile saved.')
    expect(handle).toHaveValue('maya')
    expect(asked(MY_USER, 'PATCH')).toHaveLength(0)
  })

  it('after saving, the fields show what the server returned', async () => {
    open()
    const name = await screen.findByLabelText('Name', { exact: true })
    await userEvent.clear(name)
    await userEvent.type(name, '  Maya R  ')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Profile saved.')
    expect(name).toHaveValue('Maya R')
    expect(asked(MY_USER, 'PATCH')[0]!.body).toEqual({ displayName: 'Maya R' })
  })

  it('checks only the fields that were changed', async () => {
    server.use(http.get(`*${PATHS.me}`, () => data({ ...INFO, user: { ...ME, website: 'ftp://old.example' } } as never)))
    open()
    const site = await screen.findByLabelText('Website')
    await waitFor(() => expect(site).toHaveValue('ftp://old.example'))
    const name = screen.getByLabelText('Name', { exact: true })
    await userEvent.clear(name)
    await userEvent.type(name, 'Maya R')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument()
    expect(asked(MY_USER, 'PATCH')[0]!.body).toEqual({ displayName: 'Maya R' })
  })

  it('typing again takes back the message about the last try', async () => {
    open()
    const handle = await screen.findByLabelText('Handle')
    await userEvent.clear(handle)
    await userEvent.type(handle, 'ab')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    const card = await section('Profile')
    expect(within(card).getByRole('alert')).toHaveTextContent('Use 3 to 30')
    await userEvent.type(handle, 'c')
    expect(within(card).getByRole('alert')).toBeEmptyDOMElement()
    expect(handle).not.toHaveAttribute('aria-invalid')
  })

  it('counts the bio without its outer spaces, and turns the count red over the limit', async () => {
    open()
    const bio = await screen.findByLabelText('Short bio')
    await userEvent.click(bio)
    await userEvent.paste(`  ${'x'.repeat(160)}  `)
    const count = screen.getByText('160 of 160 characters')
    expect(count).not.toHaveClass('text-danger')
    await userEvent.clear(bio)
    await userEvent.paste('x'.repeat(161))
    expect(screen.getByText('161 of 160 characters')).toHaveClass('text-danger')
  })

  it('shows the taken-handle message on the handle', async () => {
    server.use(http.patch(`*${PATHS.user}`, () => failure(409, 'conflict', 'handle_taken')))
    open()
    const handle = await screen.findByLabelText('Handle')
    await userEvent.clear(handle)
    await userEvent.type(handle, 'omar')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    const card = await section('Profile')
    await waitFor(() => expect(within(card).getByRole('alert')).toHaveTextContent('That handle is taken. Try another.'))
    expect(handle).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()
    // The button is free again.
    expect(screen.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('counts the bio and refuses 161 characters without sending', async () => {
    open()
    const bio = await screen.findByLabelText('Short bio')
    expect(screen.getByText('0 of 160 characters')).toBeInTheDocument()
    await userEvent.click(bio)
    await userEvent.paste('x'.repeat(161))
    expect(screen.getByText('161 of 160 characters')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(within(await section('Profile')).getByRole('alert')).toHaveTextContent('Use 160 characters or fewer for your bio.')
    expect(bio).toHaveAttribute('aria-invalid', 'true')
    expect(asked(MY_USER, 'PATCH')).toHaveLength(0)
  })

  it.each([
    ['Handle', 'ab', 'Use 3 to 30 lowercase letters, digits or hyphens.'],
    ['Handle', 'admin', 'That handle is taken. Try another.'],
    ['Website', 'ftp://x', 'Enter a web address that starts with https://'],
    ['GitHub username', '-bad-', "That isn't a GitHub username."],
    ['Name', '   ', 'Enter your name.'],
    ['Name', 'n'.repeat(61), 'Use 60 characters or fewer for your name.'],
  ])('refuses %s "%s" without sending: %s', async (label, value, message) => {
    open()
    const field = await screen.findByLabelText(label)
    await userEvent.clear(field)
    await userEvent.click(field)
    await userEvent.paste(value)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(within(await section('Profile')).getByRole('alert')).toHaveTextContent(message)
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(asked(MY_USER, 'PATCH')).toHaveLength(0)
  })

  it('keeps names, bios and handles reading their own way, and URLs and handles left to right', async () => {
    open()
    expect(await screen.findByLabelText('Name')).toHaveAttribute('dir', 'auto')
    expect(screen.getByLabelText('Short bio')).toHaveAttribute('dir', 'auto')
    expect(screen.getByLabelText('Website')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByLabelText('GitHub username')).toHaveAttribute('dir', 'ltr')
  })
})

describe('language and theme', () => {
  it('switches the language at once, in the page', async () => {
    open()
    const card = await section('Language')
    const english = within(card).getByRole('button', { name: 'English' })
    expect(english).toHaveAttribute('aria-pressed', 'true')
    const hebrew = within(card).getByRole('button', { name: 'עברית' })
    expect(hebrew).toHaveAttribute('aria-pressed', 'false')
    expect(hebrew).toHaveAttribute('lang', 'he')
    await userEvent.click(hebrew)
    expect(await screen.findByRole('heading', { level: 1, name: 'הגדרות' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    // Pressing the chosen one changes nothing.
    await userEvent.click(screen.getByRole('button', { name: 'עברית' }))
    expect(screen.getByRole('button', { name: 'עברית' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
  })

  it('switches the theme and remembers it on this device', async () => {
    open()
    const card = await section('Theme')
    expect(within(card).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(card).getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(within(card).getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
    expect(JSON.parse(localStorage.getItem('pp.ui')!)).toMatchObject({ theme: 'dark' })
    await userEvent.click(within(card).getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    await userEvent.click(within(card).getByRole('button', { name: 'Light' }))
    expect(document.documentElement).not.toHaveClass('dark')
  })
})

describe('alerts', () => {
  const toggle = (name: string) => screen.findByRole('switch', { name })

  it('has a switch per alert type, set as the server has them', async () => {
    alertPrefs = { ...alertPrefs, comment: false }
    open()
    const card = await section('Alerts')
    expect(within(card).getByText(/Push notifications arrive in a later update/)).toBeInTheDocument()
    expect(await toggle('Likes and reactions on your posts')).toBeChecked()
    expect(await toggle('Comments on your posts')).not.toBeChecked()
    expect(within(card).getAllByRole('switch')).toHaveLength(8)
  })

  it('has a Mentions switch, on by default, and turning it off sends only that (IM-spec §5)', async () => {
    open()
    const mentions = await toggle('Mentions in posts and comments')
    expect(mentions).toBeChecked()
    await userEvent.click(mentions)
    await waitFor(() => expect(mentions).not.toBeChecked())
    expect(asked(PATHS.alertPrefs, 'PATCH')).toHaveLength(1)
    expect(asked(PATHS.alertPrefs, 'PATCH')[0]!.body).toEqual({ mention: false })
    expect(alertPrefs.mention).toBe(false)
    expect(alertPrefs.like).toBe(true)
  })

  it('has switches for market saves and reviews, on by default; turning saves off sends only that (MK-spec §4)', async () => {
    open()
    const saved = await toggle('Saves of your listings')
    const reviewed = await toggle('Ratings and reviews of your listings')
    expect(saved).toBeChecked()
    expect(reviewed).toBeChecked()
    await userEvent.click(saved)
    await waitFor(() => expect(saved).not.toBeChecked())
    expect(asked(PATHS.alertPrefs, 'PATCH')).toHaveLength(1)
    expect(asked(PATHS.alertPrefs, 'PATCH')[0]!.body).toEqual({ listing_saved: false })
    expect(alertPrefs.listing_saved).toBe(false)
    expect(alertPrefs.listing_reviewed).toBe(true)
  })

  it('turning a type off sends it, and stays off', async () => {
    open()
    const like = await toggle('Likes and reactions on your posts')
    await userEvent.click(like)
    await waitFor(() => expect(like).not.toBeChecked())
    expect(asked(PATHS.alertPrefs, 'PATCH')).toHaveLength(1)
    expect(asked(PATHS.alertPrefs, 'PATCH')[0]!.body).toEqual({ like: false })
    expect(alertPrefs.like).toBe(false)
    expect(alertPrefs.comment).toBe(true)
    await userEvent.click(like)
    await waitFor(() => expect(like).toBeChecked())
    expect(asked(PATHS.alertPrefs, 'PATCH')[1]!.body).toEqual({ like: true })
  })

  it('flips at once, and a second press while the first is out sends nothing', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.patch(`*${PATHS.alertPrefs}`, async ({ request }) => {
        await gate
        alertPrefs = { ...alertPrefs, ...((await request.json()) as Partial<AlertPrefs>) }
        return data(alertPrefs)
      }),
    )
    open()
    const like = await toggle('Likes and reactions on your posts')
    await userEvent.click(like)
    // Before the server has answered.
    expect(like).not.toBeChecked()
    await userEvent.click(like)
    expect(like).not.toBeChecked()
    release()
    await waitFor(() => expect(alertPrefs.like).toBe(false))
    await settle()
    expect(asked(PATHS.alertPrefs, 'PATCH')).toHaveLength(1)
    expect(like).not.toBeChecked()
    // Free again.
    await userEvent.click(like)
    await waitFor(() => expect(like).toBeChecked())
    expect(asked(PATHS.alertPrefs, 'PATCH')).toHaveLength(2)
  })

  it('says so, and keeps the switch as it was, when saving fails', async () => {
    server.use(http.patch(`*${PATHS.alertPrefs}`, () => failure(500, 'server_error')))
    open()
    const like = await toggle('Likes and reactions on your posts')
    await userEvent.click(like)
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument()
    expect(like).toBeChecked()
  })

  it('shows Retry when the preferences cannot be read', async () => {
    let broken = true
    server.use(http.get(`*${PATHS.alertPrefs}`, () => (broken ? failure(500, 'server_error') : data(alertPrefs))))
    open()
    const retry = await screen.findByRole('button', { name: 'Retry' }, { timeout: 4000 })
    broken = false
    await userEvent.click(retry)
    expect(await toggle('Likes and reactions on your posts')).toBeInTheDocument()
  })

  it('shows a loading state while they are read', async () => {
    server.use(http.get(`*${PATHS.alertPrefs}`, () => new Promise<never>(() => {})))
    open()
    const card = await section('Alerts')
    expect(within(card).getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    expect(within(card).queryByRole('switch')).not.toBeInTheDocument()
  })
})

describe('install the app', () => {
  const withEstimate = (estimate: { usage: number; quota: number } | null) => (layer: DataLayer) => ({
    ...layer,
    device: { storageEstimate: async () => estimate },
  })

  it('shows the storage used on this device, in MB', async () => {
    open('/settings', withEstimate({ usage: 12.34 * 1e6, quota: 1e12 }))
    const card = await section('Install the app')
    expect(await within(card).findByText(/Storage used on this device: .*12\.3 MB/)).toBeInTheDocument()
  })

  it('hides it when the browser cannot say', async () => {
    open('/settings', withEstimate(null))
    const card = await section('Install the app')
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)))
    expect(within(card).queryByText(/Storage used/)).not.toBeInTheDocument()
  })
})

describe('account', () => {
  const fill = async (current: string, next: string) => {
    const card = await section('Account')
    if (current) await userEvent.type(within(card).getByLabelText('Current password'), current)
    if (next) await userEvent.type(within(card).getByLabelText('New password'), next)
    return card
  }
  const submit = (card: HTMLElement) => userEvent.click(within(card).getByRole('button', { name: 'Change password' }))

  it('changes the password, tells the person, and clears the fields', async () => {
    open()
    await screen.findByLabelText('Current password')
    const card = await fill('old-pass-1', 'new-pass-1')
    await submit(card)
    expect(await within(card).findByText('Password changed. Other devices are signed out.')).toBeInTheDocument()
    expect(asked(PATHS.changePassword)).toHaveLength(1)
    expect(asked(PATHS.changePassword)[0]!.body).toEqual({
      currentPassword: 'old-pass-1',
      newPassword: 'new-pass-1',
      revokeOtherSessions: true,
    })
    expect(within(card).getByLabelText('Current password')).toHaveValue('')
    expect(within(card).getByLabelText('New password')).toHaveValue('')
  })

  it('blocks a 7-character new password without sending it', async () => {
    open()
    await screen.findByLabelText('Current password')
    const card = await fill('old-pass-1', '1234567')
    await submit(card)
    expect(within(card).getByRole('alert')).toHaveTextContent('Use at least 8 characters.')
    expect(within(card).getByLabelText('New password')).toHaveAttribute('aria-invalid', 'true')
    expect(asked(PATHS.changePassword)).toHaveLength(0)
  })

  it('asks for both fields', async () => {
    open()
    await screen.findByLabelText('Current password')
    const card = await fill('', 'new-pass-1')
    await submit(card)
    expect(within(card).getByRole('alert')).toHaveTextContent('Fill in every field.')
    expect(within(card).getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true')
    expect(within(card).getByLabelText('New password')).not.toHaveAttribute('aria-invalid')
    expect(asked(PATHS.changePassword)).toHaveLength(0)
  })

  it.each([
    [401, 'unauthenticated'],
    [400, 'invalid_input'],
  ])('a wrong current password (%s %s) reads "That password doesn\'t match."', async (status, code) => {
    server.use(http.post(`*${PATHS.changePassword}`, () => failure(status, code, 'bad_credentials')))
    open()
    await screen.findByLabelText('Current password')
    const card = await fill('wrong-pass-1', 'new-pass-1')
    await submit(card)
    expect(await within(card).findByRole('alert')).toHaveTextContent("That password doesn't match.")
    expect(within(card).getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true')
    expect(within(card).queryByText(/Password changed/)).not.toBeInTheDocument()
    // Nothing the person typed is lost, and they can try again.
    expect(within(card).getByLabelText('New password')).toHaveValue('new-pass-1')
  })

  it('typing again takes back the message about the last try', async () => {
    open()
    await screen.findByLabelText('Current password')
    const card = await fill('old-pass-1', '1234567')
    await submit(card)
    expect(within(card).getByRole('alert')).toHaveTextContent('Use at least 8 characters.')
    await userEvent.type(within(card).getByLabelText('New password'), '8')
    expect(within(card).getByRole('alert')).toBeEmptyDOMElement()
  })

  it("has the account's email, hidden, for the browser's password manager", async () => {
    open()
    const card = await section('Account')
    await screen.findByLabelText('Current password')
    const username = card.querySelector<HTMLInputElement>('input[autocomplete="username"]')!
    expect(username).toHaveValue('maya@example.test')
    expect(username).toHaveAttribute('readonly')
    expect(username).toHaveAttribute('aria-hidden', 'true')
    expect(username).toHaveAttribute('tabindex', '-1')
  })

  it('is hidden for an account with no password, and Sign out stays', async () => {
    connected = ['github']
    open()
    const card = await section('Account')
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)))
    expect(within(card).queryByLabelText('Current password')).not.toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Change password' })).not.toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('Sign out ends the session and lands on /welcome', async () => {
    const { router } = open()
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    await screen.findByRole('heading', { level: 1, name: 'Welcome to PromptPit' })
    expect(router.state.location.pathname).toBe('/welcome')
    expect(asked(PATHS.signOut)).toHaveLength(1)
  })
})

describe('in Hebrew', () => {
  it('reads the sections and the taken-handle message', async () => {
    await initI18n('he')
    server.use(http.patch(`*${PATHS.user}`, () => failure(409, 'conflict', 'handle_taken')))
    open()
    expect(await screen.findByRole('heading', { level: 1, name: 'הגדרות' })).toBeInTheDocument()
    for (const name of ['פרופיל', 'שפה', 'ערכת נושא', 'התראות', 'התקנת האפליקציה', 'החשבון']) {
      expect(await screen.findByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
    expect(await screen.findByRole('switch', { name: 'בקשות חברות' })).toBeChecked()
    const handle = screen.getByLabelText('שם משתמש')
    await userEvent.clear(handle)
    await userEvent.type(handle, 'omar')
    await userEvent.click(screen.getByRole('button', { name: 'שמירה' }))
    const card = await section('פרופיל')
    await waitFor(() => expect(within(card).getByRole('alert')).toHaveTextContent('שם המשתמש תפוס. כדאי לנסות אחר.'))
  })
})
