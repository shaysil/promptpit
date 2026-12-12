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

describe('FeedControls, a press dropped by a tap on empty space', () => {
  it('does not open the menu when the code arrives later', async () => {
    const release = hold()
    const button = open()
    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-busy', 'true')
    // A tap on the page, away from the button: a phone gives no blur for it.
    await userEvent.pointer({ keys: '[MouseLeft]', target: document.body })
    expect(button).not.toHaveAttribute('aria-busy')
    release()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(screen.queryByRole('menu')).toBeNull()
  })
})
