import { DirectionProvider } from '@base-ui/react/direction-provider'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_ROUTES } from '@shared/data-api.ts'
import { overlayRegistry } from '@/app/overlay-registry'
import { createHttpDataLayer, DataProvider } from '@/data'
import { ME, OTHER, PATHS, data, failure, server, sessionHandlers } from '@/data/http/test-server'
import type { User } from '@/data/types'
import { isolate } from '@/lib/bidi'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { LikersDialog } from './LikersDialog'

const LIKERS = DATA_ROUTES.postLikers('p1')
const SOFIA: User = { ...OTHER, id: 'u3', handle: 'sofia', displayName: 'Sofia Alvarez' }

let likers: User[]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  likers = [SOFIA, ME, OTHER]
  server.use(
    ...sessionHandlers(),
    http.get(`*${LIKERS}`, () => data({ items: likers.map((user) => ({ user, reaction: 'like' })), counts: {} } as never)),
    http.get(`*${PATHS.friendState}`, ({ params }) =>
      data((params.otherId === 'me' ? { state: 'self' } : params.otherId === 'u3' ? { state: 'friends' } : { state: 'none' }) as never),
    ),
  )
})
afterEach(async () => {
  server.resetHandlers()
  onlineManager.setOnline(true)
  await initI18n('en')
})

function open(postId: string | null = 'p1', direction: 'ltr' | 'rtl' = 'ltr') {
  const onClose = vi.fn()
  const router = createMemoryRouter([
    { path: '/', element: <LikersDialog overlay={postId === null ? { view: 'likers' } : { view: 'likers', postId }} onClose={onClose} /> },
    { path: '/u/:handle', element: <p>profile screen</p> },
  ])
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DataProvider layer={createHttpDataLayer({ queryClient: new QueryClient() })}>
        <DirectionProvider direction={direction}>
          <RouterProvider router={router} />
        </DirectionProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { onClose, router }
}

const dialog = () => screen.findByRole('dialog', { name: en.likers.title })
const rows = () => screen.getAllByRole('listitem')

