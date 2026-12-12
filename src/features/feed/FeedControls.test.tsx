// The filter button before its menu has loaded behaves as a menu button (SPEC §10.1, §10.2).
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeAll, describe, expect, it } from 'vitest'
import { initI18n } from '@/i18n'
import { FeedControls } from './FeedControls'

beforeAll(async () => {
  await initI18n('en')
})

function open() {
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <FeedControls tab="everyone" filter="all" /> }])} />)
  return screen.getByRole('button', { name: /Filter/i })
}

describe('FeedControls filter button', () => {
  it('is a plain menu button that is not busy until pressed', () => {
    const button = open()
    expect(button).toHaveAttribute('aria-haspopup', 'menu')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).not.toHaveAttribute('aria-busy')
  })

  it.each([
    ['ArrowDown', '{ArrowDown}', 0],
    ['Enter', '{Enter}', 0],
    ['Space', ' ', 0],
    ['ArrowUp', '{ArrowUp}', -1],
  ])('%s opens the menu with focus on its first (ArrowUp: last) item', async (_key, keys, index) => {
    open().focus()
    await userEvent.keyboard(keys)
    const items = await screen.findAllByRole('menuitemradio')
    await waitFor(() => expect(items.at(index)).toHaveFocus())
  })

  it('uses the first-press hint once: Escape, then Enter, does not jump to the last item', async () => {
    open().focus()
    await userEvent.keyboard('{ArrowUp}')
    const items = await screen.findAllByRole('menuitemradio')
    await waitFor(() => expect(items.at(-1)).toHaveFocus())
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    const trigger = screen.getByRole('button', { name: /Filter/i })
    await waitFor(() => expect(trigger).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    const again = await screen.findAllByRole('menuitemradio')
    expect(again.at(-1)).not.toHaveFocus()
  })
})

