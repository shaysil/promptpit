// Chat over the real `/api/ws`, proven from the frames (owner request 2026-12-16). Every test makes its own people (see
// `people` in fixtures.ts): each in a browser context of its own, with its own real socket, and no route mocking of the
// socket. A change counts as live when (a) the matching server frame (`message.new`, `typing`, `read`, `presence`, ...)
// reached that page's socket and (b) the page needed no HTTP read for it: with the socket open the 30 s polling is off, so
// nothing is fetched, and the 5 s expect timeout never reaches a poll. No test sleeps; each waits on a frame or on the UI.
import type { Page, WebSocket } from '@playwright/test'
import { clientId, composer, isolate, LANGS, log, message, noSidewaysScroll, row, send, THREAD_URL } from './chat-helpers.ts'
import { expect, test, type Person } from './fixtures.ts'

interface Frame {
  t: string
  [key: string]: unknown
}

/** What one page's `/api/ws` sockets received, the sockets it opened, and the chat reads it made over HTTP. Start it before `goto`. */
function watch(page: Page) {
  const frames: Frame[] = []
  const sockets: WebSocket[] = []
  const reads: string[] = []
  page.on('websocket', (ws) => {
    if (new URL(ws.url()).pathname !== '/api/ws') return
    sockets.push(ws)
    ws.on('framereceived', (frame) => {
      try {
        frames.push(JSON.parse(String(frame.payload)) as Frame)
      } catch {
        // A frame that is not JSON is not one of ours.
      }
    })
  })
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    // The read polling and catch-up make for a thread: its messages (an event refetches the list and the unread count as hints, which is not polling).
    if (request.method() === 'GET' && /^\/api\/data\/conversations\/[^/]+\/messages$/.test(pathname)) reads.push(pathname)
  })
  const count = (t: string, match: (frame: Frame) => boolean = () => true) => frames.filter((f) => f.t === t && match(f)).length
  const messageNew = (body: string) => count('message.new', (f) => (f.message as { body?: string }).body === body)
  return { frames, sockets, reads, count, messageNew }
}
type Watch = ReturnType<typeof watch>

/** Waits until the person's socket is open and the server holds it (a friend sees them online, a frame came back). */
const online = (page: Page, t: { messages: { online: string } }) =>
  page.getByText(t.messages.online, { exact: true }).and(page.locator('p')) // the header line (the list row's copy is screen-reader only)

const nav = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true }).or(page.getByRole('navigation').getByRole('button', { name, exact: true }))

/** Ann opens the thread with Bo and sends the first message; Bo opens it. Both are in the thread when this returns. */
async function openDirect(ann: Person, bo: Person, t: Parameters<typeof send>[1], first: string): Promise<string> {
  await ann.page.goto(`/messages/to/${bo.handle}`)
  await send(ann.page, t, first)
  await expect(ann.page).toHaveURL(THREAD_URL)
  const id = new URL(ann.page.url()).pathname.split('/').pop()!
  await bo.page.goto(`/messages/${id}`)
  await expect(message(bo.page, t, first)).toBeVisible()
  await expect(composer(bo.page, t)).toBeVisible()
  return id
}

/**
 * Ann sends `target` a direct message and waits for its `message.new` on the target's socket. The hub fans events out in the
 * order they were published (the serialized `tail` in `api/_realtime/hub.ts`), so every event published before this one has been
 * sent on that socket by the time this one arrives: an event not seen by then is not coming.
 */
async function barrier(from: Person, target: Person, watched: Watch, body: string): Promise<void> {
  const sent = await from.api.post('/api/data/conversations/direct/messages', { data: { userId: target.id, clientId: clientId(), body } })
  expect(sent.ok(), body).toBe(true)
  await expect.poll(() => watched.messageNew(body)).toBe(1)
}

