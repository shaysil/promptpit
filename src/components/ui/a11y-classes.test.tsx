// Guards for the visual accessibility fixes (§10.1, §10.2) that jsdom cannot measure: the
// class lists carry the hit areas, indicators and token colours, so a regression shows here.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Button } from './button'
import { InputGroupButton } from './input-group'
import scrollAreaSource from './scroll-area.tsx?raw'
import { Switch } from './switch'
import { Tabs, TabsList, TabsTrigger } from './tabs'
import { Toggle } from './toggle'
import { ToggleGroup, ToggleGroupItem } from './toggle-group'
import { Command, CommandDialog, CommandInput, CommandItem } from './command'
import { Select, SelectTrigger } from './select'

// jsdom cannot measure a pseudo-element: the real 44x44 measurement is in tests/e2e/gallery-a11y.spec.ts.
// Here we only guard that every small variant carries the shared `hit-area` utility (src/index.css)
// and none brings back an ad-hoc `after:-inset-*` that would shrink under a border.
const HIT_AREA = /(^|\s)hit-area(\s|$)/
// The utility does not position its host: the host must carry a positioning class itself.
const POSITIONED = /(^|\s)(relative|absolute|fixed|sticky)(\s|$)/
function expectHitArea(cls: string) {
  expect(cls).toMatch(HIT_AREA)
  expect(cls).toMatch(POSITIONED)
  expect(cls).not.toContain('after:-inset')
}

describe('hit areas use the shared hit-area utility', () => {
  it.each(['sm', 'icon-sm'] as const)('Button %s', (size) => {
    expectHitArea(render(<Button size={size}>x</Button>).getByRole('button').className)
  })
  it.each(['default', 'lg', 'icon'] as const)('Button %s is already 44px and needs none', (size) => {
    expect(render(<Button size={size}>x</Button>).getByRole('button').className).not.toMatch(HIT_AREA)
  })
  it.each([
    ['default', 'default'],
    ['sm', 'default'],
    ['default', 'outline'],
    ['sm', 'outline'],
  ] as const)('Toggle size %s, variant %s', (size, variant) => {
    expectHitArea(render(<Toggle size={size} variant={variant}>x</Toggle>).getByRole('button').className)
  })
  it('ToggleGroupItem in a size="sm" group', () => {
    const { getByRole } = render(
      <ToggleGroup size="sm">
        <ToggleGroupItem value="a">x</ToggleGroupItem>
      </ToggleGroup>,
    )
    expectHitArea(getByRole('button').className)
  })
  it.each(['xs', 'icon-xs', 'icon-sm'] as const)('InputGroupButton %s', (size) => {
    expectHitArea(render(<InputGroupButton size={size}>x</InputGroupButton>).getByRole('button').className)
  })
  it('Switch', () => {
    expectHitArea(render(<Switch />).container.querySelector('[data-slot=switch]')!.className)
  })
  it('Select trigger: only the sm size (36px) grows to 44px, and the host is positioned', () => {
    const cls = (size: 'sm' | 'default') => render(<Select><SelectTrigger size={size} /></Select>).getByRole('combobox').className
    const sm = cls('sm')
    expect(sm).toMatch(/(^|\s)data-\[size=sm\]:hit-area(\s|$)/)
    expect(sm).toMatch(POSITIONED)
    expect(sm).not.toContain('after:-inset')
    expect(sm).toContain('data-[size=default]:h-12')
  })
  it('Tabs trigger', () => {
    const { getByRole } = render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">x</TabsTrigger>
        </TabsList>
      </Tabs>,
    )
    expectHitArea(getByRole('tab').className)
  })
})

// Switch contrast and focus are measured in a real browser: tests/e2e/gallery-a11y.spec.ts.
describe('token colours', () => {
  it('Switch track is never bg-muted (muted is only allowed as a >=3:1 indicator, not a surface)', () => {
    const { container } = render(<Switch />)
    expect(container.querySelector('[data-slot=switch]')!.className).not.toContain('bg-muted')
  })
  it('ScrollArea never uses bg-muted', () => {
    // The thumb only mounts when content overflows, which jsdom cannot produce: check the source.
    expect(scrollAreaSource).not.toContain('bg-muted')
  })
})

