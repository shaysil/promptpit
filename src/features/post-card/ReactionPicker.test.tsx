import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { REACTIONS, REACTIONS_UI, type Reaction } from '@shared/rules/reactions.ts'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { ActionBar } from './ActionBar'

// The press-and-hold reaction picker on Like (UX-spec §8.2 to §8.4; PLAN UX.7).

beforeAll(async () => {
  await initI18n('en')
  // The picker is a lazy chunk; load it once so a hold opens it within the test's own timers.
  await import('./ReactionPicker')
})

const originalMatchMedia = window.matchMedia
let onReact: Mock<(reaction: Reaction) => void>
let onToggleLike: Mock<() => void>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onReact = vi.fn<(reaction: Reaction) => void>()
  onToggleLike = vi.fn<() => void>()
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.matchMedia = originalMatchMedia
  document.documentElement.removeAttribute('dir')
  delete (document as { elementFromPoint?: unknown }).elementFromPoint
  await initI18n('en')
})

function bar(reaction: Reaction | null = null) {
  return (
    <MemoryRouter>
      <ActionBar reaction={reaction} onReact={onReact} onToggleLike={onToggleLike} href="/p/p1" />
    </MemoryRouter>
  )
}
const open = (reaction: Reaction | null = null) => render(bar(reaction))
const like = (name: string = en.postCard.like) => screen.getByRole('button', { name })
const menu = () => screen.queryByRole('menu')
const item = (name: string) => screen.getByRole('menuitemradio', { name })
/** Fake timers stop `findBy*` from polling, so wait for the lazy picker by flushing what is pending. */
const flush = () => act(async () => void (await Promise.resolve()))
const found = async (role: string, options?: object) => {
  await flush()
  await flush()
  return screen.getByRole(role, options)
}
/** Base UI finishes closing with its own timers: go back to real ones, then wait for the picker to leave. */
const closed = async () => {
  vi.useRealTimers()
  await waitFor(() => expect(menu()).toBeNull())
}
/** jsdom has no `elementFromPoint`: say what is under the pointer when it lets go. */
const pointAt = (element: Element) => {
  document.elementFromPoint = vi.fn(() => element)
}
/** React derives pointerenter/leave from over/out; the picker also listens natively on Like, so send both. */
const enter = (el: Element) => {
  fireEvent.pointerEnter(el, { pointerType: 'mouse' })
  el.dispatchEvent(new Event('pointerenter'))
}
const leave = (el: Element) => {
  fireEvent.pointerLeave(el, { pointerType: 'mouse' })
  el.dispatchEvent(new Event('pointerleave'))
}
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))
const touch = { pointerType: 'touch', button: 0, clientX: 40, clientY: 40 }

/** A press: down, wait `ms`, then up and the click a browser sends after it. */
async function press(button: HTMLElement, ms: number, init: object = touch) {
  fireEvent.pointerDown(button, init)
  await wait(ms)
  fireEvent.pointerUp(button, init)
  fireEvent.click(button)
}

function hovering(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: matches && query.includes('hover: hover'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
    onchange: null,
  })) as unknown as typeof window.matchMedia
}

