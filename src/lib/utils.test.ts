// `cn` knows the Community look type roles, radii and shadows (SPEC §7.2, §7.3): an unknown `text-<x>` would be read
// as a colour and conflict with `text-<colour>`, silently dropping one of the two.
import { describe, expect, it } from 'vitest'
import tokens from '@/design/tokens.css?raw'
import { cn, RADII, SHADOWS, TYPE_ROLES as ROLES } from './utils'

const names = (prefix: string) =>
  [...new Set([...tokens.matchAll(new RegExp(`--${prefix}-([a-z0-9-]+):`, 'g'))].map((m) => m[1]!))]

describe('cn', () => {
  it('knows every custom type role, radius and shadow that tokens.css defines', () => {
    const sizes = names('text').filter((n) => !n.includes('--') && !/^(xs|sm|base|lg|[234]?xl)$/.test(n))
    expect([...ROLES].sort()).toEqual(sizes.sort())
    const radii = names('radius').filter((n) => !/^(sm|md|lg|[234]?xl)$/.test(n))
    expect([...RADII].sort()).toEqual(radii.sort())
    expect([...SHADOWS].sort()).toEqual(names('shadow').sort())
  })
  it('keeps a type role and a colour together', () => {
    expect(cn('text-meta', 'text-muted')).toBe('text-meta text-muted')
    expect(cn('text-muted', 'text-meta')).toBe('text-muted text-meta')
    for (const role of ROLES) expect(cn(`text-${role}`, 'text-ink'), role).toBe(`text-${role} text-ink`)
  })
  it('keeps a role next to a brand foreground and an on-tint colour', () => {
    expect(cn('text-button', 'text-brand-foreground')).toBe('text-button text-brand-foreground')
    expect(cn('text-small', 'text-on-tint')).toBe('text-small text-on-tint')
  })
  it('keeps only the last of two type roles', () => {
    expect(cn('text-meta', 'text-small')).toBe('text-small')
    expect(cn('text-sm', 'text-page-title')).toBe('text-page-title')
    expect(cn('text-page-title', 'text-xs')).toBe('text-xs')
  })
  it('keeps only the last of two colours', () => {
    expect(cn('text-ink', 'text-muted')).toBe('text-muted')
  })
  it('keeps only the last of two radii, the custom ones included', () => {
    expect(cn('rounded-lg', 'rounded-pill')).toBe('rounded-pill')
    expect(cn('rounded-pill', 'rounded-input')).toBe('rounded-input')
    expect(cn('rounded-bubble', 'rounded-tile')).toBe('rounded-tile')
    expect(cn('rounded-lg', 'rounded-card')).toBe('rounded-card')
    expect(cn('rounded-lg', 'rounded-panel')).toBe('rounded-panel')
    expect(cn('rounded-card', 'rounded-input')).toBe('rounded-input')
    expect(cn('rounded-cover', 'rounded-md')).toBe('rounded-md')
    expect(cn('rounded-bubble', 'rounded-s-md')).toBe('rounded-bubble rounded-s-md')
    expect(cn('rounded-s-md', 'rounded-bubble')).toBe('rounded-bubble')
  })
  it('knows the 6 px tail corner: it replaces a stock corner of the same side and sits after the bubble radius', () => {
    expect(cn('rounded-bubble', 'rounded-ee-tail')).toBe('rounded-bubble rounded-ee-tail')
    expect(cn('rounded-ee-lg', 'rounded-ee-tail')).toBe('rounded-ee-tail')
    expect(cn('rounded-es-tail', 'rounded-es-md')).toBe('rounded-es-md')
    expect(cn('rounded-ee-tail', 'rounded-es-tail')).toBe('rounded-ee-tail rounded-es-tail')
  })
  it('lets a custom shadow replace a stock one, and keeps a shadow colour', () => {
    expect(cn('shadow-md', 'shadow-dialog')).toBe('shadow-dialog')
    expect(cn('shadow-dialog', 'shadow-none')).toBe('shadow-none')
    expect(cn('shadow-dialog', 'shadow-ink')).toBe('shadow-dialog shadow-ink')
    expect(cn('shadow-md', 'shadow-card')).toBe('shadow-card')
    expect(cn('shadow-card', 'shadow-dialog')).toBe('shadow-dialog')
    expect(cn('shadow-md', 'shadow-tabbar')).toBe('shadow-tabbar')
    expect(cn('shadow-card', 'shadow-none')).toBe('shadow-none')
  })
})
