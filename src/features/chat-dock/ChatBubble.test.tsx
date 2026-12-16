// The chat bubble (PLAN UX.6, UX-spec §6): where it shows, its name and badge, the panel and its keys, and its place in the rail.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { onlineManager } from '@tanstack/react-query'
import { delay } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CHAT_ROUTES, type ConversationWire } from '@shared/chat-api.ts'
import { OverlayHost } from '@/app/OverlayHost'
import { createHttpDataLayer } from '@/data'
import { PATHS, data, empty, failure, server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { ME_USER, OMAR, PRIYA, YAEL, directWith, groupOf, mountWith, person, resetViewport, setViewport } from '@/test/thread-test-kit'
import { ChatDock } from './ChatDock'
import { MessagesPopover } from './DockListPopover'
import { dockStore } from './dock-state'

const DANA = person('u5', 'dana', 'Dana Levi')
const PEOPLE = [OMAR, YAEL, PRIYA, DANA]

let conversations: Record<string, ConversationWire>
let unread: number
let layer: ReturnType<typeof createHttpDataLayer>

const handlers = () => [
  http.get(`*${CHAT_ROUTES.unread()}`, () => data({ count: unread })),
  ...sessionHandlers(),
  http.get(`*${PATHS.users}`, () => data([ME_USER, ...PEOPLE] as never)),
  http.get(`*${PATHS.userFriends}`, () => data([] as never)),
  http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: [] })),
  http.get(`*${new URL(CHAT_ROUTES.direct('u2'), 'http://x').pathname}`, () => data(null as never)),
  http.get(`*${CHAT_ROUTES.conversations()}`, () => data({ items: Object.values(conversations) } as never)),
  http.get(`*${PATHS.chatConversation}`, ({ params }) => (conversations[String(params.id)] ? data(conversations[String(params.id)] as never) : failure(404, 'not_found'))),
  http.get(`*${PATHS.chatMessages}`, () => data({ items: [], hasMore: false } as never)),
  http.put(`*${PATHS.chatRead}`, () => empty()),
  http.get(`*${PATHS.user}`, ({ params }) => data((PEOPLE.find((p) => p.id === params.id) ?? OMAR) as never)),
  http.get(`*${PATHS.userByHandle}`, ({ params }) => {
    const found = PEOPLE.find((p) => p.handle === params.handle)
    return found ? data(found as never) : failure(404, 'not_found')
  }),
  http.get(`*${PATHS.friendState}`, () => data({ state: 'friends' } as never)),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await import('./Dock')
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
  dockStore.reload()
  dockStore.bind('me')
  unread = 0
  conversations = {
    c1: directWith(OMAR, { id: 'c1' }),
    c2: directWith(YAEL, { id: 'c2' }),
    c3: groupOf('Project X', [PRIYA, DANA], { id: 'c3' }),
    c4: directWith(PRIYA, { id: 'c4' }),
    c5: directWith(DANA, { id: 'c5' }),
  }
  server.use(...handlers())
  Element.prototype.scrollIntoView = () => {}
  setViewport(1280)
})
afterEach(async () => {
  server.resetHandlers()
  server.events.removeAllListeners()
  resetViewport()
  await initI18n('en')
})

const mount = (path = '/people') =>
  mountWith(
    <>
      <MessagesPopover />
      <ChatDock />
      <OverlayHost />
    </>,
    path,
    '*',
    (queryClient) => (layer = createHttpDataLayer({ queryClient })),
  )
const bubble = () => document.querySelector<HTMLElement>('[data-slot="chat-bubble"]')
const findBubble = async () => {
  await waitFor(() => expect(bubble()).not.toBeNull())
  return bubble()!
}
const heads = () => document.querySelectorAll<HTMLElement>('[data-slot="chat-head"]')
const windows = () => screen.queryAllByRole('dialog').filter((d) => d.matches('[data-slot="dock-window"]'))
const clearance = () => document.documentElement.style.getPropertyValue('--dock-clearance')

describe('where the bubble shows', () => {
  it('shows from 1120 px and not at 1119', async () => {
    setViewport(1119)
    const first = mount()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(bubble()).toBeNull()
    first.unmount()
    setViewport(1120)
    mount()
    expect(await findBubble()).toBeInTheDocument()
  })

  it.each(['/messages', '/messages/x'])('is hidden on %s and shows off it', async (path) => {
    const { router } = mount(path)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(bubble()).toBeNull()
    await act(() => router.navigate('/people'))
    expect(await findBubble()).toBeInTheDocument()
  })

  it('goes with the session', async () => {
    mount()
    await findBubble()
    act(() => (layer.session as unknown as { expire(): void }).expire())
    await waitFor(() => expect(bubble()).toBeNull())
  })
})