describe('tap, hold and the click that ends a hold', () => {
  it('a tap is one toggle and opens no picker', async () => {
    open()
    await press(like(), 100)
    expect(onToggleLike).toHaveBeenCalledOnce()
    expect(menu()).toBeNull()
    expect(onReact).not.toHaveBeenCalled()
  })

  it('a press of 499 ms is a tap', async () => {
    open()
    await press(like(), REACTIONS_UI.holdMs - 1)
    expect(onToggleLike).toHaveBeenCalledOnce()
    expect(menu()).toBeNull()
  })

  it('a press of 500 ms opens the picker and does not toggle; the click that ends it is swallowed once', async () => {
    open()
    await press(like(), REACTIONS_UI.holdMs)
    expect(await found('menu', { name: 'Choose a reaction' })).toBeInTheDocument()
    expect(onToggleLike).not.toHaveBeenCalled()
    // The next click is a tap again.
    fireEvent.click(like())
    expect(onToggleLike).toHaveBeenCalledOnce()
  })

  it('a hold also works with a pen and the primary mouse button, not the right one', async () => {
    const { unmount } = open()
    await press(like(), 500, { pointerType: 'pen', button: 0 })
    expect(menu()).toBeInTheDocument()
    unmount()
    open()
    fireEvent.pointerDown(like(), { pointerType: 'mouse', button: 0 })
    await wait(500)
    expect(menu()).toBeInTheDocument()
  })

  it('a right-button press starts no hold', async () => {
    open()
    fireEvent.pointerDown(like(), { pointerType: 'mouse', button: 2 })
    await wait(600)
    expect(menu()).toBeNull()
  })

  it('a move of more than 10 px before 500 ms cancels the hold (a scroll)', async () => {
    open()
    fireEvent.pointerDown(like(), touch)
    await wait(200)
    fireEvent.pointerMove(like(), { ...touch, clientY: 52 })
    await wait(600)
    expect(menu()).toBeNull()
    // A small move does not cancel it.
    fireEvent.pointerUp(like(), touch)
    fireEvent.pointerDown(like(), touch)
    fireEvent.pointerMove(like(), { ...touch, clientY: 45 })
    await wait(500)
    expect(menu()).toBeInTheDocument()
  })

  it('a cancelled pointer cancels the hold', async () => {
    open()
    fireEvent.pointerDown(like(), touch)
    await wait(300)
    fireEvent.pointerCancel(like(), touch)
    await wait(600)
    expect(menu()).toBeNull()
  })

  it('a hold that let go away from the button does not swallow the next click', async () => {
    open()
    fireEvent.pointerDown(like(), touch)
    await wait(500)
    pointAt(document.body)
    fireEvent.pointerUp(like(), touch)
    fireEvent.click(like())
    expect(onToggleLike).toHaveBeenCalledOnce()
  })

  it('prevents the touch context menu and opens the picker', async () => {
    open()
    fireEvent.pointerDown(like(), touch)
    const allowed = fireEvent.contextMenu(like())
    expect(allowed).toBe(false)
    expect(await found('menu')).toBeInTheDocument()
    expect(onToggleLike).not.toHaveBeenCalled()
  })

  it('stops the browser from selecting text or showing its call-out on the button', () => {
    open()
    expect(like()).toHaveClass('select-none', '[-webkit-touch-callout:none]')
  })

  it('releasing over a reaction after a hold chooses it', async () => {
    open()
    fireEvent.pointerDown(like(), touch)
    await wait(500)
    const fire = await found('menuitemradio', { name: 'Fire' })
    pointAt(fire)
    fireEvent.pointerUp(like(), touch)
    expect(onReact).toHaveBeenCalledExactlyOnceWith('fire')
    expect(onToggleLike).not.toHaveBeenCalled()
  })
})

describe('slide to choose', () => {
  it('a mouse hold that lets go over a reaction chooses it; no toggle, and the next click on Like is not a tap', async () => {
    open()
    const mouse = { pointerType: 'mouse', button: 0, clientX: 40, clientY: 40 }
    fireEvent.pointerDown(like(), mouse)
    await wait(500)
    const fire = await found('menuitemradio', { name: 'Fire' })
    pointAt(fire)
    // The mouse is not captured: the release lands on the reaction, not on Like.
    fireEvent.pointerUp(fire, mouse)
    expect(onReact).toHaveBeenCalledExactlyOnceWith('fire')
    fireEvent.click(like())
    expect(onToggleLike).not.toHaveBeenCalled()
  })

  it('only the release that ends the opening press slides: a later press on a reaction is one choice', async () => {
    open()
    await press(like(), 500)
    await found('menu')
    pointAt(like())
    const wow = item('Wow')
    pointAt(wow)
    fireEvent.pointerUp(wow, touch)
    fireEvent.click(wow, { detail: 1 })
    expect(onReact).toHaveBeenCalledTimes(1)
  })

  it('stops the page from scrolling under a held touch, and not before the hold', async () => {
    open()
    fireEvent.pointerDown(like(), touch)
    const early = new Event('touchmove', { cancelable: true, bubbles: true })
    like().dispatchEvent(early)
    expect(early.defaultPrevented).toBe(false)
    await wait(500)
    const held = new Event('touchmove', { cancelable: true, bubbles: true })
    like().dispatchEvent(held)
    expect(held.defaultPrevented).toBe(true)
  })

  it('a context menu during a press opens the picker as that press, without taking the focus', async () => {
    open()
    like().focus()
    fireEvent.pointerDown(like(), touch)
    await wait(100)
    fireEvent.contextMenu(like())
    await found('menu')
    expect(like()).toHaveFocus()
    // The hold is done: lifting does not make a tap, and the timer does not open it again.
    fireEvent.pointerUp(like(), touch)
    fireEvent.click(like())
    expect(onToggleLike).not.toHaveBeenCalled()
  })

  it('a right click opens the picker without taking the focus', async () => {
    open()
    like().focus()
    fireEvent.pointerDown(like(), { pointerType: 'mouse', button: 2 })
    fireEvent.pointerUp(like(), { pointerType: 'mouse', button: 2 })
    fireEvent.contextMenu(like())
    await found('menu')
    expect(like()).toHaveFocus()
  })
})