for (const [lang, t] of LANGS) {
  test.describe(`chat over the socket (${lang})`, () => {
    test.use({ lang })

    test('1:1: a message, typing and read cross as frames, with no HTTP read, in both directions', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('rt1', 2)
      const annW = watch(ann.page)
      const boW = watch(bo.page)
      const id = await openDirect(ann, bo, t, 'first')
      // Both sockets are held by the server: each sees the other online, so what follows can only travel by the socket.
      await expect(online(ann.page, t)).toBeVisible()
      await expect(online(bo.page, t)).toBeVisible()
      expect(annW.sockets).toHaveLength(1)
      expect(boW.sockets).toHaveLength(1)
      const mark = { ann: annW.reads.length, bo: boW.reads.length }

      // Ann to Bo: the `message.new` frame reaches Bo's socket, the bubble shows, and Bo reads nothing over HTTP.
      await send(ann.page, t, 'live to bo')
      await expect(message(bo.page, t, 'live to bo')).toBeVisible()
      expect(boW.messageNew('live to bo')).toBe(1)
      // Bo has the thread open and focused: his `read` goes back to Ann as a frame, and "Seen" shows.
      await expect.poll(() => annW.count('read', (f) => f.userId === bo.id && f.conversationId === id)).toBeGreaterThan(0)
      await expect(log(ann.page, t).locator('[data-slot="receipt-line"]')).toHaveText(t.chat.receipt.seen)

      // Bo types: the `typing` frame (named for Bo) reaches Ann only, and the line shows his name.
      await composer(bo.page, t).pressSequentially('typing now', { delay: 30 })
      await expect.poll(() => annW.count('typing', (f) => f.userId === bo.id && f.conversationId === id)).toBeGreaterThan(0)
      await expect(ann.page.locator('[data-slot="typing-line"]')).toHaveText(t.chat.typing.one.replace('{{name}}', isolate(bo.name)))
      expect(boW.count('typing', (f) => f.userId === bo.id)).toBe(0) // never echoed to the typist

      // Bo to Ann: the same the other way.
      await bo.page.getByRole('button', { name: t.chat.composer.send, exact: true }).click()
      await expect(message(ann.page, t, 'typing now')).toBeVisible()
      expect(annW.messageNew('typing now')).toBe(1)
      await expect(ann.page.locator('[data-slot="typing-line"]')).toHaveText('')
      // The sender's own other tabs get the message too (`message.new` goes to the author): it came back to Bo as a frame.
      await expect.poll(() => boW.messageNew('typing now')).toBe(1)

      expect(annW.reads.slice(mark.ann), 'Ann read nothing over HTTP').toEqual([])
      expect(boW.reads.slice(mark.bo), 'Bo read nothing over HTTP').toEqual([])
      expect(annW.sockets).toHaveLength(1) // no reconnect on the way
      expect(boW.sockets).toHaveLength(1)
      expect(await noSidewaysScroll(ann.page)).toBe(true)
    })

    test('1:1: a message to a chat that is not open raises the badge by frame, and opening it clears the badge and tells the sender', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('rt2', 2)
      const annW = watch(ann.page)
      const boW = watch(bo.page)
      const id = await openDirect(ann, bo, t, 'first')
      // Bo leaves the thread for People, and waits for his first unread count: from here the badge can only come by the socket.
      const firstCount = bo.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/data/conversations/unread')
      await bo.page.goto('/people')
      await firstCount
      await expect(online(ann.page, t)).toBeVisible()
      const badged = nav(bo.page, t.nav.messagesBadge_one.replace('{{label}}', t.nav.messages).replace('{{count}}', '1'))
      await expect(nav(bo.page, t.nav.messages)).toBeVisible()
      await expect(badged).toHaveCount(0)

      await send(ann.page, t, 'while you were away')
      await expect(badged).toBeVisible()
      expect(boW.messageNew('while you were away')).toBe(1)

      // Bo opens the thread: the badge clears and Ann's "Seen" arrives as a `read` frame.
      const readsBefore = annW.count('read', (f) => f.userId === bo.id)
      await bo.page.goto(`/messages/${id}`)
      await expect(message(bo.page, t, 'while you were away')).toBeVisible()
      await expect(badged).toHaveCount(0)
      await expect(nav(bo.page, t.nav.messages)).toBeVisible()
      await expect.poll(() => annW.count('read', (f) => f.userId === bo.id)).toBeGreaterThan(readsBefore)
      await expect(log(ann.page, t).locator('[data-slot="receipt-line"]')).toHaveText(t.chat.receipt.seen)
    })

    test('presence: a friend is online while a socket is open, offline when the page closes, online again on the next page', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('rtpres', 2)
      const annW = watch(ann.page)
      await openDirect(ann, bo, t, 'hello')
      await expect(online(ann.page, t)).toBeVisible()
      expect(annW.count('presence', (f) => f.userId === bo.id && f.online === true)).toBeGreaterThan(0)

      // Bo's page closes: the server drops his socket and Ann gets `presence` offline, with no reload.
      await bo.page.close()
      await expect.poll(() => annW.count('presence', (f) => f.userId === bo.id && f.online === false)).toBeGreaterThan(0)
      await expect(online(ann.page, t)).toHaveCount(0)
      expect(annW.sockets).toHaveLength(1)

      // Bo opens the app again (same account, a new page, a new socket): Ann sees him online once more.
      const again = await bo.context.newPage()
      await again.goto('/people')
      await expect(online(ann.page, t)).toBeVisible()
      expect(annW.count('presence', (f) => f.userId === bo.id && f.online === true)).toBeGreaterThan(1)
    })

    test('resilience: a receiver whose socket is cut reconnects and catches up the messages it missed, once each', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('rtdrop', 2)
      // Bo's socket goes through a pass-through to the real `/api/ws` (the same server, the same frames), so the test can cut it
      // and refuse the next connections: a browser keeps an open socket when the network is switched off, so that is no cut.
      const link = { connects: 0, refuse: false, frames: [] as Frame[], cut: () => {} }
      await bo.page.routeWebSocket('**/api/ws', (ws) => {
        if (link.refuse) {
          void ws.close({ code: 1011 })
          return
        }
        link.connects++
        const server = ws.connectToServer()
        server.onMessage((data) => {
          try {
            link.frames.push(JSON.parse(String(data)) as Frame)
          } catch {
            // Not one of ours.
          }
          ws.send(data)
        })
        link.cut = () => {
          void server.close()
          void ws.close({ code: 1011 })
        }
      })
      const boW = watch(bo.page)
      const id = await openDirect(ann, bo, t, 'first')
      await expect(online(ann.page, t)).toBeVisible()
      expect(link.connects).toBe(1)

      // The cut: the server sees Bo go (Ann gets `presence` offline), and the next connections are refused.
      link.refuse = true
      link.cut()
      await expect(online(ann.page, t)).toHaveCount(0)
      // Ann sends twice meanwhile (HTTP, as Ann): Bo has nothing yet.
      for (const body of ['missed one', 'missed two']) {
        const sent = await ann.api.post(`/api/data/conversations/${id}/messages`, { data: { clientId: clientId(), body } })
        expect(sent.ok(), body).toBe(true)
      }
      await expect(message(ann.page, t, 'missed two')).toBeVisible()
      await expect(message(bo.page, t, 'missed one')).toHaveCount(0)
      expect(link.frames.some((f) => f.t === 'message.new' && (f.message as { body?: string }).body === 'missed one')).toBe(false)

      // The link is back (the browser says it is online, so the client reconnects at once): a new socket, then the thread
      // catches up from its newest message id over HTTP, each message once. An `online` event that lands while the client is
      // between two attempts may find no socket to replace, so it is repeated until the new connection is there.
      const readsBefore = boW.reads.length
      link.refuse = false
      await expect
        .poll(async () => {
          await bo.page.evaluate(() => window.dispatchEvent(new Event('online')))
          return link.connects
        })
        .toBe(2)
      await expect(message(bo.page, t, 'missed one')).toHaveCount(1)
      await expect(message(bo.page, t, 'missed two')).toHaveCount(1)
      expect(boW.reads.length).toBeGreaterThan(readsBefore) // the catch-up read
      await expect(online(ann.page, t)).toBeVisible()
      // A message after the reconnect comes live again, over the new socket.
      await send(ann.page, t, 'after the gap')
      await expect(message(bo.page, t, 'after the gap')).toBeVisible()
      expect(link.frames.filter((f) => f.t === 'message.new' && (f.message as { body?: string }).body === 'after the gap')).toHaveLength(1)
      // Nothing was doubled on screen by the live message that followed the catch-up.
      await expect(message(bo.page, t, 'missed one')).toHaveCount(1)
      await expect(message(bo.page, t, 'missed two')).toHaveCount(1)
      expect(link.connects).toBe(2)
    })

    test('sign-out in one tab closes the socket of the other tab of that session, which stays closed', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('rtout', 2)
      const annW = watch(ann.page)
      const tabOne = bo.page
      const tabTwo = await bo.context.newPage()
      const tabTwoW = watch(tabTwo)
      const oneW = watch(tabOne)
      await openDirect(ann, bo, t, 'hello')
      await tabTwo.goto('/people')
      await expect(online(ann.page, t)).toBeVisible()
      await expect.poll(() => tabTwoW.sockets.length).toBe(1)

      // Sign-out in the first tab ends the session; the server closes every socket of it (4001) and both tabs end on Sign in.
      await tabOne.getByRole('button', { name: t.nav.profile, exact: true }).click()
      await tabOne.getByRole('menuitem', { name: t.auth.signOut }).click()
      await expect(tabOne.getByRole('heading', { level: 1, name: t.auth.welcome.title })).toBeVisible()
      await expect.poll(() => tabTwoW.sockets[0]!.isClosed()).toBe(true)
      await expect.poll(() => oneW.sockets[0]!.isClosed()).toBe(true)
      await expect(tabTwo.getByRole('heading', { level: 1, name: t.auth.welcome.title })).toBeVisible()
      await expect(online(ann.page, t)).toHaveCount(0)
      expect(annW.count('presence', (f) => f.userId === bo.id && f.online === false)).toBeGreaterThan(0)
      // The session is gone for HTTP too, and no tab reconnected after the 4001: this is checked last, after the Sign in
      // pages are up, when a reconnect would already have started.
      expect((await bo.api.get('/api/data/me')).status()).toBe(401)
      expect(tabTwoW.sockets).toHaveLength(1)
      expect(oneW.sockets).toHaveLength(1)
    })

    test('group of 3: a message, typing and a rename reach both others as frames; a member who leaves, and one who is removed, get nothing more', async ({ people }) => {
      test.slow()
      const [ann, bo, cy] = await people('rtgrp', 3)
      const group = `Trio ${ann.handle}`
      const w = { ann: watch(ann.page), bo: watch(bo.page), cy: watch(cy.page) }
      const systemLine = (page: Page, text: string) => page.locator('[data-slot="system-line"]').filter({ hasText: text })
      const system = (key: 'created' | 'removed' | 'left', actor: string, target?: string) =>
        t.chat.system[key].replace('{{actor}}', isolate(actor)).replace('{{target}}', isolate(target ?? ''))

      // Ann makes the group with the two friends; both others have the thread open.
      await ann.page.goto('/messages/new')
      await ann.page.getByLabel(t.chat.newGroup.nameLabel).fill(group)
      await ann.page.getByRole('checkbox', { name: new RegExp(bo.handle) }).click()
      await ann.page.getByRole('checkbox', { name: new RegExp(cy.handle) }).click()
      await bo.page.goto('/messages')
      await cy.page.goto('/messages')
      await ann.page.getByRole('button', { name: t.chat.newGroup.create, exact: true }).click()
      await expect(ann.page.getByRole('heading', { level: 1, name: group })).toBeVisible() // the thread: /messages/new matches the address alone
      const id = new URL(ann.page.url()).pathname.split('/').pop()!
      await row(bo.page, group).click()
      await row(cy.page, group).click()
      await expect(composer(bo.page, t)).toBeVisible()
      await expect(composer(cy.page, t)).toBeVisible()
      const created = system('created', ann.name)
      await expect(systemLine(bo.page, created)).toBeVisible()
      await expect(systemLine(cy.page, created)).toBeVisible()
      await expect.poll(() => w.bo.sockets.length).toBe(1)
      await expect.poll(() => w.cy.sockets.length).toBe(1)
      const marks = { bo: w.bo.reads.length, cy: w.cy.reads.length }

      // One message reaches both, by frame, with no HTTP read; "Seen by 2 people" comes back to Ann.
      await send(ann.page, t, 'hello trio')
      await expect(message(bo.page, t, 'hello trio')).toBeVisible()
      await expect(message(cy.page, t, 'hello trio')).toBeVisible()
      expect(w.bo.messageNew('hello trio')).toBe(1)
      expect(w.cy.messageNew('hello trio')).toBe(1)
      await expect(ann.page.getByRole('button', { name: t.chat.receipt.seenBy_two.replace('{{count}}', '2') })).toBeVisible()
      expect(w.bo.reads.slice(marks.bo)).toEqual([])
      expect(w.cy.reads.slice(marks.cy)).toEqual([])

      // Typing in the group goes to every other member.
      await composer(bo.page, t).pressSequentially('bo here', { delay: 30 })
      await expect.poll(() => w.cy.count('typing', (f) => f.userId === bo.id)).toBeGreaterThan(0)
      await expect(cy.page.locator('[data-slot="typing-line"]')).toHaveText(t.chat.typing.one.replace('{{name}}', isolate(bo.name)))
      await expect(ann.page.locator('[data-slot="typing-line"]')).toHaveText(t.chat.typing.one.replace('{{name}}', isolate(bo.name)))
      await bo.page.getByRole('button', { name: t.chat.composer.send, exact: true }).click()
      await expect(message(cy.page, t, 'bo here')).toBeVisible()
      await expect(message(ann.page, t, 'bo here')).toBeVisible()

      // A rename (`conversation.changed`) reaches both, with no reload.
      const renamed = `${group} v2`
      const patched = await ann.api.patch(`/api/data/conversations/${id}`, { data: { name: renamed } })
      expect(patched.ok(), await patched.text()).toBe(true)
      await expect(bo.page.getByRole('heading', { level: 1, name: renamed })).toBeVisible()
      await expect(cy.page.getByRole('heading', { level: 1, name: renamed })).toBeVisible()

      // Cy leaves from the group info: Ann and Bo see the system line live, and Cy goes back to his list.
      await cy.page.getByRole('link', { name: t.chat.thread.info }).click()
      await cy.page.getByRole('button', { name: t.chat.info.leave, exact: true }).click()
      await cy.page.getByRole('dialog', { name: t.chat.info.leaveTitle }).getByRole('button', { name: t.chat.info.leaveConfirm, exact: true }).click()
      await expect(systemLine(ann.page, system('left', cy.name))).toBeVisible()
      await expect(systemLine(bo.page, system('left', cy.name))).toBeVisible()

      // After Cy left, Ann sends: Bo has it by frame. Cy gets no `message.new` for it. The proof is an ordered barrier: the hub
      // publishes in one serialized order (`tail` in api/_realtime/hub.ts), so on Cy's socket a later event comes after every
      // earlier one. Ann then sends Cy a direct message, which Cy is a member of; once its `message.new` is on Cy's socket,
      // the group message, published before it, has had its turn and did not come.
      await send(ann.page, t, 'after cy left')
      await expect(message(bo.page, t, 'after cy left')).toBeVisible()
      expect(w.bo.messageNew('after cy left')).toBe(1)
      await expect.poll(() => w.ann.messageNew('after cy left')).toBe(1)
      await barrier(ann, cy, w.cy, 'barrier for cy')
      expect(w.cy.messageNew('after cy left')).toBe(0)
      // Cy still reads the period he was in, but cannot write.
      await cy.page.goto(`/messages/${id}`)
      await expect(message(cy.page, t, 'hello trio')).toBeVisible()
      await expect(message(cy.page, t, 'after cy left')).toHaveCount(0)
      await expect(cy.page.getByText(t.chat.readOnly.left)).toBeVisible()

      // Ann removes Bo from the info: Bo sees it live, then receives nothing more.
      await ann.page.getByRole('link', { name: t.chat.thread.info }).click()
      await ann.page.getByRole('button', { name: t.chat.info.remove.replace('{{name}}', bo.name), exact: true }).click()
      await ann.page.getByRole('dialog', { name: t.chat.info.removeTitle.replace('{{name}}', isolate(bo.name)) }).getByRole('button', { name: t.chat.info.removeConfirm, exact: true }).click()
      await expect(bo.page.getByText(t.chat.readOnly.left)).toBeVisible()
      await ann.page.goBack()
      await expect(systemLine(ann.page, system('removed', ann.name, bo.name))).toBeVisible()
      await send(ann.page, t, 'only ann now')
      await expect(message(ann.page, t, 'only ann now')).toBeVisible()
      // The message is published (the author's own socket has its echo) before the barrier is sent.
      await expect.poll(() => w.ann.messageNew('only ann now')).toBe(1)
      await barrier(ann, bo, w.bo, 'barrier for bo')
      expect(w.bo.messageNew('only ann now')).toBe(0)
      await expect(message(bo.page, t, 'only ann now')).toHaveCount(0)
    })
  })
}