describe('the button', () => {
  it('is a 56 px button named "Open chats" with Pit thinking inside (hidden from the screen reader)', async () => {
    mount()
    const button = await findBubble()
    expect(button.tagName).toBe('BUTTON')
    expect(screen.getByRole('button', { name: en.dock.bubble.open })).toBe(button)
    expect(button.className).toMatch(/\bsize-14\b/)
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    const pit = await waitFor(() => {
      const svg = button.querySelector('svg[data-expression="thinking"]')
      expect(svg).not.toBeNull()
      return svg!
    })
    expect(pit).toHaveAttribute('aria-hidden', 'true')
    expect(pit.getAttribute('viewBox')).toBe('112 -28 272 272')
  })

  it('is neutral with the card shadow, no motion at rest and no transition, and no raw colour', async () => {
    mount()
    const button = await findBubble()
    expect(button.className).toMatch(/\bbg-brand-soft\b/)
    expect(button.className).toMatch(/\bborder-brand-line\b/)
    expect(button.className).toMatch(/\bshadow-card\b/)
    expect(button.className).not.toMatch(/(^|\s)(bg-brand|animate-\S+|transition\S*|duration-\S+|transform|scale-\S+)(\s|$)/)
    expect(button.className).not.toMatch(/#[0-9a-f]{3,8}\b|\[#/i)
  })

  it('has the 3 unread conversations in its name and shows the number as aria-hidden text', async () => {
    unread = 3
    mount()
    const button = await findBubble()
    await waitFor(() => expect(button).toHaveAccessibleName('Open chats, 3 unread conversations'))
    const badge = within(button).getByText('3')
    expect(badge).toHaveAttribute('aria-hidden', 'true')
  })

  it('shows no badge at 0', async () => {
    mount()
    const button = await findBubble()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(button).toHaveAccessibleName('Open chats')
    expect(button.textContent).toBe('')
  })

  it('says "99+" at 100, with the full count in the name', async () => {
    unread = 100
    mount()
    const button = await findBubble()
    await waitFor(() => expect(button).toHaveAccessibleName('Open chats, 100 unread conversations'))
    expect(within(button).getByText('99+')).toHaveAttribute('aria-hidden', 'true')
  })

  it('shows the same number as the Messages item', async () => {
    unread = 2
    mount()
    const button = await findBubble()
    await waitFor(() => expect(button).toHaveAccessibleName('Open chats, 2 unread conversations'))
    expect(document.querySelector('[data-slot="nav-messages"]')).toHaveAccessibleName('Messages, 2 unread conversations')
  })
})

describe('the panel', () => {
  it('opens on a click with the conversation list of the top bar, as a non-modal dialog named by its title', async () => {
    mount()
    const button = await findBubble()
    await userEvent.click(button)
    const dialog = await screen.findByRole('dialog', { name: en.dock.listTitle })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(dialog).not.toHaveAttribute('aria-modal', 'true')
    const list = within(dialog).getByRole('list', { name: en.dock.listTitle })
    expect(within(list).getAllByRole('button')).toHaveLength(5)
    expect(within(dialog).getByRole('link', { name: en.dock.seeAll })).toHaveAttribute('href', '/messages')
    expect(dialog.className).toMatch(/\bw-80\b/)
  })

  it('opens a window for the chosen row and closes', async () => {
    mount()
    await userEvent.click(await findBubble())
    const list = await screen.findByRole('list', { name: en.dock.listTitle })
    await userEvent.click(within(list).getByRole('button', { name: /Omar Haddad/ }))
    const window = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(window).toHaveAttribute('data-slot', 'dock-window')
    await waitFor(() => expect(screen.queryByRole('list', { name: en.dock.listTitle })).toBeNull())
    expect(dockStore.get().dock.open).toEqual(['c1'])
  })

  it('moves the focus into the new window\'s message box, from an empty dock and with a window already open', async () => {
    mount()
    const user = userEvent.setup()
    await user.click(await findBubble())
    await user.click(within(await screen.findByRole('list', { name: en.dock.listTitle })).getByRole('button', { name: /Omar Haddad/ }))
    const first = await screen.findByRole('dialog', { name: 'Omar Haddad' })
    await waitFor(() => expect(first.contains(document.activeElement)).toBe(true))
    expect(document.activeElement).toBe(within(first).getByRole('combobox', { name: en.chat.composer.label }))
    await user.click(bubble()!)
    await user.click(within(await screen.findByRole('list', { name: en.dock.listTitle })).getByRole('button', { name: /Priya Natarajan/ }))
    const second = await screen.findByRole('dialog', { name: 'Priya Natarajan' })
    await waitFor(() => expect(document.activeElement).toBe(within(second).getByRole('combobox', { name: en.chat.composer.label })))
  })

  it('closes on Escape and the bubble has the focus', async () => {
    mount()
    const button = await findBubble()
    const user = userEvent.setup()
    button.focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: en.dock.listTitle })
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: en.dock.listTitle })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(button))
  })

  it('closes on a click outside, and on the bubble again', async () => {
    mount()
    const button = await findBubble()
    await userEvent.click(button)
    await screen.findByRole('dialog', { name: en.dock.listTitle })
    await userEvent.click(document.body)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: en.dock.listTitle })).toBeNull())
    await userEvent.click(button)
    await screen.findByRole('dialog', { name: en.dock.listTitle })
    await userEvent.click(button)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: en.dock.listTitle })).toBeNull())
  })

  it('"See all in Messages" goes to /messages', async () => {
    const { router } = mount()
    await userEvent.click(await findBubble())
    await userEvent.click(await screen.findByRole('link', { name: en.dock.seeAll }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages'))
  })

  it('says when there are no chats yet', async () => {
    conversations = {}
    mount()
    await userEvent.click(await findBubble())
    expect(await screen.findByText(en.dock.empty)).toBeInTheDocument()
  })

  it('says it is offline in the panel when the list was never answered, and the bubble stays', async () => {
    server.use(http.get(`*${CHAT_ROUTES.conversations()}`, async () => (await delay('infinite'), data({ items: [] } as never))))
    mount()
    const button = await findBubble()
    try {
      await userEvent.click(button)
      await screen.findByRole('dialog', { name: en.dock.listTitle })
      act(() => onlineManager.setOnline(false))
      expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
      expect(bubble()).toBe(button)
    } finally {
      act(() => onlineManager.setOnline(true))
    }
  })

  it('does not scale under reduced motion', async () => {
    mount()
    await userEvent.click(await findBubble())
    const dialog = await screen.findByRole('dialog', { name: en.dock.listTitle })
    expect(dialog.className).toMatch(/motion-reduce:data-open:zoom-in-100/)
  })

  it('leaves the top bar Messages popover working, with the same list', async () => {
    mount()
    await findBubble()
    await userEvent.click(document.querySelector('[data-slot="nav-messages"]')!)
    const list = await screen.findByRole('list', { name: en.dock.listTitle })
    expect(within(list).getAllByRole('button')).toHaveLength(5)
    expect(screen.getByRole('dialog', { name: en.dock.listTitle })).toBeInTheDocument()
  })
})