describe('hover', () => {
  it('opens after 500 ms of resting on a device that hovers, and closes 300 ms after leaving both', async () => {
    hovering(true)
    open()
    fireEvent.pointerEnter(like(), { pointerType: 'mouse' })
    await wait(499)
    expect(menu()).toBeNull()
    await wait(1)
    const picker = await found('menu')
    leave(like())
    await wait(200)
    // The pointer reaches the picker in time: it stays.
    enter(picker)
    await wait(1000)
    expect(menu()).toBeInTheDocument()
    leave(picker)
    await wait(299)
    expect(menu()).toBeInTheDocument()
    await wait(1)
    await closed()
  })

  it('does not open for a device that does not hover, or for touch', async () => {
    hovering(false)
    open()
    fireEvent.pointerEnter(like(), { pointerType: 'mouse' })
    await wait(700)
    expect(menu()).toBeNull()
    hovering(true)
    fireEvent.pointerLeave(like(), { pointerType: 'mouse' })
    fireEvent.pointerEnter(like(), { pointerType: 'touch' })
    await wait(700)
    expect(menu()).toBeNull()
  })

  it('leaving before 500 ms opens nothing, and a click while it is open is a tap that closes it', async () => {
    hovering(true)
    open()
    fireEvent.pointerEnter(like(), { pointerType: 'mouse' })
    await wait(300)
    leave(like())
    await wait(600)
    expect(menu()).toBeNull()
    fireEvent.pointerEnter(like(), { pointerType: 'mouse' })
    await wait(500)
    expect(menu()).toBeInTheDocument()
    fireEvent.click(like())
    expect(onToggleLike).toHaveBeenCalledOnce()
    await closed()
  })
})

describe('keyboard', () => {
  it('ArrowUp opens the picker with the focus on like, the Menu key and Shift+F10 too', async () => {
    open()
    for (const key of [{ key: 'ArrowUp' }, { key: 'ContextMenu' }, { key: 'F10', shiftKey: true }]) {
      like().focus()
      fireEvent.keyDown(like(), key)
      await found('menu')
      expect(item('Like')).toHaveFocus()
      fireEvent.keyDown(item('Like'), { key: 'Escape' })
      await closed()
    }
  })

  it('ArrowUp puts the focus on the current reaction', async () => {
    open('fire')
    like('Fire').focus()
    fireEvent.keyDown(like('Fire'), { key: 'ArrowUp' })
    await found('menu')
    expect(item('Fire')).toHaveFocus()
    expect(item('Fire')).toHaveAttribute('aria-checked', 'true')
    expect(item('Haha')).toHaveAttribute('aria-checked', 'false')
  })

  it('Home and End, and the arrows by direction in English', async () => {
    open()
    fireEvent.keyDown(like(), { key: 'ArrowUp' })
    await found('menu')
    const order = REACTIONS.map((r) => en.reactions.name[r])
    fireEvent.keyDown(item('Like'), { key: 'ArrowRight' })
    expect(item(order[1]!)).toHaveFocus()
    fireEvent.keyDown(item(order[1]!), { key: 'ArrowLeft' })
    expect(item(order[0]!)).toHaveFocus()
    fireEvent.keyDown(item(order[0]!), { key: 'End' })
    expect(item(order[5]!)).toHaveFocus()
    fireEvent.keyDown(item(order[5]!), { key: 'Home' })
    expect(item(order[0]!)).toHaveFocus()
  })

  it('Enter on an item chooses it, closes the picker and returns the focus to Like', async () => {
    open()
    fireEvent.keyDown(like(), { key: 'ArrowUp' })
    await found('menu')
    fireEvent.click(item('Fire'), { detail: 0 })
    expect(onReact).toHaveBeenCalledExactlyOnceWith('fire')
    expect(like()).toHaveFocus()
    await closed()
  })

  it('Escape closes the picker and returns the focus to Like', async () => {
    open()
    like().focus()
    fireEvent.keyDown(like(), { key: 'ArrowUp' })
    await found('menu')
    fireEvent.keyDown(item('Like'), { key: 'Escape' })
    await closed()
    expect(like()).toHaveFocus()
  })

  it('Tab closes the picker and puts the focus on Like; the key itself is not stopped, so it moves on from Like', async () => {
    open()
    fireEvent.keyDown(like(), { key: 'ArrowUp' })
    await found('menu')
    const proceeds = fireEvent.keyDown(item('Like'), { key: 'Tab' })
    expect(proceeds).toBe(true)
    expect(like()).toHaveFocus()
    await closed()
  })

  it('ArrowUp or the Menu key on Like while the picker is open moves the focus into it', async () => {
    hovering(true)
    open('fire')
    fireEvent.pointerEnter(like('Fire'), { pointerType: 'mouse' })
    await wait(500)
    await found('menu')
    expect(like('Fire')).not.toHaveFocus()
    like('Fire').focus()
    fireEvent.keyDown(like('Fire'), { key: 'ArrowUp' })
    await flush()
    expect(item('Fire')).toHaveFocus()
    like('Fire').focus()
    fireEvent.keyDown(like('Fire'), { key: 'ContextMenu' })
    await flush()
    expect(item('Fire')).toHaveFocus()
  })

  it('Escape with the focus outside the picker (a pointer opened it) leaves the focus where it is', async () => {
    open()
    await press(like(), 500)
    await found('menu')
    const other = document.createElement('button')
    document.body.append(other)
    other.focus()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await closed()
    expect(other).toHaveFocus()
    other.remove()
  })
})

