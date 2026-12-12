// A menu chunk that cannot load leaves the plain button, never the error screen; the next press loads it again (SPEC §10.2).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToasterHost } from '@/components/ToasterHost'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { FeedControls } from './FeedControls'

const state = vi.hoisted(() => ({ fail: true }))
vi.mock('./FilterMenuPopup', async (importOriginal) => {
  if (state.fail) throw new Error('Failed to fetch dynamically imported module')
  return importOriginal()
})

beforeAll(async () => {
  await initI18n('en')
})
beforeEach(() => {
  state.fail = true
})

function open() {
  render(
    <ThemeProvider>
      <RouterProvider router={createMemoryRouter([{ path: '/', element: <FeedControls tab="everyone" filter="all" /> }])} />
      <ToasterHost />
    </ThemeProvider>,
  )
  return screen.getByRole('button', { name: /Filter/i })
}

describe('FeedControls when the menu chunk fails to load', () => {
  it('stays a plain button, says so in a toast, and the next press loads the menu', async () => {
    const button = open()
    await userEvent.click(button)
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument()
    expect(button).not.toHaveAttribute('aria-busy')
    expect(screen.getByRole('button', { name: /Filter/i })).toBe(button)
    expect(screen.queryByRole('menu')).toBeNull()
    state.fail = false
    await userEvent.click(button)
    expect(await screen.findByRole('menu')).toBeInTheDocument()
  })
})