describe('the rail', () => {
  it('has the bubble as its first child, below the heads, at the inline-end with no left or right class', async () => {
    for (const id of ['c1', 'c2', 'c3', 'c4']) dockStore.open(id)
    mount()
    await waitFor(() => expect(windows()).toHaveLength(3))
    await waitFor(() => expect(heads()).toHaveLength(1))
    const rail = document.querySelector<HTMLElement>('[data-slot="dock-rail"]')!
    expect(rail.firstElementChild).toBe(bubble())
    expect(rail.className).toMatch(/\bflex-col-reverse\b/)
    expect(Array.from(rail.children).slice(1)).toEqual(Array.from(heads()))
    const dock = document.querySelector<HTMLElement>('[data-slot="chat-dock"]')!
    expect(dock.className).toMatch(/\bpe-4\b/)
    expect(`${dock.className} ${rail.className} ${bubble()!.className}`).not.toMatch(/\b(left|right|pl|pr|ml|mr)-|text-left|text-right/)
  })

  it('keeps the page clear: 88 px with the bubble, 144 px with heads, 440 px with a window', async () => {
    mount()
    await waitFor(() => expect(clearance()).toBe('88px'))
    act(() => dockStore.open('c1'))
    await screen.findByRole('dialog', { name: 'Omar Haddad' })
    expect(clearance()).toBe('440px')
    act(() => dockStore.minimize('c1'))
    await waitFor(() => expect(clearance()).toBe('144px'))
    act(() => dockStore.open('c2'))
    act(() => dockStore.minimize('c2'))
    await waitFor(() => expect(clearance()).toBe('200px'))
    act(() => dockStore.close('c1'))
    act(() => dockStore.close('c2'))
    await waitFor(() => expect(clearance()).toBe('88px'))
  })
})

describe('in Hebrew', () => {
  it('names the bubble in Hebrew with the plural forms, and stands at the inline-end', async () => {
    await initI18n('he')
    unread = 2
    mount()
    const button = await findBubble()
    await waitFor(() => expect(button).toHaveAccessibleName(he.dock.bubble.openUnread_two))
    expect(button.className).not.toMatch(/\b(left|right)-/)
    expect(button.querySelector('[data-slot="badge"], span[aria-hidden]')?.className).toMatch(/-end-1\b/)
  })
})
