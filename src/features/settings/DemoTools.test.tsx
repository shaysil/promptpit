// The demo tools panel (PLAN M2.12, SPEC §6.11) over the real HTTP data layer with msw as the server. It shows only in a
// dev build whose server reports the tools on (`devTools` from GET /me); then Act as, Simulate activity and Reset work.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { DataProvider, createHttpDataLayer } from '@/data'
import { DEV_PATHS } from '@/data/http/demo'
import { INFO, ME, OTHER, PATHS, data, empty, fakeAuth, record, server, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { isolate } from '@/lib/bidi'
import { DemoTools } from './DemoTools'

const YAEL = { ...OTHER, id: 'u-yael', handle: 'yael-cohen', displayName: 'יעל כהן', locale: 'he' as const }

let auth: ReturnType<typeof fakeAuth>
let seen: Seen[]
const DEV = Object.values(DEV_PATHS) as string[]
const dev = (path: string) => seen.filter((s) => s.path === path)
const anyDev = () => seen.filter((s) => DEV.includes(s.path))

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(async () => {
  await initI18n('en')
  auth = fakeAuth()
  auth.set({ ...INFO, devTools: true } as typeof INFO)
  server.use(
    ...auth.handlers,
    http.get(`*${PATHS.users}`, () => data([ME, OTHER, YAEL] as never)),
    http.post(`*${DEV_PATHS.actAs}`, () => {
      auth.set({ ...INFO, user: OTHER, devTools: true } as typeof INFO)
      return empty()
    }),
    http.post(`*${DEV_PATHS.simulate}`, () => data({ actions: 4 })),
    http.post(`*${DEV_PATHS.reset}`, () => data({ inserted: 250 })),
  )
  seen = record()
})
afterEach(() => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  localStorage.clear()
})

function open(demoEnabled = true) {
  const queryClient = new QueryClient()
  const layer = createHttpDataLayer({ queryClient, demoEnabled })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <DemoTools />
          <Toaster />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { layer }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
const panel = async () => (await screen.findByRole('heading', { level: 2, name: 'Demo tools' })).closest<HTMLElement>('section')!

describe('DemoTools', () => {
  it('renders nothing when the build has the tools off, and its methods reject without a request', async () => {
    const { layer } = open(false)
    await waitFor(() => expect(seen.some((s) => s.path === PATHS.me)).toBe(true))
    await settle()
    expect(screen.queryByRole('heading', { name: 'Demo tools' })).toBeNull()
    expect(document.querySelector('#demo')).toBeNull()
    await expect(layer.demo.actAs('u2')).rejects.toMatchObject({ code: 'not_found' })
    await expect(layer.demo.simulateActivity('me')).rejects.toMatchObject({ code: 'not_found' })
    await expect(layer.demo.reset()).rejects.toMatchObject({ code: 'not_found' })
    expect(anyDev()).toEqual([])
    // Hidden, it does not read the people list either.
    expect(seen.some((s) => s.path === PATHS.users)).toBe(false)
  })

  it('renders nothing when the server does not report the tools (a deployed or remote-database server)', async () => {
    auth.set(INFO)
    open()
    await waitFor(() => expect(seen.some((s) => s.path === PATHS.me)).toBe(true))
    await settle()
    expect(screen.queryByRole('heading', { name: 'Demo tools' })).toBeNull()
    expect(seen.some((s) => s.path === PATHS.users)).toBe(false)
  })

  it('shows the #demo card with everyone to act as, the signed-in person first chosen', async () => {
    open()
    const card = await panel()
    expect(card).toHaveAttribute('id', 'demo')
    expect(within(card).getByText('Local development only. These change the local database.')).toBeInTheDocument()
    const select = await within(card).findByRole('combobox', { name: 'Person' })
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(3))
    expect(select).toHaveValue('me')
    // A Hebrew name reads right to left in its option.
    expect(within(select).getByRole('option', { name: /יעל כהן/ })).toHaveAttribute('dir', 'rtl')
    expect(within(card).getByRole('button', { name: 'Act as' })).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Simulate activity' })).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Reset demo data' })).toBeInTheDocument()
  })

  it('Act as switches the session to the chosen person', async () => {
    const user = userEvent.setup()
    const { layer } = open()
    const card = await panel()
    const select = await within(card).findByRole('combobox', { name: 'Person' })
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(3))
    await user.selectOptions(select, 'u2')
    await user.click(within(card).getByRole('button', { name: 'Act as' }))
    await waitFor(() => expect(dev(DEV_PATHS.actAs)).toHaveLength(1))
    expect(dev(DEV_PATHS.actAs)[0]!.body).toEqual({ userId: 'u2' })
    expect(await screen.findByText(`Now acting as ${isolate('Omar')}.`)).toBeInTheDocument()
    expect((await layer.session.current())?.user.id).toBe('u2')
  })

  it('Simulate activity acts on the signed-in person and says how many actions ran', async () => {
    const user = userEvent.setup()
    open()
    const card = await panel()
    await user.click(within(card).getByRole('button', { name: 'Simulate activity' }))
    expect(await screen.findByText('4 actions simulated.')).toBeInTheDocument()
    expect(dev(DEV_PATHS.simulate).map((s) => s.body)).toEqual([{ targetUserId: 'me' }])
  })

  it('Reset demo data asks first; Cancel sends nothing, Reset sends one request', async () => {
    const user = userEvent.setup()
    open()
    const card = await panel()
    await user.click(within(card).getByRole('button', { name: 'Reset demo data' }))
    let dialog = await screen.findByRole('dialog', { name: 'Reset demo data?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dev(DEV_PATHS.reset)).toEqual([])

    await user.click(within(card).getByRole('button', { name: 'Reset demo data' }))
    dialog = await screen.findByRole('dialog', { name: 'Reset demo data?' })
    await user.click(within(dialog).getByRole('button', { name: 'Reset' }))
    expect(await screen.findByText('Demo data reset.')).toBeInTheDocument()
    expect(dev(DEV_PATHS.reset)).toHaveLength(1)
  })

  it('has its copy in Hebrew too', async () => {
    await initI18n('he')
    open()
    const heading = await screen.findByRole('heading', { level: 2, name: 'כלי הדגמה' })
    expect(heading.closest('section')).toHaveAttribute('id', 'demo')
  })
})
