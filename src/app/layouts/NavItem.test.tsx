import { render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import i18n, { initI18n } from '@/i18n'
import { NavItem } from './NavItem'
import { NAV_ITEMS } from './nav-config'

beforeAll(async () => {
  await initI18n('en')
})

const alerts = NAV_ITEMS.find((i) => i.id === 'alerts')!

function renderAlerts(badge: number) {
  render(
    <MemoryRouter>
      <NavItem item={alerts} variant="bottom" badge={badge} />
    </MemoryRouter>,
  )
}

describe('NavItem Alerts badge', () => {
  it('shows the count on the brand fill, hidden from assistive tech, and names it after the label', () => {
    renderAlerts(3)
    const link = screen.getByRole('link', { name: 'Alerts, 3 unread alerts' })
    const visible = screen.getByText('3', { selector: '[aria-hidden="true"]' })
    expect(visible).toBeVisible()
    expect(visible.parentElement).toHaveClass('bg-brand')
    expect(link).toContainElement(visible)
  })

  it('caps the visible count at 99+ while the accessible name keeps the real number', () => {
    renderAlerts(150)
    expect(screen.getByRole('link', { name: 'Alerts, 150 unread alerts' })).toBeInTheDocument()
    expect(screen.getByText('99+')).toHaveAttribute('aria-hidden', 'true')
  })

  it('uses the singular name for one unread alert', () => {
    renderAlerts(1)
    expect(screen.getByRole('link', { name: 'Alerts, 1 unread alert' })).toBeInTheDocument()
  })

  it('has a plain name and no badge when nothing is unread', () => {
    renderAlerts(0)
    expect(screen.getByRole('link', { name: 'Alerts' })).toHaveTextContent(/^Alerts$/)
  })
})

describe('NavItem Alerts badge in Hebrew', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it.each([
    [1, 'התראות, התראה אחת שלא נקראה'],
    [2, 'התראות, שתי התראות שלא נקראו'],
    [5, 'התראות, 5 התראות שלא נקראו'],
  ])('names the item with %i unread through the plural forms', async (count, name) => {
    await i18n.changeLanguage('he')
    renderAlerts(count)
    expect(screen.getByRole('link', { name })).toBeInTheDocument()
  })
})
