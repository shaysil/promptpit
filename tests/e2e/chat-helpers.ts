// Small helpers the RC.22 chat and live specs share (locators by role and by the i18n strings, never by CSS class).
import type { Locator, Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { isolate } from '../../src/lib/bidi.ts'

export type Strings = typeof en
export const LANGS = [['en', en], ['he', he]] as const satisfies readonly (readonly ['en' | 'he', Strings])[]
export { isolate }

/** The address of a conversation's thread: `/messages/<id>`, never `/messages/new` (the new-group page), which also fits `[^/?#]+`. */
export const THREAD_URL = /\/messages\/(?!new(?:[?#]|$))[^/?#]+$/

export const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

/** The messages of the open thread (the `log`), and one message by its text. */
export const log = (page: Page, t: Strings) => page.getByRole('log', { name: t.chat.thread.messages })
export const message = (page: Page, t: Strings, text: string): Locator =>
  log(page, t).locator('li[data-slot="message"]').filter({ hasText: text })

export const composer = (page: Page, t: Strings) => page.getByRole('combobox', { name: t.chat.composer.label })

/** Types a message and presses the Send button (Enter adds a new line below 640 px). */
export async function send(page: Page, t: Strings, text: string): Promise<void> {
  await composer(page, t).fill(text)
  await page.getByRole('button', { name: t.chat.composer.send, exact: true }).click()
}

/** The conversation row (a link) with this name in the list. */
export const row = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(escape(name)) })

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** A client id the server accepts (26 Crockford characters; the server does not check the time part). */
export const clientId = () => Array.from({ length: 26 }, () => CROCKFORD[Math.floor(Math.random() * 32)]).join('')
