// Install UX (SPEC §6.13, PLAN M9.3): the banner of Chromium browsers, the iOS sheet and the Settings section, over
// the real data layer's UI prefs. `beforeinstallprompt` and `navigator.storage.estimate` are stubbed.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataProvider, createHttpDataLayer } from '@/data'
import { readUiPrefs, writeUiPrefs } from '@/data/ui-prefs'
import { i18n, initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { InstallSection } from '@/features/settings/sections/InstallSection'
import { InstallBanner } from './InstallBanner'
import { IosInstallSheet } from './IosInstallSheet'
import { resetVisitCount } from './visits'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'

beforeAll(async () => {
  // The sheet's code loads on demand and reads `navigator.platform`: load it before a test stubs the navigator.
  await import('@/features/pwa/IosInstallSheetView')
  await initI18n('en')
})
beforeEach(() => {
  localStorage.clear()
  resetVisitCount()
})
afterEach(async () => {
  act(() => void window.dispatchEvent(new Event('appinstalled')))
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'standalone')
  await act(() => i18n.changeLanguage('en'))
})

function stubUa(ua: string, maxTouchPoints = 0) {
  vi.stubGlobal('navigator', Object.create(navigator, { userAgent: { value: ua }, maxTouchPoints: { value: maxTouchPoints } }))
}
const stubStandalone = (matches: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches && query.includes('standalone'), media: query }))

/** Fires the browser's install offer; `choice` is what the person answers when the prompt is shown. */
function offerInstall(choice: 'accepted' | 'dismissed' = 'accepted') {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome: choice }),
  })
  act(() => void window.dispatchEvent(event))
  return event
}

function renderWith(ui: React.ReactNode, estimate: { usage: number; quota: number } | null = null) {
  const queryClient = new QueryClient()
  const layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  return render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={{ ...layer, device: { storageEstimate: async () => estimate } }}>{ui}</DataProvider>
    </QueryClientProvider>,
  )
}

describe('InstallBanner', () => {
  it('is hidden on the first visit, even when the browser offers the install', () => {
    renderWith(<InstallBanner />)
    offerInstall()
    expect(screen.queryByRole('complementary', { name: en.pwa.install.bannerLabel })).toBeNull()
    expect(readUiPrefs().visits).toBe(1)
  })

  it('is shown on the second visit', () => {
    writeUiPrefs({ visits: 1 })
    renderWith(<InstallBanner />)
    expect(screen.queryByRole('button', { name: en.pwa.install.button })).toBeNull()
    offerInstall()
    expect(screen.getByRole('complementary', { name: en.pwa.install.bannerLabel })).toBeInTheDocument()
    expect(readUiPrefs().visits).toBe(2)
  })

  it('counts a start once, however many times the banner mounts', () => {
    writeUiPrefs({ visits: 1 })
    renderWith(<InstallBanner />).unmount()
    renderWith(<InstallBanner />)
    expect(readUiPrefs().visits).toBe(2)
  })

  it('is hidden when the person has no install offer (installed or unsupported)', () => {
    writeUiPrefs({ visits: 5 })
    renderWith(<InstallBanner />)
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('is never shown again after it is dismissed', async () => {
    writeUiPrefs({ visits: 1 })
    const first = renderWith(<InstallBanner />)
    offerInstall()
    await userEvent.click(screen.getByRole('button', { name: en.pwa.install.dismiss }))
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(readUiPrefs().installBannerDismissed).toBe(true)
    first.unmount()

    resetVisitCount()
    renderWith(<InstallBanner />)
    offerInstall()
    expect(readUiPrefs().visits).toBe(3)
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('shows the browser prompt from Install app, then goes away', async () => {
    writeUiPrefs({ visits: 1 })
    renderWith(<InstallBanner />)
    const event = offerInstall('accepted')
    await userEvent.click(screen.getByRole('button', { name: en.pwa.install.button }))
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(readUiPrefs().installBannerDismissed).toBe(true)
  })

  it('has Hebrew copy', async () => {
    await act(() => i18n.changeLanguage('he'))
    writeUiPrefs({ visits: 1 })
    renderWith(<InstallBanner />)
    offerInstall()
    expect(screen.getByRole('complementary', { name: he.pwa.install.bannerLabel })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: he.pwa.install.dismiss })).toBeInTheDocument()
  })
})

describe('IosInstallSheet', () => {
  it('is hidden on desktop and Android', () => {
    stubUa(ANDROID, 5)
    renderWith(<IosInstallSheet />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is shown once on iPhone Safari, with the steps', async () => {
    stubUa(IPHONE, 5)
    stubStandalone(false)
    const first = renderWith(<IosInstallSheet />)
    const sheet = await screen.findByRole('dialog', { name: en.pwa.install.title })
    expect(within(sheet).getByText(en.pwa.install.steps.ios['1'])).toBeInTheDocument()
    expect(within(sheet).getByText(en.pwa.install.steps.ios['2'])).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: en.pwa.install.gotIt }))
    expect(readUiPrefs().iosSheetDismissed).toBe(true)
    first.unmount()

    renderWith(<IosInstallSheet />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is hidden when the app is standalone (display mode)', () => {
    stubUa(IPHONE, 5)
    stubStandalone(true)
    renderWith(<IosInstallSheet />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is hidden when iOS says navigator.standalone', () => {
    stubUa(IPHONE, 5)
    stubStandalone(false)
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    renderWith(<IosInstallSheet />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('InstallSection', () => {
  it('shows the Android steps and an Install app button once the browser offers it', async () => {
    stubUa(ANDROID, 5)
    stubStandalone(false)
    renderWith(<InstallSection />)
    expect(screen.getByText(en.pwa.install.steps.android['2'])).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.pwa.install.button })).toBeNull()
    const event = offerInstall()
    await userEvent.click(screen.getByRole('button', { name: en.pwa.install.button }))
    expect(event.prompt).toHaveBeenCalledTimes(1)
  })

  it('shows the iPhone steps and no button', () => {
    stubUa(IPHONE, 5)
    stubStandalone(false)
    renderWith(<InstallSection />)
    expect(screen.getByText(en.pwa.install.steps.ios['1'])).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.pwa.install.button })).toBeNull()
  })

  it('says it is installed, with no steps, when the app is standalone', () => {
    stubStandalone(true)
    renderWith(<InstallSection />)
    expect(screen.getByText(en.pwa.install.installed)).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('keeps the storage used line, and hides it when the browser cannot say', async () => {
    stubStandalone(false)
    const withUsage = renderWith(<InstallSection />, { usage: 2.5e6, quota: 1e12 })
    expect(await screen.findByText(/Storage used on this device: .*2\.5 MB/)).toBeInTheDocument()
    withUsage.unmount()
    renderWith(<InstallSection />, null)
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)))
    expect(screen.queryByText(/Storage used/)).toBeNull()
  })
})
