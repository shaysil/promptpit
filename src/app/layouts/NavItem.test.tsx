import { render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import i18n, { initI18n } from '@/i18n'
import { Providers } from '../providers'
import { NavItem } from './NavItem'
import { PHONE_TABS, TOP_BAR_ITEMS, type NavConfigItem } from './nav-config'

beforeAll(async () => {
  await initI18n('en')
})

const alerts = PHONE_TABS.find((i) => i.id === 'alerts')!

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

describe('NavItem variants (SPEC §6.1, §7.4)', () => {
  const feed = PHONE_TABS.find((i) => i.id === 'feed')!
  const people = PHONE_TABS.find((i) => i.id === 'people')!
  const profile = PHONE_TABS.find((i) => i.id === 'profile')!
  const home = TOP_BAR_ITEMS.find((i) => i.id === 'home')!

  function renderItem(item: NavConfigItem, variant: 'bottom' | 'top', path: string, badge = 0) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <NavItem item={item} variant={variant} badge={badge} />
      </MemoryRouter>,
      // The Profile tab reads the signed-in person.
      { wrapper: Providers },
    )
    return screen.getByRole('link')
  }

  it('the top bar has Home, People and Alerts; Home goes to /', () => {
    expect(TOP_BAR_ITEMS.map((i) => i.id)).toEqual(['home', 'people', 'alerts'])
    expect(home.to).toBe('/')
  })

  it('the phone tab bar adds Post in the middle: Feed, People, Post, Alerts, Profile, Post linking to /compose', () => {
    expect(PHONE_TABS.map((i) => i.id)).toEqual(['feed', 'people', 'post', 'alerts', 'profile'])
    expect(PHONE_TABS.find((i) => i.id === 'post')!.to).toBe('/compose')
  })

  it('the Profile tab is a 28 px avatar with the label as its name', () => {
    const link = renderItem(profile, 'bottom', '/u/me')
    expect(link).toHaveAccessibleName('Profile')
    expect(link).toHaveClass('text-nav-on', 'font-semibold')
    expect(link.querySelector('[data-slot="avatar"]')).toHaveClass('size-7')
    expect(link.querySelector('svg')).toBeNull()
  })

  it('tab bar: 11.5 label, weight 500, muted; active is violet (--nav-on), 600 and a filled icon', () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/people']}>
        <NavItem item={feed} variant="bottom" />
      </MemoryRouter>,
    )
    const idle = screen.getByRole('link')
    expect(idle).toHaveClass('text-small', 'text-muted-foreground')
    expect(idle).not.toHaveAttribute('aria-current')
    expect(idle.querySelector('svg')).not.toHaveClass('fill-current')
    unmount()
    const active = renderItem(feed, 'bottom', '/')
    expect(active).toHaveAttribute('aria-current', 'page')
    expect(active).toHaveClass('text-nav-on', 'font-semibold')
    expect(active.querySelector('svg')).toHaveClass('fill-current')
  })

  it('an open-stroke icon gets a heavier stroke instead of a fill', () => {
    const active = renderItem(people, 'bottom', '/people')
    expect(active.querySelector('svg')).toHaveClass('stroke-[2.75]')
    expect(active.querySelector('svg')).not.toHaveClass('fill-current')
  })

  it('the active bell is filled but its clapper stays an open stroke', () => {
    const active = renderItem(alerts, 'bottom', '/alerts')
    expect(active.querySelector('svg')).toHaveClass('fill-current', '[&>path:last-child]:fill-none')
  })

  it('other filled icons keep every path filled', () => {
    const active = renderItem(feed, 'bottom', '/')
    expect(active.querySelector('svg')).not.toHaveClass('[&>path:last-child]:fill-none')
  })

  it('top bar link: a 44 px text pill without an icon, 14 px at 500; the active one on --brand-soft in violet at 600', () => {
    const idle = renderItem(people, 'top', '/')
    expect(idle).toHaveClass('h-11', 'rounded-pill', 'text-label', 'font-medium', 'text-ink')
    expect(idle).not.toHaveClass('bg-brand-soft')
    expect(idle.querySelector('svg')).toBeNull()
  })

  it('top bar link: the badge follows the label and the name counts the unread alerts', () => {
    const active = renderItem(alerts, 'top', '/alerts', 3)
    expect(active).toHaveClass('bg-brand-soft', 'text-nav-on', 'font-semibold')
    const badge = screen.getByText('3').parentElement!
    expect(badge).toHaveClass('bg-brand')
    expect(badge).not.toHaveClass('absolute')
    expect(active).toHaveAccessibleName('Alerts, 3 unread alerts')
  })

  it('Home is named in Hebrew too', async () => {
    await i18n.changeLanguage('he')
    expect(renderItem(home, 'top', '/')).toHaveAccessibleName('בית')
    await i18n.changeLanguage('en')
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