describe('LikersDialog (SPEC §6.7)', () => {
  it('is the registered likers overlay', () => {
    expect(overlayRegistry.likers).toBeDefined()
  })

  it('shows a placeholder while the likers load', async () => {
    server.use(http.get(`*${LIKERS}`, () => delay('infinite')))
    open()
    expect(await within(await dialog()).findByRole('status', { name: en.likers.loading })).toBeInTheDocument()
  })

  it('lists each person in the order the server gives (newest first) with avatar, name, handle and friend button', async () => {
    open()
    await dialog()
    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(rows().map((row) => within(row).getByRole('link').textContent)).toEqual(['Sofia Alvarez', 'Maya', 'Omar'])
    const [sofia, me, omar] = rows()
    expect(within(sofia!).getByRole('link')).toHaveAttribute('href', '/u/sofia')
    expect(within(sofia!).getByText('@sofia')).toHaveAttribute('dir', 'ltr')
    expect(sofia!.querySelector('[data-slot="avatar"]')).not.toBeNull()
    expect(await within(sofia!).findByRole('button', { name: new RegExp(en.friend.friends) })).toBeInTheDocument()
    expect(await within(omar!).findByRole('button', { name: en.friend.add })).toBeInTheDocument()
    // Add friend stays neutral in a row of people: one violet action per view.
    expect(within(omar!).getByRole('button', { name: en.friend.add }).className).not.toMatch(/\bbg-brand\b/)
    // Nothing to do about yourself.
    await waitFor(() => expect(within(me!).queryByRole('button')).toBeNull())
    // The actions sit together at the inline-end, room for another one later.
    expect(omar!.querySelector('[data-slot="liker-actions"]')).not.toBeNull()
    // A friend has Message beside the friend button; a person who is not a friend has none.
    expect(await within(sofia!).findByRole('button', { name: `Message ${isolate('Sofia Alvarez')}` })).toBeInTheDocument()
    expect(within(omar!).queryByRole('button', { name: /^Message/ })).toBeNull()
    expect(within(sofia!).getByRole('button', { name: /^Message/ }).closest('[data-slot="liker-actions"]')).toBe(sofia!.querySelector('[data-slot="liker-actions"]'))
  })

  it('a name opens that profile', async () => {
    const { router } = open()
    await dialog()
    await waitFor(() => expect(rows()).toHaveLength(3))
    await userEvent.click(within(rows()[0]!).getByRole('link'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/u/sofia'))
  })

  it('says so when nobody likes the post (any more)', async () => {
    likers = []
    open()
    expect(await within(await dialog()).findByText(en.likers.empty)).toBeInTheDocument()
  })

  it('says a missing post does not exist', async () => {
    server.use(http.get(`*${LIKERS}`, () => failure(404, 'not_found')))
    open()
    expect(await within(await dialog()).findByText(en.post.notFound)).toBeInTheDocument()
  })

  it('says a link without a post does not exist', async () => {
    open(null)
    expect(await within(await dialog()).findByText(en.post.notFound)).toBeInTheDocument()
  })

  it('offers Retry after a failure, without Pit', async () => {
    server.use(http.get(`*${LIKERS}`, () => failure(500, 'server')))
    open()
    const retry = await within(await dialog()).findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    expect(document.querySelector('svg[data-expression]')).toBeNull()
    server.use(http.get(`*${LIKERS}`, () => data({ items: likers.map((user) => ({ user, reaction: 'like' })), counts: {} } as never)))
    await userEvent.click(retry)
    await waitFor(() => expect(rows()).toHaveLength(3))
  })

  it('says it is offline', async () => {
    act(() => onlineManager.setOnline(false))
    open()
    expect(await within(await dialog()).findByText(en.states.offline)).toBeInTheDocument()
  })

  it('closes with its close button and with Escape', async () => {
    const { onClose } = open()
    await dialog()
    await userEvent.click(screen.getByRole('button', { name: en.common.close }))
    expect(onClose).toHaveBeenCalled()
    onClose.mockClear()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('a blocked friend among the likers has no Message button but keeps the Friends menu', async () => {
    likers = [{ ...SOFIA, blocked: true }, OTHER]
    open()
    await dialog()
    await waitFor(() => expect(rows()).toHaveLength(2))
    const [sofia] = rows()
    expect(await within(sofia!).findByRole('button', { name: new RegExp(en.friend.friends) })).toBeInTheDocument()
    expect(within(sofia!).queryByRole('button', { name: /^Message/ })).toBeNull()
  })

  it('a blocked liker has no Add friend and no note, and is still listed (SPEC §6.12)', async () => {
    likers = [SOFIA, { ...OTHER, blocked: true }]
    open()
    await dialog()
    await waitFor(() => expect(rows()).toHaveLength(2))
    const [sofia, omar] = rows()
    await within(sofia!).findByRole('button', { name: new RegExp(en.friend.friends) })
    await waitFor(() => expect(within(omar!).queryByRole('status')).toBeNull())
    expect(within(omar!).queryByRole('button')).toBeNull()
    expect(within(omar!).queryByText(en.friend.blocked)).toBeNull()
    expect(within(omar!).getByRole('link')).toHaveTextContent('Omar')
  })

  it('is in Hebrew', async () => {
    await initI18n('he')
    open()
    const box = await screen.findByRole('dialog', { name: he.likers.title })
    await waitFor(() => expect(within(box).getAllByRole('listitem')).toHaveLength(3))
    expect(await within(box).findByRole('button', { name: he.friend.add })).toBeInTheDocument()
  })

  describe('reactions (UX-spec §8.6)', () => {
    const MAYA = ME
    const mixed = () => {
      server.use(
        http.get(`*${LIKERS}`, () =>
          data({
            items: [
              { user: SOFIA, reaction: 'fire' },
              { user: MAYA, reaction: 'like' },
              { user: OTHER, reaction: 'fire' },
            ],
            counts: { like: 1, fire: 4 },
          } as never),
        ),
      )
    }

    it('shows All and one tab per reaction with people, the totals from the server, glyph and count', async () => {
      mixed()
      open()
      const box = await dialog()
      const tabs = await within(box).findByRole('tablist', { name: en.likers.tabs })
      const all = within(tabs).getAllByRole('tab')
      expect(all).toHaveLength(3)
      expect(all[0]).toHaveAccessibleName('All 5')
      expect(all[0]).toHaveAttribute('aria-selected', 'true')
      // Set order: like before fire; the name carries the count, the text the glyph and the count.
      expect(all[1]).toHaveAccessibleName('Like 1')
      expect(all[2]).toHaveAccessibleName('Fire 4')
      expect(all[2]).toHaveTextContent('\u{1F525}')
      expect(all[2]).toHaveTextContent('4')
      expect(all[2]!.className).toMatch(/hit-area/)
    })

    it('filters the list by the chosen tab, moves between tabs with the arrow keys and comes back with All', async () => {
      mixed()
      open()
      const box = await dialog()
      await waitFor(() => expect(rows()).toHaveLength(3))
      const [allTab, , fireTab] = within(box).getAllByRole('tab')
      await userEvent.click(fireTab!)
      await waitFor(() => expect(rows().map((row) => within(row).getByRole('link').textContent)).toEqual(['Sofia Alvarez', 'Omar']))
      expect(within(box).getByRole('tabpanel')).toBeInTheDocument()
      await userEvent.click(allTab!)
      await waitFor(() => expect(rows()).toHaveLength(3))
      allTab!.focus()
      await userEvent.keyboard('{ArrowRight}')
      expect(within(box).getAllByRole('tab')[1]).toHaveFocus()
    })

    it('puts a reaction badge on each row and says it to a screen reader as "Reacted: ..."', async () => {
      mixed()
      open()
      await dialog()
      await waitFor(() => expect(rows()).toHaveLength(3))
      const [sofia, maya] = rows()
      const badge = sofia!.querySelector('[data-reaction]')!
      expect(badge).toHaveAttribute('data-reaction', 'fire')
      expect(badge).toHaveAttribute('aria-hidden', 'true')
      expect(badge).toHaveClass('size-5')
      expect(maya!.querySelector('[data-reaction]')).toHaveAttribute('data-reaction', 'like')
      expect(within(sofia!).getByRole('link')).toHaveAccessibleDescription('Reacted: Fire')
      // The description is read through aria-describedby only: it is not part of the page.
      expect(sofia!.querySelector('[hidden]')).toHaveTextContent('Reacted: Fire')
      expect(within(maya!).getByRole('link')).toHaveAccessibleDescription('Reacted: Like')
    })

    it('hides the tab row when only one reaction exists, and the badge still shows', async () => {
      open()
      await dialog()
      await waitFor(() => expect(rows()).toHaveLength(3))
      expect(screen.queryByRole('tablist')).toBeNull()
      expect(rows()[0]!.querySelector('[data-reaction="like"]')).not.toBeNull()
    })

    it('is in Hebrew with the plural tab names', async () => {
      await initI18n('he')
      mixed()
      open()
      const box = await screen.findByRole('dialog', { name: he.likers.title })
      const tabs = await within(box).findAllByRole('tab')
      expect(tabs[0]).toHaveTextContent(he.likers.all)
      expect(tabs[0]).toHaveAccessibleName(`${he.likers.all} 5`)
      expect(tabs[2]).toHaveAccessibleName(`${he.reactions.name.fire} 4`)
      expect(within(box).getByRole('tablist')).toHaveAccessibleName(he.likers.tabs)
    })

    it('in Hebrew the arrow keys follow the visual direction: ArrowLeft goes to the next tab', async () => {
      await initI18n('he')
      mixed()
      open('p1', 'rtl')
      const box = await screen.findByRole('dialog', { name: he.likers.title })
      const tabs = await within(box).findAllByRole('tab')
      tabs[0]!.focus()
      await userEvent.keyboard('{ArrowLeft}')
      expect(within(box).getAllByRole('tab')[1]).toHaveFocus()
      await userEvent.keyboard('{ArrowRight}')
      expect(within(box).getAllByRole('tab')[0]).toHaveFocus()
    })

    it('tallies the tabs from the rows when the reply has no counts', async () => {
      server.use(
        http.get(`*${LIKERS}`, () =>
          data({
            items: [
              { user: SOFIA, reaction: 'fire' },
              { user: MAYA, reaction: 'like' },
              { user: OTHER, reaction: 'fire' },
            ],
            counts: {},
          } as never),
        ),
      )
      open()
      const tabs = await within(await dialog()).findAllByRole('tab')
      expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
      expect(tabs[0]).toHaveAccessibleName('All 3')
      expect(tabs[1]).toHaveAccessibleName('Like 1')
      expect(tabs[2]).toHaveAccessibleName('Fire 2')
    })
  })
})