describe('choosing', () => {
  it('choosing fire calls react("fire"), closes the picker and does not toggle', async () => {
    open()
    await press(like(), 500)
    await found('menu')
    fireEvent.click(item('Fire'))
    expect(onReact).toHaveBeenCalledExactlyOnceWith('fire')
    expect(onToggleLike).not.toHaveBeenCalled()
    await closed()
  })

  it('a pointer choice does not move the focus to Like; a keyboard choice does', async () => {
    open()
    await press(like(), 500)
    await found('menu')
    const other = document.createElement('button')
    document.body.append(other)
    other.focus()
    fireEvent.click(item('Wow'), { detail: 1 })
    expect(onReact).toHaveBeenCalledExactlyOnceWith('wow')
    expect(like()).not.toHaveFocus()
    other.remove()
  })

  it('choosing the current reaction does nothing and closes the picker', async () => {
    open('fire')
    await press(like('Fire'), 500)
    await found('menu')
    fireEvent.click(item('Fire'))
    expect(onReact).not.toHaveBeenCalled()
    expect(onToggleLike).not.toHaveBeenCalled()
    await closed()
  })

  it('replaces a reaction by choosing another one', async () => {
    open('fire')
    await press(like('Fire'), 500)
    await found('menu')
    fireEvent.click(item('Wow'))
    expect(onReact).toHaveBeenCalledExactlyOnceWith('wow')
  })

  it('a tap with a reaction set removes it (one toggle)', async () => {
    open('fire')
    await press(like('Fire'), 50)
    expect(onToggleLike).toHaveBeenCalledOnce()
    expect(onReact).not.toHaveBeenCalled()
  })
})

