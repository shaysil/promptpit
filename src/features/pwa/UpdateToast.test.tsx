import { fireEvent, render, screen } from '@testing-library/react'
import { act } from 'react'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { ThemeProvider } from '@/design/theme'
import { i18n, initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { UpdateToast } from './UpdateToast'

const sw = vi.hoisted(() => ({
  needRefresh: false,
  updateServiceWorker: vi.fn(async (_reload?: boolean) => {}),
}))

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [sw.needRefresh, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: sw.updateServiceWorker,
  }),
}))

beforeAll(async () => {
  await initI18n('en')
})
beforeEach(() => {
  sw.needRefresh = false
  sw.updateServiceWorker.mockClear()
})
afterEach(async () => {
  act(() => void toast.dismiss())
  await act(() => i18n.changeLanguage('en'))
})

function renderApp() {
  return render(
    <ThemeProvider>
      <UpdateToast />
      <Toaster />
    </ThemeProvider>,
  )
}

describe('UpdateToast', () => {
  it('stays silent while no new version is waiting', () => {
    renderApp()
    expect(screen.queryByText(en.pwa.updateReady)).toBeNull()
  })

  it('says a new version is ready, and Reload activates it and reloads', async () => {
    sw.needRefresh = true
    renderApp()
    expect(await screen.findByText(en.pwa.updateReady)).toBeInTheDocument()
    // A plain click: sonner's toast reads pointer capture on pointerdown, which jsdom lacks.
    fireEvent.click(screen.getByRole('button', { name: en.pwa.reload }))
    expect(sw.updateServiceWorker).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('speaks Hebrew', async () => {
    await act(() => i18n.changeLanguage('he'))
    sw.needRefresh = true
    renderApp()
    expect(await screen.findByText(he.pwa.updateReady)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: he.pwa.reload })).toBeInTheDocument()
  })
})
