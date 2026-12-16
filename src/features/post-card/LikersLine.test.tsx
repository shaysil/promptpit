import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Reaction } from '@shared/rules/reactions.ts'
import { initI18n } from '@/i18n'
import { LikersLine } from './LikersLine'

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  await initI18n('en')
})

describe('LikersLine', () => {
  const text = () => screen.queryByRole('button')?.textContent?.replace(/[⁨⁩]/g, '')
  const name = () => screen.queryByRole('button')?.getAttribute('aria-label')?.replace(/[⁨⁩]/g, '')
  const line = (count: number) => render(<LikersLine name="Sofia Alvarez" count={count} onOpen={() => {}} />)

  it('is absent with no likes', () => {
    const { container } = line(0)
    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    [1, 'Sofia Alvarez', 'Sofia Alvarez likes this'],
    [2, 'Sofia Alvarez and 1 other', 'Sofia Alvarez and 1 other like this'],
    [3, 'Sofia Alvarez and 2 others', 'Sofia Alvarez and 2 others like this'],
    [24, 'Sofia Alvarez and 23 others', 'Sofia Alvarez and 23 others like this'],
  ])('%i likes in English', (count, visible, accessible) => {
    line(count)
    expect(text()).toBe(visible)
    expect(name()).toBe(accessible)
  })

  it.each([
    [1, 'Sofia Alvarez', 'לייק מאת Sofia Alvarez'],
    [2, 'Sofia Alvarez ועוד אחד', 'לייק מאת Sofia Alvarez ועוד אחד'],
    [3, 'Sofia Alvarez ועוד שניים', 'לייק מאת Sofia Alvarez ועוד שניים'],
    [23, 'Sofia Alvarez ועוד 22', 'לייק מאת Sofia Alvarez ועוד 22'],
    [24, 'Sofia Alvarez ועוד 23', 'לייק מאת Sofia Alvarez ועוד 23'],
  ])('%i likes in Hebrew (impersonal)', async (count, visible, accessible) => {
    await initI18n('he')
    line(count)
    expect(text()).toBe(visible)
    expect(name()).toBe(accessible)
    // The accessible name contains what is on screen (SPEC §10.1).
    expect(accessible).toContain(visible)
  })

  it('without a way to open the list, is plain text that still reads "like this" to a screen reader', () => {
    const { container } = render(<LikersLine name="Sofia Alvarez" count={2} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    const strip = (value: string | null) => value?.replace(/[⁨⁩]/g, '')
    expect(strip(container.querySelector('.sr-only')!.textContent)).toBe('Sofia Alvarez and 1 other like this')
    expect(strip(container.querySelector('p > span[aria-hidden]:last-of-type')!.textContent)).toBe('Sofia Alvarez and 1 other')
  })

  it('wraps instead of cutting a name, isolates it, is 44 px tall and opens the likers', () => {
    const onOpen = vi.fn()
    render(<LikersLine name="Sofia Alvarez" count={3} onOpen={onOpen} />)
    const button = screen.getByRole('button')
    expect(button.textContent).toContain('⁨Sofia Alvarez⁩')
    expect(button).toHaveClass('min-h-11', 'break-words')
    expect(button.className).not.toMatch(/truncate|whitespace-nowrap|line-clamp/)
    fireEvent.click(button)
    expect(onOpen).toHaveBeenCalledOnce()
  })

  describe('with reactions (UX-spec §8.5)', () => {
    const visibleText = () => screen.getByRole('button').lastElementChild!.textContent?.replace(/[\u2068\u2069]/g, '')
    const react = (count: number, reactions: Reaction[], props: { name?: string } = { name: 'Sofia Alvarez' }) =>
      render(<LikersLine {...props} count={count} reactions={reactions} onOpen={() => {}} />)

    it('draws up to three circles in the given order, with the heart as the violet one, all hidden from screen readers', () => {
      const { container } = react(5, ['like', 'fire', 'laugh'])
      const stack = container.querySelector('[data-slot="reaction-stack"]')!
      expect(stack).toHaveAttribute('aria-hidden', 'true')
      const circles = [...stack.children]
      expect(circles.map((c) => c.getAttribute('data-reaction'))).toEqual(['like', 'fire', 'laugh'])
      expect(circles[0]).toHaveClass('size-5', 'rounded-pill', 'bg-brand', 'ring-2')
      expect(circles[0]!.querySelector('svg')).not.toBeNull()
      expect(circles[1]).toHaveClass('size-5', 'rounded-pill', 'bg-bg', 'ring-2', '-ms-1.5')
      expect(circles[1]!.textContent).toBe('\u{1F525}')
      expect(circles[2]!.textContent).toBe('\u{1F602}')
      expect(container.querySelector('[data-slot="likers-heart"]')).toBeNull()
    })

    it('says "reacted to this" and keeps the visible text', () => {
      react(1, ['fire'])
      expect(name()).toBe('Sofia Alvarez reacted to this')
      expect(visibleText()).toBe('Sofia Alvarez')
      cleanup()
      react(3, ['fire', 'like'])
      expect(name()).toBe('Sofia Alvarez and 2 others reacted to this')
      expect(visibleText()).toBe('Sofia Alvarez and 2 others')
    })

    it('counts "N reactions" while the person is unknown', () => {
      react(3, ['fire'], {})
      expect(screen.getByRole('button', { name: '3 reactions' })).toBeInTheDocument()
    })

    it('has the Hebrew forms, and the name contains the visible text', async () => {
      await initI18n('he')
      react(3, ['fire'])
      expect(name()).toBe("תגובות אימוג'י מאת Sofia Alvarez ועוד שניים")
      expect(name()).toContain(visibleText()!)
      cleanup()
      react(2, ['fire'], {})
      expect(screen.getByRole('button', { name: "שתי תגובות אימוג'י" })).toBeInTheDocument()
    })

    it('without reactions the whole line is today\'s markup: one heart circle, the name, nothing else', () => {
      const { container } = render(<LikersLine name="Sofia Alvarez" count={2} onOpen={() => {}} />)
      const button = container.querySelector('button')!
      expect([...button.children].map((child) => child.tagName + ':' + child.getAttribute('data-slot'))).toEqual(['SPAN:likers-heart', 'SPAN:null'])
      expect(button.firstElementChild!.outerHTML).toMatch(
        /^<span aria-hidden="true" data-slot="likers-heart" class="grid size-5 shrink-0 place-items-center rounded-pill bg-brand text-brand-foreground"><svg [^>]*class="lucide lucide-heart size-3 fill-current text-brand-foreground"[^>]*><path [^>]*><\/path><\/svg><\/span>$/,
      )
      expect(container.querySelector('[data-reaction], [data-slot="reaction-stack"]')).toBeNull()
    })

    it('without reactions the line is today\'s single heart circle with "likes"', () => {
      const { container } = render(<LikersLine name="Sofia Alvarez" count={2} reactions={[]} onOpen={() => {}} />)
      expect(container.querySelector('[data-slot="likers-heart"]')).not.toBeNull()
      expect(container.querySelector('[data-slot="reaction-stack"]')).toBeNull()
      expect(name()).toBe('Sofia Alvarez and 1 other like this')
    })
  })
})
