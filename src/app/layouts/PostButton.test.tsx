import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, useLocation } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import i18n, { initI18n } from '@/i18n'
import { PostButton } from './PostButton'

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
      <PostButton />
    </>
  )
}

function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <Probe /> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

const url = () => screen.getByTestId('url').textContent

describe('PostButton (the top bar Post item)', () => {
  it('is a button named "Post" laid out like the other top bar items, not a violet button', () => {
    renderAt('/people?tab=x')
    const button = screen.getByRole('button', { name: 'Post' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveClass('min-w-[60px]', 'md:min-w-[76px]', 'h-[60px]', 'flex-col', 'text-small', 'text-muted-foreground')
    expect(button).not.toHaveClass('bg-brand')
    expect(button.querySelector('svg')).toHaveClass('size-[22px]')
    expect(button).toHaveTextContent('Post')
  })

  it('opens the compose overlay once, keeping the page and its query', async () => {
    const router = renderAt('/people?tab=x')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(url()).toBe('/people?tab=x&view=compose'))
    expect(router.state.location.pathname).toBe('/people')
  })

  it('does not open it a second time while it is already open', async () => {
    const router = renderAt('/people?view=compose')
    const key = router.state.location.key
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    // A second open() would navigate again (new key, a pushed history entry).
    expect(router.state.location.key).toBe(key)
    expect(router.state.historyAction).toBe('POP')
    expect(url()).toBe('/people?view=compose')
  })

  it('stays mounted behind an overlay, so the dialog can return focus to it', () => {
    renderAt('/people?view=compose')
    expect(screen.getByRole('button', { name: 'Post' })).toBeInTheDocument()
  })
})

describe('PostButton in Hebrew', () => {
  it('shows the impersonal label', async () => {
    await i18n.changeLanguage('he')
    renderAt('/')
    expect(screen.getByRole('button', { name: 'פרסום' })).toHaveTextContent('פרסום')
  })
})
