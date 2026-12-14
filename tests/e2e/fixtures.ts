import { test as base, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { authFile, E2E_ENV, PASSWORD, type ACCOUNTS } from './env.ts'

/** `auto` writes no language, so the app detects it from the browser (`navigator.languages`). */
export type E2eLang = 'en' | 'he' | 'auto'
export type E2eTheme = 'system' | 'light' | 'dark'

interface Options {
  /** Who is signed in (accounts made by global-setup.ts). A spec that signs out must use `none` and its own account. */
  account: keyof typeof ACCOUNTS | 'none'
  /** UI language written to `pp.ui` before the app loads; `auto` leaves detection to the app. */
  lang: E2eLang
  /** Theme preference written to `pp.ui` before the app loads. */
  theme: E2eTheme
}

/** One person made for a test (RC.22): their own account, a browser context signed in as them, and a signed-in API client. */
export interface Person {
  id: string
  name: string
  handle: string
  context: BrowserContext
  page: Page
  /** Real routes as this person (the session cookie and the Origin header). */
  api: APIRequestContext
}

/**
 * Makes `count` new accounts, all friends of each other, each in a browser context of its own (so each has its own
 * socket) with the project's viewport and the test's language. A test calls it with a tag of its own: names, handles and
 * addresses carry the tag, the project, the language and the retry, so parallel projects never share a person or a
 * conversation. The seeded database is untouched. Every context closes when the test ends.
 */
export type MakePeople = (tag: string, count: number) => Promise<Person[]>

interface Fixtures {
  people: MakePeople
}

/**
 * `test` with `account`, `lang` and `theme` options (`test.use({ lang: 'he' })`). An init script seeds
 * `pp.ui` before the first script runs, only in the top frame (not in iframes such as the live
 * preview), and only when the app has not written its own yet, so a language switched during the
 * test survives a reload.
 */
export const test = base.extend<Options & Fixtures>({
  account: ['member', { option: true }],
  storageState: async ({ account }, provide) => {
    await provide(account === 'none' ? { cookies: [], origins: [] } : authFile(account))
  },
  lang: ['en', { option: true }],
  theme: ['light', { option: true }],
  page: async ({ page, lang, theme }, provide) => {
    await page.addInitScript(
      ({ lang, theme }) => {
        if (window !== window.top) return
        try {
          if (localStorage.getItem('pp.ui') === null) {
            const ui: { theme: string; language?: string } = { theme }
            if (lang !== 'auto') ui.language = lang
            localStorage.setItem('pp.ui', JSON.stringify(ui))
          }
        } catch {
          // Storage blocked: the app falls back to its defaults.
        }
      },
      { lang, theme },
    )
    await provide(page)
  },
  people: async ({ browser, playwright, baseURL, lang, theme, viewport, isMobile, hasTouch, userAgent }, provide, testInfo) => {
    const origin = baseURL!
    const apis: APIRequestContext[] = []
    const contexts: BrowserContext[] = []
    const make: MakePeople = async (tag, count) => {
      const who = `${tag}-${testInfo.project.name === 'phone' ? 'p' : 'd'}${lang}${testInfo.repeatEachIndex}${testInfo.retry}`
      // `auto` leaves language detection to the app, but a made person's `pp.ui` must name one: English.
      const language = lang === 'auto' ? 'en' : lang
      const make1 = async (index: number): Promise<Person> => {
        const handle = `${who}-${String.fromCharCode(97 + index)}`
        const name = `Pat ${handle}`
        const api = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin } })
        apis.push(api)
        const signUp = await api.post('/api/auth/sign-up/email', {
          data: { name, email: `${handle}@e2e.test`, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
        })
        expect(signUp.status(), `sign up ${handle}`).toBe(200)
        const onboarding = await api.post('/api/data/me/onboarding', { data: { handle } })
        expect(onboarding.status(), `onboard ${handle}`).toBe(200)
        const id: string = (await onboarding.json()).data.user.id
        const { cookies } = await api.storageState()
        const context = await browser.newContext({
          baseURL: origin,
          ...(viewport ? { viewport } : {}),
          isMobile,
          hasTouch,
          ...(userAgent ? { userAgent } : {}),
          storageState: {
            cookies,
            origins: [{ origin, localStorage: [{ name: 'pp.ui', value: JSON.stringify({ theme, language }) }] }],
          },
        })
        contexts.push(context)
        return { id, name, handle, context, page: await context.newPage(), api }
      }
      // The accounts are independent: made together. (The friendships below take turns, to keep the request rate low.)
      const made = await Promise.all(Array.from({ length: count }, (_, index) => make1(index)))
      // Everyone is a friend of everyone: the later person asks, the earlier one accepts.
      for (const [index, asker] of made.entries()) {
        for (const other of made.slice(0, index)) {
          const sent = await asker.api.post('/api/data/friends/requests', { data: { toId: other.id } })
          expect(sent.ok(), `request ${asker.handle} to ${other.handle}`).toBe(true)
          const request: { id: string } = (await sent.json()).data
          const accepted = await other.api.post(`/api/data/friends/requests/${request.id}/accept`)
          expect(accepted.ok(), `accept ${other.handle} of ${asker.handle}`).toBe(true)
        }
      }
      return made
    }
    await provide(make)
    await Promise.all(contexts.map((context) => context.close()))
    await Promise.all(apis.map((api) => api.dispose()))
  },
})

export { expect }
