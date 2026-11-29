import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import { initI18n } from '@/i18n'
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
  it('shows the count in signal yellow, hidden from assistive tech, and names it after the label', () => {
    renderAlerts(3)
    const link = screen.getByRole('link', { name: 'Alerts, 3 unread alerts' })
    const visible = screen.getByText('3', { selector: '[aria-hidden="true"]' })
    expect(visible).toBeVisible()
    expect(visible.parentElement).toHaveClass('bg-signal')
    expect(link).toContainElement(visible)
  })

  it('caps the visible count at 99+ while the accessible name keeps the real number', () => {
    renderAlerts(150)
    expect(screen.getByRole('link', { name: 'Alerts, 150 unread alerts' })).toBeInTheDocument()
    expect(screen.getByText('99+')).toHaveAttribute('aria-hidden', 'true')
  })

  it('uses the singular for one alert and shows no badge for zero', () => {
    renderAlerts(1)
    expect(screen.getByRole('link', { name: 'Alerts, 1 unread alert' })).toBeInTheDocument()
  })

  it('has a plain name and no badge when nothing is unread', () => {
    renderAlerts(0)
    expect(screen.getByRole('link', { name: 'Alerts' })).toHaveTextContent(/^Alerts$/)
  })
})
