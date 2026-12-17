// The screens and states the accessibility specs visit (a11y-screens.spec.ts: axe and 44 px targets for all of them;
// a11y-modes.spec.ts: reflow, text spacing, zoom, reduced motion, focus and Escape on the key ones). Each `open` leaves
// the screen settled and returns the page to audit. Real providers and the network are not involved; every screen only
// reads, except the ones that make their own people (`people`), and onboarding, which uses an account made for the run.
import type { Page, TestInfo } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import marketEn from '../../src/i18n/market.en.json' with { type: 'json' }
import marketHe from '../../src/i18n/market.he.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { E2E_ENV, PASSWORD } from './env.ts'
import { expect, type MakePeople, type Person } from './fixtures.ts'

export type Strings = typeof en & typeof marketEn
const merge = (a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> => {
  const out = { ...a }
  for (const [k, v] of Object.entries(b)) {
    const w = out[k]
    out[k] = v && typeof v === 'object' && w && typeof w === 'object' ? merge(w as Record<string, unknown>, v as Record<string, unknown>) : v
  }
  return out
}
export const STRINGS = {
  en: merge(en, marketEn) as unknown as Strings,
  he: merge(he, marketHe) as unknown as Strings,
} as const

export interface Ctx {
  page: Page
  t: Strings
  lang: 'en' | 'he'
  project: 'phone' | 'desktop'
  theme: 'light' | 'dark'
  /** Which spec runs it: made handles carry it (and the theme), so two specs never share a person. */
  spec: 's' | 'm'
  testInfo: TestInfo
  people: MakePeople
}

export interface Screen {
  name: string
  /** Only on this project (the dock needs 1120 px). */
  only?: 'phone' | 'desktop'
  /** Needs a post with images: they upload to the dev S3 bucket (PP_E2E_S3=1), so the seed has none otherwise. */
  needsBucket?: boolean
  open(c: Ctx): Promise<Page>
}

/** The seeded link post about vitejs/vite: it has the code viewer button (github.spec.ts). */
export const POST = 'p-19'
const IMAGE_POST = 'p-41' // three pictures
const LISTED_PROMPT = 'p-01' // in the market, with ratings and reviews
const CODE_POST = 'p-43' // a Code post, listed
const LIVE_POST = 'p-14' // a link to a GitHub Pages app
const LIKED_POST = 'p-10' // has likes

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
/** The words of a template before its first placeholder: matches the name whatever it is filled with. */
const prefix = (template: string) => new RegExp(`^${template.split('{{')[0]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
const card = (page: Page) => page.locator('[data-slot="post-card"]').first()
const feedReady = async (page: Page) => expect(page.locator('[data-slot="post-card"]').first()).toBeVisible()

const go = (name: string, url: string, ready: (c: Ctx) => Promise<unknown>, extra: Partial<Screen> = {}): Screen => ({
  name,
  ...extra,
  async open(c) {
    await c.page.goto(url)
    await ready(c)
    return c.page
  },
})

const marketReady = async ({ page, t }: Ctx) => {
  await expect(heading(page, t.market.title)).toBeVisible()
  await expect(page.getByRole('status', { name: t.market.page.loading })).toHaveCount(0)
}

/** A post by a made person that two others react to, so the likers dialog has tabs. */
async function reactedPost(ann: Person, bo: Person, cy: Person): Promise<string> {
  const created = await ann.api.post('/api/data/posts', { data: { type: 'text', caption: `Reactions ${ann.handle}` } })
  expect(created.ok()).toBe(true)
  const id: string = (await created.json()).data.id
  expect((await bo.api.put(`/api/data/posts/${id}/like`, { data: { reaction: 'fire' } })).ok()).toBe(true)
  expect((await cy.api.put(`/api/data/posts/${id}/like`, { data: { reaction: 'wow' } })).ok()).toBe(true)
  return id
}

/** One direct chat and one group, with a message each, for Ann. Returns their addresses. */
async function chats(ann: Person, bo: Person, cy: Person, t: Strings) {
  const say = async (page: Page, text: string) => {
    await page.getByRole('combobox', { name: t.chat.composer.label }).fill(text)
    await page.getByRole('button', { name: t.chat.composer.send, exact: true }).click()
    await expect(page.getByRole('log', { name: t.chat.thread.messages }).locator('li[data-slot="message"]').filter({ hasText: text })).toBeVisible()
  }
  await ann.page.goto(`/messages/to/${bo.handle}`)
  await say(ann.page, `Hello ${bo.handle}`)
  const direct = new URL(ann.page.url()).pathname
  await ann.page.goto('/messages/new')
  await ann.page.getByLabel(t.chat.newGroup.nameLabel).fill(`Study ${ann.handle}`)
  await ann.page.getByRole('checkbox', { name: new RegExp(bo.handle) }).click()
  await ann.page.getByRole('checkbox', { name: new RegExp(cy.handle) }).click()
  await ann.page.getByRole('button', { name: t.chat.newGroup.create, exact: true }).click()
  await expect(ann.page).toHaveURL(/\/messages\/[^/?#]+$/)
  await say(ann.page, `Hi group ${ann.handle}`)
  return { direct, group: new URL(ann.page.url()).pathname }
}

/** A short tag that differs for every screen name: made people must not share a handle. */
/** `a11y-<spec>-<theme>-<key>`: at most 30 characters with what the `people` fixture adds. */
const tag = (c: Pick<Ctx, 'spec' | 'theme'>, key: string) => `a11y-${c.spec}-${c.theme[0]}-${key}`
const tagOf = (name: string) => Array.from(name).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_679_616, 7).toString(36)

const withChats = (name: string, open: (c: Ctx, p: { ann: Person; bo: Person; cy: Person; direct: string; group: string }) => Promise<Page>, extra: Partial<Screen> = {}): Screen => ({
  name,
  ...extra,
  async open(c) {
    const [ann, bo, cy] = await c.people(tag(c, tagOf(name)), 3)
    const { direct, group } = await chats(ann!, bo!, cy!, c.t)
    return open(c, { ann: ann!, bo: bo!, cy: cy!, direct, group })
  },
})

export const MEMBER_SCREENS: Screen[] = [
  // Feed
  go('feed', '/', ({ page, t }) => Promise.all([expect(heading(page, t.feed.title)).toBeAttached(), feedReady(page)])),
  // The profile card beside the feed has its own Friends link (once the member has friends), so the tab is looked up in its group.
  go('feed friends', '/?tab=friends', ({ page, t }) =>
    expect(page.getByRole('group', { name: t.feed.tabsLabel }).getByRole('link', { name: t.feed.tab.friends })).toHaveAttribute('aria-current', 'page')),
  go('feed filtered', '/?filter=prompts', ({ page }) => feedReady(page)),
  {
    name: 'feed filter menu open',
    async open({ page, t }) {
      await page.goto('/')
      await feedReady(page)
      await page.getByRole('button', { name: prefix(t.feed.filterButton) }).click()
      await expect(page.getByRole('menuitemradio').first()).toBeVisible()
      return page
    },
  },
  // Composer, the six types (the phone shows the full screen, the desktop the dialog) and the market switch
  ...(['text', 'image', 'video', 'link', 'prompt', 'code'] as const).map((type) =>
    go(`composer ${type}`, `/compose?type=${type}`, async ({ page, t }) => {
      await expect(page.getByRole('heading', { name: t.composer.title }).first()).toBeVisible()
      await expect(page.getByRole('button', { name: t.composer.type[type], exact: true })).toHaveAttribute('aria-pressed', 'true')
    }),
  ),
  {
    name: 'composer code with the listing switch on',
    async open({ page, t }) {
      await page.goto('/compose?type=code')
      const toggle = page.getByRole('switch', { name: t.composer.listing.switch })
      await expect(toggle).toBeVisible()
      await toggle.click()
      await expect(page.getByLabel(t.composer.listing.title)).toBeVisible()
      return page
    },
  },
  // Posts
  go('post', `/p/${POST}`, ({ page }) => expect(page.locator('[data-slot="post-card"]')).toBeVisible()),
  {
    name: 'post reaction picker open',
    async open({ page, t }) {
      await page.goto(`/p/${LIKED_POST}`)
      const like = card(page).getByRole('button', { name: t.postCard.like, exact: true })
      await like.focus()
      await page.keyboard.press('ArrowUp')
      await expect(page.getByLabel(t.reactions.pickerLabel).first()).toBeVisible()
      return page
    },
  },
  go('post with image', `/p/${IMAGE_POST}`, ({ page }) => expect(page.locator('[data-slot="image-grid"] img').first()).toBeVisible(), { needsBucket: true }),
  {
    name: 'image viewer',
    needsBucket: true,
    async open({ page, t }) {
      await page.goto(`/p/${IMAGE_POST}`)
      await page.locator('[data-slot="image-grid"] button').first().click()
      const viewer = page.getByRole('dialog', { name: t.media.viewer.title })
      await expect(viewer).toBeVisible()
      await expect(viewer.locator('img').first()).toBeVisible()
      return page
    },
  },
  go('post with code and a market panel', `/p/${CODE_POST}`, ({ page }) => expect(page.locator('[data-slot="market-panel"]')).toBeVisible()),
  go('post market panel, comments tab', `/p/${LISTED_PROMPT}`, ({ page, t }) => expect(page.getByRole('tab', { name: t.market.tabs.comments })).toBeVisible()),
  {
    name: 'post market panel, reviews tab',
    async open({ page, t }) {
      await page.goto(`/p/${LISTED_PROMPT}`)
      await page.getByRole('tab', { name: t.market.tabs.reviews }).click()
      await expect(page.getByRole('tab', { name: t.market.tabs.reviews })).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('status', { name: t.market.reviews.loading })).toHaveCount(0)
      return page
    },
  },
  go('likers dialog', `/p/${LIKED_POST}?view=likers&post=${LIKED_POST}`, ({ page, t }) => expect(page.getByRole('dialog', { name: t.likers.title })).toBeVisible()),
  {
    name: 'code viewer',
    async open({ page, t }) {
      await page.goto(`/p/${POST}`)
      await card(page).getByRole('button', { name: t.repo.viewCode }).click()
      const viewer = page.locator('[data-slot="code-viewer"]')
      await expect(viewer.locator('[data-slot="readme"]')).toBeVisible()
      return page
    },
  },
  {
    name: 'live viewer',
    async open({ page, t }) {
      // The framed site is stubbed: no test depends on the network.
      await page.route('https://**.github.io/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Live fixture</title><h1>Live fixture</h1>' }))
      await page.goto(`/p/${LIVE_POST}`)
      await card(page).getByRole('button', { name: t.repo.openLive }).click()
      await expect(page.locator('[data-slot="live-viewer"]')).toBeVisible()
      return page
    },
  },
  // Market
  go('market', '/market', marketReady),
  go('market saved tab', '/market?tab=saved', marketReady),
  go('market my listings tab', '/market?tab=mine', marketReady),
  go('market category and sort', '/market?category=prompts&sort=saved', marketReady),
  go('market tag filter', '/market?tag=typescript', marketReady),
  go('market search', '/market?q=review', marketReady),
  go('market no results', '/market?q=zzzqqqxx', async (c) => {
    await marketReady(c)
    await expect(c.page.getByText(c.t.market.page.noResults.title)).toBeVisible()
  }),
  {
    name: 'market sort menu open',
    async open(c) {
      await c.page.goto('/market')
      await marketReady(c)
      await c.page.getByRole('button', { name: prefix(c.t.market.page.sortButton) }).click()
      await expect(c.page.getByRole('menuitemradio').first()).toBeVisible()
      return c.page
    },
  },
  // People, profile, alerts, settings
  go('people', '/people', ({ page, t }) => expect(heading(page, t.people.title)).toBeVisible()),
  go('people search', '/people?q=zzzqqq', ({ page, t }) => expect(page.getByRole('searchbox', { name: t.people.search })).toBeVisible()),
  go('profile of someone else', '/u/priya-n', ({ page }) => expect(page.getByRole('heading', { level: 1 })).toBeVisible()),
  go('own profile', '/u/e2e-member', ({ page }) => expect(page.getByRole('heading', { level: 1 })).toBeVisible()),
  go('alerts', '/alerts', ({ page, t }) => expect(heading(page, t.alerts.title)).toBeVisible()),
  go('settings', '/settings', ({ page, t }) => expect(heading(page, t.settings.title)).toBeVisible()),
  go('not found', '/no-such-page-here', ({ page, t }) => expect(page.getByRole('heading', { name: t.notFound.title })).toBeVisible()),
  {
    name: 'offline',
    async open({ page, t }) {
      await page.goto('/')
      await feedReady(page)
      await page.context().setOffline(true)
      await page.getByRole('link', { name: t.nav.people, exact: true }).first().click()
      await expect(page.getByText(t.states.offline).first()).toBeVisible()
      return page
    },
  },
]

export const ADMIN_SCREENS: Screen[] = [
  go('settings as admin (all sections)', '/settings', ({ page, t }) => expect(heading(page, t.settings.title)).toBeVisible()),
]

export const SIGNED_OUT_SCREENS: Screen[] = [
  go('welcome', '/welcome', ({ page, t }) => expect(heading(page, t.auth.welcome.title)).toBeVisible()),
  {
    name: 'welcome with errors',
    async open({ page, t }) {
      await page.goto('/welcome')
      await page.getByRole('button', { name: t.auth.signIn, exact: true }).click()
      await expect(page.getByRole('alert').first()).toBeVisible()
      return page
    },
  },
  go('create account', '/welcome/create', ({ page, t }) => expect(page.getByLabel(t.auth.create.inviteCode)).toBeVisible()),
  {
    name: 'create account with errors',
    async open({ page, t }) {
      await page.goto('/welcome/create')
      await page.getByRole('button', { name: t.auth.create.submit, exact: true }).click()
      await expect(page.getByRole('alert').first()).toBeVisible()
      return page
    },
  },
  {
    name: 'onboarding',
    async open({ page, lang, testInfo, t }) {
      // A new account that has not chosen a handle yet; the cookie lands in this browser.
      const who = `a11y-${lang}-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}-${Date.now() % 100000}`
      const signUp = await page.request.post('/api/auth/sign-up/email', {
        headers: { Origin: testInfo.project.use.baseURL ?? 'http://localhost:5174' },
        data: { name: `A11y ${who}`, email: `${who}@e2e.test`, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
      })
      expect(signUp.status()).toBe(200)
      await page.goto('/onboarding')
      await expect(heading(page, t.auth.onboarding.title)).toBeVisible()
      return page
    },
  },
]

/** Made people: the made person's own browser is the page that is audited. */
export const PEOPLE_SCREENS: Screen[] = [
  withChats('messages list', async (_c, { ann }) => {
    await ann.page.goto('/messages')
    await expect(ann.page.getByRole('link', { name: /Study/ })).toBeVisible()
    return ann.page
  }),
  withChats('thread, one to one', async ({ t }, { ann, direct }) => {
    await ann.page.goto(direct)
    await expect(ann.page.getByRole('log', { name: t.chat.thread.messages })).toBeVisible()
    return ann.page
  }),
  withChats('thread, group', async ({ t }, { ann, group }) => {
    await ann.page.goto(group)
    await expect(ann.page.getByRole('log', { name: t.chat.thread.messages })).toBeVisible()
    return ann.page
  }),
  withChats('group info', async ({ t }, { ann, group }) => {
    await ann.page.goto(`${group}/info`)
    await expect(ann.page.getByRole('heading', { name: t.chat.info.title }).first()).toBeVisible()
    return ann.page
  }),
  withChats('new group', async ({ t }, { ann }) => {
    await ann.page.goto('/messages/new')
    await expect(ann.page.getByLabel(t.chat.newGroup.nameLabel)).toBeVisible()
    return ann.page
  }),
  withChats(
    'chat dock: bubble',
    async ({ t }, { ann }) => {
      await ann.page.goto('/people')
      await expect(ann.page.getByRole('button', { name: prefix(t.dock.bubble.open) })).toBeVisible()
      return ann.page
    },
    { only: 'desktop' },
  ),
  withChats(
    'chat dock: bubble panel open',
    async ({ t }, { ann }) => {
      await ann.page.goto('/people')
      await ann.page.getByRole('button', { name: prefix(t.dock.bubble.open) }).click()
      await expect(ann.page.getByRole('dialog', { name: t.dock.listTitle })).toBeVisible()
      return ann.page
    },
    { only: 'desktop' },
  ),
  withChats(
    'chat dock: window and head',
    async ({ t }, { ann, bo, cy }) => {
      await ann.page.goto(`/u/${bo.handle}`)
      await ann.page.getByRole('main').getByRole('button', { name: t.chat.start.message }).click()
      await expect(ann.page.getByRole('dialog', { name: bo.name })).toBeVisible()
      await ann.page.goto(`/u/${cy.handle}`)
      await ann.page.getByRole('main').getByRole('button', { name: t.chat.start.message }).click()
      await expect(ann.page.getByRole('dialog', { name: cy.name })).toBeVisible()
      return ann.page
    },
    { only: 'desktop' },
  ),
  {
    name: 'likers dialog with reaction tabs',
      async open(c) {
      const { people, t } = c
      const [ann, bo, cy] = await people(tag(c, 'lk'), 3)
      const id = await reactedPost(ann!, bo!, cy!)
      await ann!.page.goto(`/p/${id}?view=likers&post=${id}`)
      const dialog = ann!.page.getByRole('dialog', { name: t.likers.title })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('tab').first()).toBeVisible()
      return ann!.page
    },
  },
  {
    name: 'listing dialog (own post)',
      async open(c) {
      const { people, t } = c
      const [ann] = await people(tag(c, 'ls'), 1)
      const created = await ann!.api.post('/api/data/posts', {
        data: { type: 'prompt', caption: `My prompt ${ann!.handle}`, prompt: 'Explain this stack trace line by line.' },
      })
      expect(created.ok(), await created.text()).toBe(true)
      const id: string = (await created.json()).data.id
      await ann!.page.goto(`/p/${id}?view=listing&post=${id}`)
      await expect(ann!.page.getByRole('dialog', { name: t.market.listing.titleNew })).toBeVisible()
      return ann!.page
    },
  },
  {
    name: 'feed with the new-posts pill',
      async open(c) {
      const { people, t } = c
      const [ann, bo] = await people(tag(c, 'np'), 2)
      await ann!.page.goto('/')
      await feedReady(ann!.page)
      const created = await bo!.api.post('/api/data/posts', { data: { type: 'text', caption: `Fresh ${bo!.handle}` } })
      expect(created.ok()).toBe(true)
      await expect(ann!.page.getByRole('button', { name: t.feed.newPosts_one.replace('{{count}}', '1') })).toBeVisible({ timeout: 40_000 })
      return ann!.page
    },
  },
]
