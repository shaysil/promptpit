// "Show when I'm online" and the presence dots it controls (RC-spec §4, PLAN RC.20). Over the real HTTP data layer with
// msw as the server: the toggle sends the choice, and the online list the server answers (empty while it is off) takes the
// dots away.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CHAT_ROUTES } from '@shared/chat-api.ts'
import { Toaster } from '@/components/ui/sonner'
import { createHttpDataLayer, DataProvider } from '@/data'
import { ThemeProvider } from '@/design/theme'
import { data, failure, OTHER, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { PersonCard } from '@/features/people/PersonCard'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { PrivacySection } from './sections/PrivacySection'

const FRIEND = { ...OTHER, displayName: 'Omar Haddad' }
const STRANGER = { ...OTHER, id: 'u9', handle: 'chen', displayName: 'Chen Wei' }

let showOnline: boolean
let seen: Seen[]

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(async () => {
  await initI18n('en')
  showOnline = true
  Element.prototype.scrollIntoView = () => {}
  server.use(
    http.get(`*${CHAT_ROUTES.privacyPrefs()}`, () => data({ showOnline })),
    http.put(`*${CHAT_ROUTES.privacyPrefs()}`, async ({ request }) => {
      showOnline = ((await request.json()) as { showOnline: boolean }).showOnline
      return data({ showOnline })
    }),
    // The server's answer: friends who are online, and none when the setting is off (it is reciprocal).
    http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: showOnline ? [FRIEND.id] : [] })),
    ...sessionHandlers(), // the defaults answer last: the first handler that matches wins
  )
  seen = record()
})
afterEach(() => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

function open() {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      {
        path: '/settings',
        element: (
          <>
            <PrivacySection />
            <PersonCard person={FRIEND} />
            <PersonCard person={STRANGER} />
          </>
        ),
      },
    ],
    { initialEntries: ['/settings'] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <Toaster />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
}

const dots = () => document.querySelectorAll('[data-slot="presence-dot"]')
const puts = () => seen.filter((r) => r.method === 'PUT' && r.path === CHAT_ROUTES.privacyPrefs())

describe('Privacy section', () => {
  it('says chats are private between their members, and offers the switch, on', async () => {
    open()
    const card = (await screen.findByRole('heading', { level: 2, name: en.settings.privacy.title })).closest('section')!
    expect(card).toHaveAttribute('id', 'privacy')
    expect(card).toHaveTextContent(en.settings.privacy.hint)
    expect(await screen.findByRole('switch', { name: en.settings.privacy.showOnline })).toBeChecked()
  })

  it('turning it off sends setPrivacy(false) and the dots disappear; a non-friend never had one', async () => {
    open()
    await waitFor(() => expect(dots()).toHaveLength(1))
    await userEvent.click(await screen.findByRole('switch', { name: en.settings.privacy.showOnline }))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0]!.body).toEqual({ showOnline: false })
    await waitFor(() => expect(dots()).toHaveLength(0))
    expect(screen.getByRole('switch', { name: en.settings.privacy.showOnline })).not.toBeChecked()
  })

  it('shows the dot on the friend only', async () => {
    open()
    await waitFor(() => expect(dots()).toHaveLength(1))
    const strangerCard = screen.getByRole('link', { name: 'Chen Wei' }).closest('[data-slot="card"]')!
    expect(strangerCard.querySelector('[data-slot="presence-dot"]')).toBeNull()
  })

  it('puts the switch back and says so when the server refuses', async () => {
    server.use(http.put(`*${CHAT_ROUTES.privacyPrefs()}`, () => failure(500, 'server')))
    open()
    const toggle = await screen.findByRole('switch', { name: en.settings.privacy.showOnline })
    await userEvent.click(toggle)
    expect(await screen.findByText(en.common.actionFailed)).toBeInTheDocument()
    await waitFor(() => expect(toggle).toBeChecked())
  })
})

describe('Privacy section in Hebrew', () => {
  it('reads in Hebrew and the toggle sends the choice', async () => {
    await initI18n('he')
    open()
    expect(await screen.findByRole('heading', { level: 2, name: he.settings.privacy.title })).toBeInTheDocument()
    expect(screen.getByText(he.settings.privacy.hint)).toBeInTheDocument()
    const toggle = await screen.findByRole('switch', { name: he.settings.privacy.showOnline })
    expect(toggle).toBeChecked()
    await userEvent.click(toggle)
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0]!.body).toEqual({ showOnline: false })
    await waitFor(() => expect(toggle).not.toBeChecked())
  })
})
