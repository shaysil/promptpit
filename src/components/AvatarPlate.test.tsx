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
})
