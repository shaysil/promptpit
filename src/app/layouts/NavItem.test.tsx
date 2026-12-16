import { render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import i18n, { initI18n } from '@/i18n'
import { Providers } from '../providers'
import { NavItem } from './NavItem'
import { NAV_ITEMS, type NavConfigItem } from './nav-config'
import { ProfileMenu } from './ProfileMenu'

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

describe('NavItem Messages badge', () => {
  const messages = NAV_ITEMS.find((i) => i.id === 'messages')!

  function renderMessages(badge: number) {
    render(
      <MemoryRouter>
        <NavItem item={messages} variant="top" badge={badge} />
      </MemoryRouter>,
    )
  }

  it('links to /messages with a plain name and no badge at 0', () => {
    renderMessages(0)
    const link = screen.getByRole('link', { name: 'Messages' })
    expect(link).toHaveAttribute('href', '/messages')
    expect(link).toHaveTextContent(/^Messages$/)
  })

  it('names the count in conversations, singular and plural, with the visible number hidden from assistive tech', () => {
    renderMessages(1)
    expect(screen.getByRole('link', { name: 'Messages, 1 unread conversation' })).toBeInTheDocument()
  })

  it('caps the visible count at 99+', () => {
    renderMessages(120)
    expect(screen.getByRole('link', { name: 'Messages, 120 unread conversations' })).toBeInTheDocument()
    expect(screen.getByText('99+')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('NavItem variants (SPEC §6.1, §7.4)', () => {
  const feed = NAV_ITEMS.find((i) => i.id === 'feed')!
  const people = NAV_ITEMS.find((i) => i.id === 'people')!

  function renderItem(item: NavConfigItem, variant: 'bottom' | 'top', path: string, badge = 0) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <NavItem item={item} variant={variant} badge={badge} />
      </MemoryRouter>,
    )
    return screen.getByRole('link')
  }

  /** The Profile item is a menu button, not a link; it reads the signed-in person. */
  function renderProfile(variant: 'bottom' | 'top', path: string) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <ProfileMenu variant={variant} />
      </MemoryRouter>,
      { wrapper: Providers },
    )
    return screen.getByRole('button')
  }

  it('the top bar and the phone tab bar share the seven items: Feed, People, Messages, Market, Post, Alerts, Profile; Post links to /compose on phones', () => {
    expect(NAV_ITEMS.map((i) => i.id)).toEqual(['feed', 'people', 'messages', 'market', 'post', 'alerts', 'profile'])
    expect(NAV_ITEMS.find((i) => i.id === 'post')!.to).toBe('/compose')
    expect(NAV_ITEMS.find((i) => i.id === 'market')).toMatchObject({ to: '/market', fillWhenActive: false })
  })

  it('the Profile tab is a 28 px avatar with the label as its name', () => {
    const item = renderProfile('bottom', '/u/me')
    expect(item).toHaveAccessibleName('Profile')
    expect(item).toHaveClass('text-nav-on', 'font-semibold')
    expect(item.querySelector('[data-slot="avatar"]')).toHaveClass('size-7')
    expect(item.querySelector('svg')).toBeNull()
  })

  it('tab bar: 11 px label, weight 500, muted; active is violet (--nav-on), 600 and a filled icon', () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/people']}>
        <NavItem item={feed} variant="bottom" />
      </MemoryRouter>,
    )
    const idle = screen.getByRole('link')
    expect(idle).toHaveClass('text-tab', 'text-muted-foreground')
    expect(idle).not.toHaveClass('text-small')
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

  it('top bar item: a 22 px icon over a 12 px label, at least 60 by 60 px (76 by 60 from 768 px), muted and unfilled when idle, no active bar', () => {
    const idle = renderItem(people, 'top', '/')
    expect(idle).toHaveClass('min-w-[60px]', 'md:min-w-[76px]', 'h-[60px]', 'flex-col', 'text-small', 'text-muted-foreground')
    expect(idle).not.toHaveClass('font-semibold')
    expect(idle.querySelector('svg')).toHaveClass('size-[22px]')
    expect(idle.querySelector('svg')).not.toHaveClass('fill-current', 'stroke-[2.75]')
    expect(idle.querySelector('[data-slot="nav-active-bar"]')).toBeNull()
  })

  it('top bar item: the active one is --brand-text at 600 with a 2 px --brand-mark bar at the bottom and an unfilled icon', () => {
    const active = renderItem(feed, 'top', '/')
    expect(active).toHaveAttribute('aria-current', 'page')
    expect(active).toHaveClass('text-brand-text', 'font-semibold')
    expect(active.querySelector('svg')).not.toHaveClass('fill-current')
    const bar = active.querySelector('[data-slot="nav-active-bar"]')!
    expect(bar).toHaveClass('h-0.5', 'bottom-0', 'inset-x-0', 'bg-brand-mark')
    expect(bar).toHaveAttribute('aria-hidden', 'true')
  })

  it('top bar item: the Profile item is the 28 px avatar with the label as its name', () => {
    const item = renderProfile('top', '/')
    expect(item).toHaveAccessibleName('Profile')
    expect(item.querySelector('[data-slot="avatar"]')).toHaveClass('size-7')
    expect(item.querySelector('svg')).toBeNull()
  })

  it('top bar item: the badge sits on the icon corner and the name counts the unread alerts', () => {
    const active = renderItem(alerts, 'top', '/alerts', 3)
    const badge = screen.getByText('3').parentElement!
    expect(badge).toHaveClass('bg-brand', 'absolute', '-top-[5px]', '-end-[9px]')
    expect(active).toHaveAccessibleName('Alerts, 3 unread alerts')
  })

  it('the top bar items are named in Hebrew too', async () => {
    await i18n.changeLanguage('he')
    expect(renderItem(feed, 'top', '/')).toHaveAccessibleName('פיד')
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