describe('Community look component classes (SPEC §7.4)', () => {
  it('Switch: the checked track is the non-text violet (--brand-mark), the thumb --bg', () => {
    const { container } = render(<Switch />)
    const cls = container.querySelector('[data-slot=switch]')!.className
    expect(cls).toContain('data-checked:bg-brand-mark')
    expect(container.querySelector('[data-slot=switch-thumb]')!.className).toContain('data-checked:bg-bg')
    expect(cls).not.toContain('data-checked:bg-ink')
  })
  it('Tabs: underlined, 42px, 14px; active is --brand-text at 600 with a 3px --brand bar, inactive --muted at 500', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">x</TabsTrigger>
        </TabsList>
      </Tabs>,
    )
    const cls = screen.getByRole('tab').className.split(/\s+/)
    expect(cls).toEqual(
      expect.arrayContaining([
        'h-[42px]', 'text-label', 'font-medium', 'text-muted', 'hit-area', 'before:h-[3px]', 'before:-bottom-px',
        'data-active:font-semibold', 'data-active:text-brand-text', 'data-active:before:bg-brand-mark',
      ]),
    ) // prettier-ignore
    // Not a pill: no radius, no fill, no ink.
    expect(cls).not.toContain('rounded-pill')
    expect(cls.filter((c) => /^(data-active:)?bg-/.test(c))).toEqual([])
    expect(cls).not.toContain('data-active:bg-ink')
    // A 1px --line under the row.
    expect(screen.getByRole('tablist').className.split(/\s+/)).toEqual(expect.arrayContaining(['border-b', 'border-line']))
  })
  it('Toggle: a pill chip, inactive on --surface at weight 500, the current one filled --ink at weight 600', () => {
    const cls = render(<Toggle>x</Toggle>).getByRole('button').className.split(/\s+/)
    expect(cls).toEqual(
      expect.arrayContaining(['rounded-pill', 'bg-surface', 'text-label', 'font-medium', 'aria-pressed:bg-ink', 'aria-pressed:text-bg', 'aria-pressed:font-semibold']),
    )
    expect(cls.filter((c) => /brand/.test(c))).toEqual([])
  })
  it('Input and Textarea: 48px, 12px radius, 1px --line-strong border, --bg fill', async () => {
    const { Input } = await import('./input')
    const { Textarea } = await import('./textarea')
    const input = render(<Input />).container.querySelector('input')!.className.split(/\s+/)
    expect(input).toEqual(expect.arrayContaining(['h-12', 'rounded-panel', 'border', 'border-input', 'bg-bg']))
    const textarea = render(<Textarea />).container.querySelector('textarea')!.className.split(/\s+/)
    expect(textarea).toEqual(expect.arrayContaining(['min-h-12', 'rounded-panel', 'border', 'border-input', 'bg-bg']))
  })
})

describe('reduced motion (SPEC §10.1)', () => {
  it('the Switch thumb does not slide under prefers-reduced-motion', () => {
    const { container } = render(<Switch />)
    expect(container.querySelector('[data-slot=switch-thumb]')!.className).toContain('motion-reduce:transition-none')
  })
})

describe('command radii (SPEC §7.3)', () => {
  it('the command root follows the 12px popover (rounded-panel), not the 16px dialog', () => {
    const { container } = render(<Command />)
    const cls = container.querySelector('[data-slot=command]')!.className.split(/\s+/)
    expect(cls).toContain('rounded-panel')
    expect(cls).not.toContain('rounded-card!')
  })
  it('the command dialog keeps the 16px dialog radius for the command inside it, and on its own content', () => {
    render(
      <CommandDialog open title="t" description="d">
        <Command />
      </CommandDialog>,
    )
    const cls = document.querySelector('[data-slot=dialog-content]')!.className.split(/\s+/)
    expect(cls).toContain('rounded-card!')
    expect(cls).toContain('[&_[data-slot=command]]:rounded-card!')
  })
})

describe('focus and highlight indicators', () => {
  it('command items show an outline when selected', () => {
    const { getByRole } = render(
      <Command>
        <CommandItem value="a">A</CommandItem>
      </Command>,
    )
    const cls = getByRole('option').className
    expect(cls).toContain('data-selected:outline-2')
    expect(cls).toContain('data-selected:outline-focus')
  })
  it('the command input group draws the focus ring for the cmdk input', () => {
    const { container } = render(
      <Command>
        <CommandInput />
      </Command>,
    )
    const cls = container.querySelector('[data-slot=input-group]')!.className
    expect(cls).toContain('has-[[data-slot=command-input]:focus-visible]:outline-2')
    expect(cls).toContain('has-[[data-slot=command-input]:focus-visible]:outline-focus')
  })
})
