import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AvatarPlate, initialsOf } from './AvatarPlate'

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

describe('AvatarPlate', () => {
  it('renders an <img alt={name}> when src is set', () => {
    render(<AvatarPlate name="Maya Rosen" src="/maya.jpg" />)
    expect(screen.getByRole('img', { name: 'Maya Rosen' })).toHaveAttribute('src', '/maya.jpg')
    expect(screen.queryByText('MR')).not.toBeInTheDocument()
  })
  it('renders initials without src', () => {
    render(<AvatarPlate name="Maya Rosen" />)
    expect(screen.getByText('MR')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Maya Rosen' })).toBeInTheDocument()
  })
  it('renders Hebrew initials', () => {
    render(<AvatarPlate name="יעל כהן" />)
    expect(screen.getByText('יכ')).toBeInTheDocument()
  })
  it('applies the plate size and tone', () => {
    const { container } = render(<AvatarPlate name="Omar" size="lg" tone="brand" />)
    const plate = container.querySelector('[data-slot="avatar-plate"]')
    expect(plate).toHaveClass('size-24', 'bg-brand', 'rounded-plate')
  })
  it('gives the image explicit dimensions from the size map and loads it lazily', () => {
    const { rerender } = render(<AvatarPlate name="Maya Rosen" src="/maya.jpg" size="sm" />)
    let img = screen.getByRole('img', { name: 'Maya Rosen' })
    expect(img).toHaveAttribute('width', '32')
    expect(img).toHaveAttribute('height', '32')
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('decoding', 'async')
    rerender(<AvatarPlate name="Maya Rosen" src="/maya.jpg" size="md" />)
    img = screen.getByRole('img', { name: 'Maya Rosen' })
    expect(img).toHaveAttribute('width', '38')
    rerender(<AvatarPlate name="Maya Rosen" src="/maya.jpg" size="lg" />)
    img = screen.getByRole('img', { name: 'Maya Rosen' })
    expect(img).toHaveAttribute('width', '96')
    expect(img).toHaveAttribute('height', '96')
  })
  it('decorative: the image has an empty alt and no accessible name', () => {
    const { container } = render(<AvatarPlate name="Maya Rosen" src="/maya.jpg" decorative />)
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(container.querySelector('img')).toHaveAttribute('alt', '')
  })
  it('decorative: initials are hidden from assistive tech and carry no role or label', () => {
    render(<AvatarPlate name="Maya Rosen" decorative />)
    const initials = screen.getByText('MR')
    expect(initials).toHaveAttribute('aria-hidden', 'true')
    expect(initials).not.toHaveAttribute('role')
    expect(initials).not.toHaveAttribute('aria-label')
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })
})
