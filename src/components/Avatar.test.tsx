import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { tintFor } from '@shared/rules/avatar.ts'
import css from '@/index.css?raw'
import { initI18n } from '@/i18n'
import { Avatar, initialsOf } from './Avatar'

const SIZES = [28, 32, 36, 38, 44, 76, 112] as const
const SIZE_CLASS = { 28: 'size-7', 32: 'size-8', 36: 'size-9', 38: 'size-[38px]', 44: 'size-11', 76: 'size-[76px]', 112: 'size-28' } as const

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

  it.each(SIZES)('is round at size %i', (size) => {
    const { container } = render(<Avatar name="Maya Rosen" size={size} />)
    const el = avatarEl(container)
    expect(el).toHaveClass('rounded-pill')
    expect(el.className).not.toMatch(/\brounded-(?!pill)/)
    expect(el).toHaveClass(SIZE_CLASS[size])
  })
  it.each(SIZES)('shows initials at %i px', (size) => {
    render(<Avatar name="Maya Rosen" size={size} />)
    expect(screen.getByText('MR')).toBeInTheDocument()
  })
  it('has 40 px initials on a profile (112), not the 24 px title role (mockup)', () => {
    const { container } = render(<Avatar name="Maya Rosen" size={112} />)
    expect(avatarEl(container)).toHaveClass('avatar-initials-lg')
    expect(avatarEl(container)).not.toHaveClass('text-title')
    expect(css).toMatch(/@utility avatar-initials-lg \{\s*font-size: 40px;/)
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
  it('falls back uploaded photo -> GitHub avatar -> initials when each image fails to load (IM-spec §2)', () => {
    const { container } = render(<Avatar name="Maya Rosen" src="/photos/m1" fallbackSrc="https://github.com/maya.png?size=192" />)
    expect(container.querySelector('img')).toHaveAttribute('src', '/photos/m1')
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://github.com/maya.png?size=192')
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('MR')).toBeInTheDocument()
  })
  it('uses the fallback at once when there is no src, and ignores one equal to src', () => {
    const { container, rerender } = render(<Avatar name="Maya Rosen" fallbackSrc="/gh.png" />)
    expect(container.querySelector('img')).toHaveAttribute('src', '/gh.png')
    rerender(<Avatar name="Maya Rosen" src="/same.png" fallbackSrc="/same.png" />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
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

describe('Avatar online', () => {
  it('shows no dot unless it is told the person is online', () => {
    const { container } = render(<Avatar name="Maya Rosen" />)
    expect(container.querySelector('[data-slot="presence-dot"]')).toBeNull()
    // The box is there with no dot too, so the image does not remount when the dot comes.
    expect(avatarEl(container).parentElement).toBe(container.firstElementChild)
  })

  it('shows the green dot at the corner, outside the avatar\'s own clip', async () => {
    await initI18n('en')
    const { container } = render(<Avatar name="Maya Rosen" size={44} online className="extra" />)
    const dot = screen.getByRole('img', { name: 'Online' })
    expect(dot).toHaveAttribute('data-slot', 'presence-dot')
    expect(dot).toHaveClass('bg-success', 'absolute', 'end-0', 'bottom-0')
    // The dot is a sibling of the clipped avatar, not inside it.
    expect(avatarEl(container).contains(dot)).toBe(false)
    expect(container.firstElementChild).toHaveClass('relative', 'extra')
  })
})

describe('Avatar box', () => {
  it('keeps the image mounted when the dot comes', () => {
    const { container, rerender } = render(<Avatar name="Maya" src="/m.jpg" />)
    const img = container.querySelector('img')
    rerender(<Avatar name="Maya" src="/m.jpg" online />)
    expect(container.querySelector('img')).toBe(img)
  })

  it('puts the caller\'s layout classes on the box, and a 16 px dot on the large sizes', async () => {
    await initI18n('en')
    const { container } = render(<Avatar name="Maya" size={112} online className="mt-7" />)
    expect(container.firstElementChild).toHaveClass('mt-7', 'rounded-pill')
    expect(screen.getByRole('img', { name: 'Online' })).toHaveClass('size-4')
  })
})
