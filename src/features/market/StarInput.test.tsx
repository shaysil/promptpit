// The rating stars are a radio group (MK.15): one star in the tab order, the arrows move the focus along what the eye sees
// (left to right, in Hebrew too), and a choice is made by Space, Enter or a tap.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n, initI18n } from '@/i18n'
import { ensureMarketStrings } from '@/i18n/market'
import { StarInput } from './RatingStars'

beforeAll(async () => {
  await initI18n('en')
  await ensureMarketStrings()
})

const show = (value?: 1 | 2 | 3 | 4 | 5) => {
  const onChange = vi.fn()
  render(<StarInput value={value} onChange={onChange} label="Rate this listing" />)
  return { onChange, group: screen.getByRole('radiogroup', { name: 'Rate this listing' }) }
}
const star = (n: number) => screen.getByRole('radio', { name: n === 1 ? '1 star' : `${n} stars` })

describe('StarInput', () => {
  it('is a radio group of five, with the chosen one checked and the only one in the tab order', () => {
    show(3)
    expect(screen.getAllByRole('radio')).toHaveLength(5)
    expect(star(3)).toHaveAttribute('aria-checked', 'true')
    expect(star(2)).toHaveAttribute('aria-checked', 'false')
    expect(screen.getAllByRole('radio').filter((r) => r.tabIndex === 0)).toEqual([star(3)])
  })

  it('without a rating the first star is the one in the tab order', () => {
    show()
    expect(screen.getAllByRole('radio').filter((r) => r.tabIndex === 0)).toEqual([star(1)])
  })

  it('arrows move the focus without choosing; Right and Up add, Left and Down take away, Home and End go to the ends', async () => {
    const user = userEvent.setup()
    const { onChange } = show(2)
    await user.tab()
    expect(star(2)).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(star(3)).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(star(4)).toHaveFocus()
    await user.keyboard('{ArrowLeft}{ArrowDown}')
    expect(star(2)).toHaveFocus()
    await user.keyboard('{End}')
    expect(star(5)).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(star(5)).toHaveFocus()
    await user.keyboard('{Home}')
    expect(star(1)).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(star(1)).toHaveFocus()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('Space or Enter on the focused star chooses it', async () => {
    const user = userEvent.setup()
    const { onChange } = show()
    await user.tab()
    await user.keyboard('{ArrowRight}{ArrowRight} ')
    expect(onChange).toHaveBeenLastCalledWith(3)
    await user.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  // Owner decision 2026-12-17: the stars keep their left-to-right arrow behaviour in Hebrew (Right and Up add a star).
  it('stays left to right in Hebrew: the arrows follow the screen, not the language', async () => {
    await i18n.changeLanguage('he')
    document.documentElement.dir = 'rtl'
    const user = userEvent.setup()
    const { group } = show(1)
    expect(group).toHaveAttribute('dir', 'ltr')
    const radios = screen.getAllByRole('radio')
    await user.tab()
    await user.keyboard('{ArrowRight}')
    expect(radios[1]).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(radios[2]).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(radios[1]).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(radios[0]).toHaveFocus()
    document.documentElement.dir = 'ltr'
    await i18n.changeLanguage('en')
  })
})
