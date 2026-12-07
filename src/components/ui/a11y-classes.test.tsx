// Guards for the visual accessibility fixes (§10.1, §10.2) that jsdom cannot measure: the
// class lists carry the hit areas, indicators and token colours, so a regression shows here.
import { render } from '@testing-library/react'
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

describe('Show and Tell component classes (SPEC §7.4)', () => {
  it('Switch: the checked track is ink, never the vermilion brand', () => {
    const cls = render(<Switch />).container.querySelector('[data-slot=switch]')!.className
    expect(cls).toContain('data-checked:bg-ink')
    expect(cls).not.toContain('bg-brand')
  })
  it('Tabs: a pill, ink fill with --bg text when active, muted with no fill when inactive', () => {
    const cls = render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">x</TabsTrigger>
        </TabsList>
      </Tabs>,
    ).getByRole('tab').className.split(/\s+/)
    expect(cls).toEqual(expect.arrayContaining(['rounded-pill', 'data-active:bg-ink', 'data-active:text-bg', 'text-muted', 'h-[34px]']))
    expect(cls.filter((c) => /^bg-/.test(c))).toEqual([])
  })
  it('Toggle: a pill chip, inactive on --surface at weight 500, active ink at weight 600', () => {
    const cls = render(<Toggle>x</Toggle>).getByRole('button').className.split(/\s+/)
    expect(cls).toEqual(
      expect.arrayContaining(['rounded-pill', 'bg-surface', 'font-medium', 'aria-pressed:bg-ink', 'aria-pressed:text-bg', 'aria-pressed:font-semibold']),
    )
  })
  it('Input and Textarea: 48px, 14px radius, 1px --line-strong border, --bg fill', async () => {
    const { Input } = await import('./input')
    const { Textarea } = await import('./textarea')
    const input = render(<Input />).container.querySelector('input')!.className.split(/\s+/)
    expect(input).toEqual(expect.arrayContaining(['h-12', 'rounded-input', 'border', 'border-input', 'bg-bg']))
    const textarea = render(<Textarea />).container.querySelector('textarea')!.className.split(/\s+/)
    expect(textarea).toEqual(expect.arrayContaining(['min-h-12', 'rounded-input', 'border', 'border-input', 'bg-bg']))
  })
})

describe('command radii (SPEC §7.3)', () => {
  it('the command root follows the 14px popover (rounded-input), not the 20px bubble', () => {
    const { container } = render(<Command />)
    const cls = container.querySelector('[data-slot=command]')!.className.split(/\s+/)
    expect(cls).toContain('rounded-input')
    expect(cls).not.toContain('rounded-bubble!')
  })
  it('the command dialog keeps the 20px bubble for the command inside it, and on its own content', () => {
    render(
      <CommandDialog open title="t" description="d">
        <Command />
      </CommandDialog>,
    )
    const cls = document.querySelector('[data-slot=dialog-content]')!.className.split(/\s+/)
    expect(cls).toContain('rounded-bubble!')
    expect(cls).toContain('[&_[data-slot=command]]:rounded-bubble!')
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
