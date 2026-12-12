// A menu chunk that cannot load leaves the plain button, never the error screen; the next press loads it again (SPEC §10.2).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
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

describe('FeedControls when the menu chunk fails to load', () => {
  it('stays a plain button, not busy, and the next press loads the menu', async () => {
    render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <FeedControls tab="everyone" filter="all" /> }])} />)
    const button = screen.getByRole('button', { name: /Filter/i })
    await userEvent.click(button)
    await vi.waitFor(() => expect(button).not.toHaveAttribute('aria-busy'))
    expect(screen.getByRole('button', { name: /Filter/i })).toBe(button)
    expect(screen.queryByRole('menu')).toBeNull()
    state.fail = false
    vi.resetModules()
    await userEvent.click(button)
    expect(await screen.findByRole('menu')).toBeInTheDocument()
  })
})
