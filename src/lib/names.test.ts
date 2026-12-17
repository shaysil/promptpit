import { describe, expect, it } from 'vitest'
import { firstNameOf } from './names'

describe('firstNameOf', () => {
  it('takes the first word of a display name', () => {
    expect(firstNameOf('Maya Rosen')).toBe('Maya')
    expect(firstNameOf('  נועה   כהן ')).toBe('נועה')
  })
  it('keeps a one-word name and gives an empty string for a blank one', () => {
    expect(firstNameOf('Omar')).toBe('Omar')
    expect(firstNameOf('   ')).toBe('')
  })
})
