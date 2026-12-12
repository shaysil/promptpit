// A press that is still waiting for the menu's code (SPEC §10.2). The menu module loads once per file, so each case has its own file.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { FeedControls } from './FeedControls'

const state = vi.hoisted(() => ({ gate: Promise.resolve() }))
vi.mock('./FilterMenuPopup', async (importOriginal) => {
  await state.gate
  return importOriginal()
})

beforeAll(async () => {
  await initI18n('en')
})

function open() {
  render(
    <ThemeProvider>
      <RouterProvider router={createMemoryRouter([{ path: '/', element: <FeedControls tab="everyone" filter="all" /> }])} />
    </ThemeProvider>,
  )
  return screen.getByRole('button', { name: /Filter/i })
}

function hold() {
  let release!: () => void
  state.gate = new Promise<void>((resolve) => (release = resolve))
  return release
}

describe('FeedControls while the menu chunk is still loading', () => {
  it('marks the button busy, drops the press on Escape and when focus moves on, and opens when the press stays', async () => {
    const release = hold()
    const button = open()
    expect(button).not.toHaveAttribute('aria-busy')

    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-busy', 'true')
    await userEvent.keyboard('{Escape}')
    expect(button).not.toHaveAttribute('aria-busy')

    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(screen.getByRole('link', { name: 'Friends' }))
    expect(button).not.toHaveAttribute('aria-busy')

    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-busy', 'true')
    release()
    expect(await screen.findByRole('menu')).toBeInTheDocument()
  })
})
