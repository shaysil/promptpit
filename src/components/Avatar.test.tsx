import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { tintFor } from '@shared/rules/avatar.ts'
import { Avatar, initialsOf } from './Avatar'

const SIZES = [20, 28, 38, 44, 76] as const
const SIZE_CLASS = { 20: 'size-5', 28: 'size-7', 38: 'size-[38px]', 44: 'size-11', 76: 'size-[76px]' } as const

function avatarEl(container: HTMLElement): HTMLElement {
  return container.querySelector('[data-slot="avatar"]') as HTMLElement
}

describe('initialsOf', () => {
  it('takes the first letter of the first two words', () => {
    expect(initialsOf('Maya Rosen')).toBe('MR')
    expect(initialsOf('יעל כהן')).toBe('יכ')
    expect(initialsOf('Omar')).toBe('O')
    expect(initialsOf('  ada   king  lovelace ')).toBe('AK')
  })
  it('returns an empty string for an empty name', () => {
    expect(initialsOf('   ')).toBe('')
  })
})

describe('Avatar', () => {
  it('renders an <img alt={name}> when src is set', () => {
    render(<Avatar name="Maya Rosen" src="/maya.jpg" />)
    expect(screen.getByRole('img', { name: 'Maya Rosen' })).toHaveAttribute('src', '/maya.jpg')
    expect(screen.queryByText('MR')).not.toBeInTheDocument()
  })
  it('renders initials without src', () => {
    render(<Avatar name="Maya Rosen" />)
    expect(screen.getByText('MR')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Maya Rosen' })).toBeInTheDocument()
  })
  it('renders Hebrew initials', () => {
    render(<Avatar name="יעל כהן" />)
    expect(screen.getByText('יכ')).toBeInTheDocument()
  })

  describe('tint (SPEC §7.1)', () => {
    it.each([
      ['maya-rosen', 'butter'],
      ['dana-levi', 'blush'],
      ['omar-haddad', 'mint'],
      ['yael-cohen', 'sky'],
    ] as const)('picks the %s tint (%s) from the handle, with ink text', (handle, tint) => {
      expect(tintFor(handle)).toBe(tint) // the pin from shared/rules/avatar.test.ts
      const { container } = render(<Avatar name="Anyone" handle={handle} />)
      expect(avatarEl(container)).toHaveClass(`bg-tint-${tint}`, 'text-on-tint', 'font-semibold')
      expect(avatarEl(container)).not.toHaveClass('bg-ink')
    })
    it('is case-insensitive like tintFor, and falls back to the name when there is no handle', () => {
      const { container, rerender } = render(<Avatar name="Anyone" handle="Maya-Rosen" />)
      expect(avatarEl(container)).toHaveClass('bg-tint-butter')
      rerender(<Avatar name="dana-levi" />)
      expect(avatarEl(container)).toHaveClass('bg-tint-blush')
    })
    it('the same handle gets the same tint at every size', () => {
      for (const size of SIZES) {
        const { container, unmount } = render(<Avatar name="Maya Rosen" handle="maya-rosen" size={size} />)
        expect(avatarEl(container)).toHaveClass('bg-tint-butter')
        unmount()
      }
    })
  })

  it('there is no violet or fixed-ink variant: the current user is on their own tint like everyone', () => {
    const { container } = render(<Avatar name="Dana Levi" handle="dana-levi" />)
    expect(avatarEl(container)).toHaveClass('bg-tint-blush', 'text-on-tint')
    expect(avatarEl(container).className).not.toMatch(/\bbg-(brand|ink|on-tint)\b/)
  })

  describe('below 28 px there are no initials (SPEC §7.4)', () => {
    it('a 20 px avatar is a plain tint circle that still has the name', () => {
      const { container } = render(<Avatar name="Maya Rosen" handle="maya-rosen" size={20} />)
      expect(avatarEl(container)).toHaveClass('bg-tint-butter')
      expect(avatarEl(container).textContent).toBe('')
      expect(screen.getByRole('img', { name: 'Maya Rosen' })).toHaveClass('size-full')
    })
    it('a decorative 20 px avatar exposes nothing', () => {
      const { container } = render(<Avatar name="Maya Rosen" size={20} decorative />)
      expect(avatarEl(container).textContent).toBe('')
      expect(screen.queryByRole('img')).not.toBeInTheDocument()
    })
    it('a failed 20 px image falls back to the plain circle', () => {
      const { container } = render(<Avatar name="Maya Rosen" src="/broken.jpg" size={20} />)
      fireEvent.error(screen.getByRole('img'))
      expect(avatarEl(container).textContent).toBe('')
      expect(screen.getByRole('img', { name: 'Maya Rosen' }).tagName).toBe('SPAN')
    })
    it.each([28, 38, 44, 76] as const)('shows them at %i px', (size) => {
      render(<Avatar name="Maya Rosen" size={size} />)
      expect(screen.getByText('MR')).toBeInTheDocument()
    })
  })

  it.each(SIZES)('is round at size %i', (size) => {
    const { container } = render(<Avatar name="Maya Rosen" size={size} />)
    const el = avatarEl(container)
    expect(el).toHaveClass('rounded-pill')
    expect(el.className).not.toMatch(/\brounded-(?!pill)/)
    expect(el).toHaveClass(SIZE_CLASS[size])
  })
  it('defaults to 38px', () => {
    const { container } = render(<Avatar name="Maya Rosen" />)
    expect(avatarEl(container)).toHaveClass('size-[38px]')
  })

  it('shows the initials when the image fails to load, still on the tint', () => {
    const { container } = render(<Avatar name="Maya Rosen" handle="maya-rosen" src="/broken.jpg" />)
    const img = screen.getByRole('img', { name: 'Maya Rosen' })
    expect(img.tagName).toBe('IMG')
    fireEvent.error(img)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('MR')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Maya Rosen' }).tagName).toBe('SPAN')
    expect(avatarEl(container)).toHaveClass('bg-tint-butter')
  })
  it('tries the image again when src changes after a failure', () => {
    const { container, rerender } = render(<Avatar name="Maya Rosen" src="/broken.jpg" />)
    fireEvent.error(screen.getByRole('img'))
    expect(container.querySelector('img')).toBeNull()
    rerender(<Avatar name="Maya Rosen" src="/fixed.jpg" />)
    expect(container.querySelector('img')).toHaveAttribute('src', '/fixed.jpg')
  })

  it('gives the image explicit dimensions from the size and loads it lazily', () => {
    for (const size of SIZES) {
      const { container, unmount } = render(<Avatar name="Maya Rosen" src="/maya.jpg" size={size} />)
      const img = container.querySelector('img') as HTMLImageElement
      expect(img).toHaveAttribute('width', String(size))
      expect(img).toHaveAttribute('height', String(size))
      expect(img).toHaveAttribute('loading', 'lazy')
      expect(img).toHaveAttribute('decoding', 'async')
      unmount()
    }
  })
  it('decorative: the image has an empty alt and no accessible name', () => {
    const { container } = render(<Avatar name="Maya Rosen" src="/maya.jpg" decorative />)
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(container.querySelector('img')).toHaveAttribute('alt', '')
  })
  it('decorative: initials are hidden from assistive tech and carry no role or label', () => {
    render(<Avatar name="Maya Rosen" decorative />)
    const initials = screen.getByText('MR')
    expect(initials).toHaveAttribute('aria-hidden', 'true')
    expect(initials).not.toHaveAttribute('role')
    expect(initials).not.toHaveAttribute('aria-label')
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })
  it.each(['', '   '])('an empty name (%j) leaves no empty-labelled image: the initials are decorative', (name) => {
    const { container } = render(<Avatar name={name} />)
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(container.querySelector('[role=img]')).toBeNull()
    expect(container.querySelector('[aria-label]')).toBeNull()
    expect(container.querySelector('[data-slot=avatar] > span')).toHaveAttribute('aria-hidden', 'true')
  })
})
