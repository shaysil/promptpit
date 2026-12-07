import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, useLocation } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import i18n, { initI18n } from '@/i18n'
import { NewPostButton } from './NewPostButton'

// Register stand-ins so an overlay (`?view=compose`) is a real, rendered one.
vi.mock('../overlay-registry', () => ({ overlayRegistry: { compose: () => null, likers: () => null } }))

beforeAll(async () => {
  await initI18n('en')
})
afterEach(async () => {
  await i18n.changeLanguage('en')
})

function Probe() {
  const { pathname, search } = useLocation()
  return (
    <>
      <output data-testid="url">{pathname + search}</output>
      <NewPostButton />
    </>
  )
}

function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <Probe /> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

const url = () => screen.getByTestId('url').textContent

describe('NewPostButton', () => {
  it('is a primary button named "New post" that is 44 px', () => {
    renderAt('/people?tab=x')
    const button = screen.getByRole('button', { name: 'New post' })
    expect(button).toHaveClass('bg-brand', 'text-brand-foreground', 'rounded-pill')
    expect(button).toHaveClass('h-11')
    expect(button).not.toHaveClass('shadow-fab')
  })

  it('opens the compose overlay once, keeping the page and its query', async () => {
    const router = renderAt('/people?tab=x')
    await userEvent.click(screen.getByRole('button', { name: 'New post' }))
    await waitFor(() => expect(url()).toBe('/people?tab=x&view=compose'))
    expect(router.state.location.pathname).toBe('/people')
  })

  it('does not open it a second time while it is already open', async () => {
    const router = renderAt('/people?view=compose')
    const key = router.state.location.key
    await userEvent.click(screen.getByRole('button', { name: 'New post' }))
    await userEvent.click(screen.getByRole('button', { name: 'New post' }))
    // A second open() would navigate again (new key, a pushed history entry).
    expect(router.state.location.key).toBe(key)
    expect(router.state.historyAction).toBe('POP')
    expect(url()).toBe('/people?view=compose')
  })

  it('is absent on /compose', () => {
    renderAt('/compose')
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull()
  })

  it('stays mounted behind an overlay, so the dialog can return focus to it', () => {
    renderAt('/people?view=compose')
    expect(screen.getByRole('button', { name: 'New post' })).toBeInTheDocument()
  })
})


describe('NewPostButton in Hebrew', () => {
  it('shows the impersonal label', async () => {
    await i18n.changeLanguage('he')
    renderAt('/')
    expect(screen.getByRole('button', { name: 'פוסט חדש' })).toHaveTextContent('פוסט חדש')
  })
})
