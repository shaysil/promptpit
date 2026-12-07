import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, useLocation } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import i18n, { initI18n } from '@/i18n'
import { NewPostButton, type NewPostVariant } from './NewPostButton'

// Only a registered view renders an overlay, so only it hides the floating button. `likers` has no viewer yet (M4.x):
// register a stand-in so the "behind a viewer" case is real.
vi.mock('../overlay-registry', () => ({ overlayRegistry: { compose: () => null, likers: () => null } }))

beforeAll(async () => {
  await initI18n('en')
})
afterEach(async () => {
  await i18n.changeLanguage('en')
})

function Probe({ variant }: { variant: NewPostVariant }) {
  const { pathname, search } = useLocation()
  return (
    <>
      <output data-testid="url">{pathname + search}</output>
      <NewPostButton variant={variant} />
    </>
  )
}

function renderAt(variant: NewPostVariant, path: string) {
  const router = createMemoryRouter([{ path: '*', element: <Probe variant={variant} /> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

const url = () => screen.getByTestId('url').textContent

describe('NewPostButton floating (phone)', () => {
  it.each(['/', '/people', '/alerts', '/u/me', '/settings', '/p/abc'])('is a link to /compose on %s', (path) => {
    renderAt('floating', path)
    expect(screen.getByRole('link', { name: 'New post' })).toHaveAttribute('href', '/compose')
  })

  it('is a 56 px brand circle with a white plus and the one button shadow, on the inline-end edge', () => {
    renderAt('floating', '/')
    const link = screen.getByRole('link', { name: 'New post' })
    expect(link).toHaveClass('size-[var(--fab-size)]', 'rounded-pill', 'bg-brand', 'text-brand-foreground', 'shadow-fab', 'end-[var(--fab-inset)]', 'fixed')
    // Logical edge, so it mirrors in Hebrew; above the tab bar and the home indicator.
    expect(link.className).not.toMatch(/(?:^|\s)(?:left|right|start|inset-x)-/)
    expect(link.className).toContain('bottom-[calc(var(--tabbar-h)+var(--fab-gap)+env(safe-area-inset-bottom))]')
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('is named in Hebrew', async () => {
    await i18n.changeLanguage('he')
    renderAt('floating', '/')
    expect(screen.getByRole('link', { name: 'פוסט חדש' })).toBeInTheDocument()
  })

  it('is absent on /compose', () => {
    renderAt('floating', '/compose')
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
  })

  it.each(['compose', 'likers'])('is absent while the registered %s overlay is open', (view) => {
    renderAt('floating', `/?view=${view}`)
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
  })

  it.each(['code', 'nonsense'])('stays when ?view=%s names no registered overlay (nothing is open)', (view) => {
    renderAt('floating', `/?view=${view}`)
    expect(screen.getByRole('link', { name: 'New post' })).toBeInTheDocument()
  })

  it('is back once the overlay param is gone', async () => {
    const router = renderAt('floating', '/?view=likers')
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
    await router.navigate('/')
    expect(await screen.findByRole('link', { name: 'New post' })).toBeInTheDocument()
  })
})

describe.each(['rail', 'side'] as const)('NewPostButton %s', (variant) => {
  it('is an accent button named "New post" that is at least 44 px', () => {
    renderAt(variant, '/people?tab=x')
    const button = screen.getByRole('button', { name: 'New post' })
    expect(button).toHaveClass('bg-brand', 'text-brand-foreground', 'rounded-pill')
    expect(button.className).toMatch(/\b(?:size-11|h-12)\b/)
    expect(button).not.toHaveClass('shadow-fab')
  })

  it('opens the compose overlay once, keeping the page and its query', async () => {
    const router = renderAt(variant, '/people?tab=x')
    await userEvent.click(screen.getByRole('button', { name: 'New post' }))
    await waitFor(() => expect(url()).toBe('/people?tab=x&view=compose'))
    expect(router.state.location.pathname).toBe('/people')
  })

  it('does not open it a second time while it is already open', async () => {
    const router = renderAt(variant, '/people?view=compose')
    const key = router.state.location.key
    await userEvent.click(screen.getByRole('button', { name: 'New post' }))
    await userEvent.click(screen.getByRole('button', { name: 'New post' }))
    // A second open() would navigate again (new key, a pushed history entry).
    expect(router.state.location.key).toBe(key)
    expect(router.state.historyAction).toBe('POP')
    expect(url()).toBe('/people?view=compose')
  })

  it('is absent on /compose', () => {
    renderAt(variant, '/compose')
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull()
  })

  it('stays mounted behind an overlay, so the dialog can return focus to it', () => {
    renderAt(variant, '/people?view=compose')
    expect(screen.getByRole('button', { name: 'New post' })).toBeInTheDocument()
  })
})

describe('NewPostButton in Hebrew', () => {
  it('shows the impersonal label on the desktop button', async () => {
    await i18n.changeLanguage('he')
    renderAt('side', '/')
    expect(screen.getByRole('button', { name: 'פוסט חדש' })).toHaveTextContent('פוסט חדש')
  })
})