describe('the Like button', () => {
  it('with no reaction it is the outline heart and "Like", not pressed, with the hint and the shortcut', () => {
    open()
    expect(like()).toHaveAttribute('aria-pressed', 'false')
    expect(like()).toHaveAttribute('aria-keyshortcuts', 'ArrowUp')
    expect(like()).toHaveAccessibleDescription(en.reactions.hint)
    expect(like().querySelector('svg')).not.toHaveClass('fill-current')
    expect(like()).not.toHaveClass('text-brand-text')
  })

  it('shows the filled heart for like, and the glyph and name for the others; the name is the visible text', () => {
    const { unmount } = open('like')
    expect(like()).toHaveAttribute('aria-pressed', 'true')
    expect(like().querySelector('svg')).toHaveClass('fill-current')
    expect(like()).toHaveClass('text-brand-text')
    unmount()
    open('fire')
    const button = like('Fire')
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(button.querySelector('svg')).toBeNull()
    expect(button.querySelector('.font-emoji')).toHaveAttribute('aria-hidden', 'true')
    expect(button.textContent).toBe(`${button.querySelector('.font-emoji')!.textContent}Fire`)
    expect(button).toHaveClass('text-brand-text')
  })

  it('adds no violet action: the picker has no solid brand fill', async () => {
    open()
    await press(like(), 500)
    const picker = await found('menu')
    expect(picker.outerHTML).not.toMatch(/(^|[\s"])bg-brand([\s"]|$)/)
    expect(like()).not.toHaveClass('bg-brand')
  })

  it('the picker names its six items in English', async () => {
    open()
    await press(like(), 500)
    const picker = await found('menu')
    expect(within(picker).getAllByRole('menuitemradio').map((el) => el.getAttribute('aria-label'))).toEqual(
      REACTIONS.map((r) => en.reactions.name[r]),
    )
    for (const el of within(picker).getAllByRole('menuitemradio')) expect(el).toHaveClass('size-11')
  })
})

describe('Hebrew and right to left', () => {
  beforeEach(async () => {
    await initI18n('he')
    document.documentElement.dir = 'rtl'
  })

  it('names the picker and its items in Hebrew, and the Like button after the reaction', async () => {
    open('laugh')
    const button = screen.getByRole('button', { name: he.reactions.name.laugh })
    expect(button).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(button, { key: 'ArrowUp' })
    const picker = await found('menu', { name: he.reactions.pickerLabel })
    expect(within(picker).getByRole('menuitemradio', { name: 'מצחיק' })).toHaveAttribute('aria-checked', 'true')
    expect(within(picker).getByRole('menuitemradio', { name: 'אש' })).toBeInTheDocument()
  })

  it('moves by visual direction: Right goes toward the inline-start, Left toward the inline-end', async () => {
    open()
    const button = screen.getByRole('button', { name: he.postCard.like })
    fireEvent.keyDown(button, { key: 'ArrowUp' })
    const [first, second, , , , last] = REACTIONS.map((r) => he.reactions.name[r])
    await found('menu')
    fireEvent.keyDown(item(first!), { key: 'ArrowLeft' })
    expect(item(second!)).toHaveFocus()
    fireEvent.keyDown(item(second!), { key: 'ArrowRight' })
    expect(item(first!)).toHaveFocus()
    // Right of the first item stands nothing: the focus wraps to the last.
    fireEvent.keyDown(item(first!), { key: 'ArrowRight' })
    expect(item(last!)).toHaveFocus()
  })

  it('uses no left or right classes and stands at the inline-start of the button', async () => {
    open()
    fireEvent.keyDown(screen.getByRole('button', { name: he.postCard.like }), { key: 'ArrowUp' })
    const picker = await found('menu')
    const positioner = picker.parentElement!
    for (const el of [positioner, picker, ...picker.querySelectorAll('*')]) {
      expect(el.getAttribute('class') ?? '').not.toMatch(/(^|[\s:])-?(ml|mr|pl|pr|left|right|text-left|text-right)(-|\s|$)/)
    }
    // Base UI puts the picker at the start edge of the Like button.
    expect(positioner.querySelector('[data-slot="reaction-picker"]')).toBe(picker)
    expect(positioner).toHaveAttribute('data-align', 'start')
    expect(positioner).toHaveAttribute('data-side', 'top')
  })
})

describe('motion', () => {
  it('scales only without reduced motion: the picker and the pop have a reduced-motion fade', async () => {
    open()
    await press(like(), 500)
    const picker = await found('menu')
    expect(picker).toHaveClass('motion-reduce:data-open:zoom-in-100', 'motion-reduce:data-closed:zoom-out-100')
    fireEvent.click(item('Fire'))
  })

  it('the pop plays only after the viewer\'s own reaction, and only fades under reduced motion', async () => {
    const { rerender } = open()
    const glyph = () => document.querySelector('[data-slot="action-bar"] button')!.firstElementChild!
    expect(glyph()).not.toHaveClass('motion-safe:animate-like-pop')
    fireEvent.click(like())
    rerender(bar('like'))
    expect(glyph()).toHaveClass('motion-safe:animate-like-pop', 'motion-reduce:animate-like-fade')
  })
})
