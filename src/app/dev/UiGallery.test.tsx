import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@/design/theme'
import { i18n, initI18n } from '@/i18n'
import UiGallery from './UiGallery'

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  document.documentElement.classList.remove('dark')
  localStorage.clear()
  await initI18n('en')
})

function renderGallery() {
  return render(
    <MemoryRouter>
      <ThemeProvider>
        <UiGallery />
      </ThemeProvider>
    </MemoryRouter>,
  )
}

describe('UiGallery', () => {
  it('renders every section without console errors', () => {
    const error = vi.spyOn(console, 'error')
    renderGallery()
    for (const heading of [
      'Buttons',
      'Inputs',
      'Overlays',
      'Menus and pickers',
      'Tabs and toggle group (pills)',
      'Badges, switch, tooltip, skeleton',
      'Scroll area',
      'Toasts',
      'Avatar plates',
      'Prompt board in a post',
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('shows Hebrew initials and the signal-yellow Copy prompt tab', () => {
    renderGallery()
    expect(screen.getAllByText('יכ').length).toBeGreaterThan(0)
    const copy = screen.getAllByRole('button', { name: 'Copy prompt' })[0]
    expect(copy).toHaveClass('bg-signal')
    expect(copy.closest('[dir="ltr"]')).not.toBeNull()
  })

  it('the theme toggle switches <html> to dark', async () => {
    renderGallery()
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }))
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'))
  })

  it('the language toggle switches <html> to rtl', async () => {
    renderGallery()
    await userEvent.click(screen.getByRole('button', { name: 'עברית' }))
    await waitFor(() => expect(document.documentElement.dir).toBe('rtl'))
  })

  it('the language toggle follows the current language, including external changes', async () => {
    renderGallery()
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
    await act(() => i18n.changeLanguage('he'))
    expect(screen.getByRole('button', { name: 'עברית' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('opens the confirm dialog from the gallery', async () => {
    renderGallery()
    await userEvent.click(screen.getByRole('button', { name: 'Confirm (danger)' }))
    expect(await screen.findByRole('dialog', { name: 'Delete this post?' })).toBeInTheDocument()
  })
})
