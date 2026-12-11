import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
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
})
