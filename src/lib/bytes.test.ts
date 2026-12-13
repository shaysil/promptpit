import { describe, expect, it } from 'vitest'
import { MB } from '@shared/rules/media.ts'
import { formatBytes } from './bytes'

describe('formatBytes', () => {
  it('shows megabytes with one decimal at most', () => {
    expect(formatBytes(12.4 * MB, 'en')).toBe('12.4 MB')
    expect(formatBytes(40 * MB, 'en')).toBe('40 MB')
    expect(formatBytes(12.449 * MB, 'en')).toBe('12.4 MB')
    expect(formatBytes(0, 'en')).toBe('0 MB')
  })
  it('shows gigabytes from 1024 MB and kilobytes under a twentieth of a megabyte', () => {
    expect(formatBytes(4096 * MB, 'en')).toBe('4 GB')
    expect(formatBytes(1536 * MB, 'en')).toBe('1.5 GB')
    expect(formatBytes(1023 * MB, 'en')).toBe('1,023 MB')
    expect(formatBytes(30_000, 'en')).toBe('29 KB')
    expect(formatBytes(10, 'en')).toBe('0 MB')
  })
  it('formats for the language of the UI (Hebrew keeps Latin digits)', () => {
    expect(formatBytes(12.4 * MB, 'he')).toBe('12.4 MB')
  })
})
