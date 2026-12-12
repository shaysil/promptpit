// A menu that loads on first touch (SPEC §10.2) is a plain button until its code arrives. These helpers give that button
// the keyboard behaviour of a menu button: ArrowDown and ArrowUp, Enter and Space open the menu with focus on its first
// (ArrowUp: last) item; a mouse or touch click opens it without moving focus into it.
import { useRef, type KeyboardEvent, type MouseEvent } from 'react'

export type MenuOpenHint = 'first' | 'last' | undefined

/** The hint of a key press on the plain button, or `undefined` when the key does not open a menu. */
export function hintFromKey(event: KeyboardEvent): MenuOpenHint {
  if (event.key === 'ArrowDown') return 'first'
  if (event.key === 'ArrowUp') return 'last'
  return undefined
}

/** A click made by Enter or Space has no pointer (`detail` 0): focus goes into the menu. */
export function hintFromClick(event: MouseEvent): MenuOpenHint {
  return event.detail === 0 ? 'first' : undefined
}

/** Moves focus to the first or last item of the open menu. */
export function focusMenuItem(hint: MenuOpenHint): void {
  if (!hint) return
  const items = document.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-content"] [role^="menuitem"]')
  const target = hint === 'first' ? items[0] : items[items.length - 1]
  target?.focus()
}

/**
 * `onOpenChangeComplete` for a popup that opens at once on load: the first-press hint moves focus into the menu the
 * first time it opens, and only then; a later open (by Enter, say) uses the menu's own focus.
 */
export function useFirstOpenFocus(hint: MenuOpenHint): (done: boolean) => void {
  const pending = useRef(hint)
  return (done) => {
    if (!done || !pending.current) return
    focusMenuItem(pending.current)
    pending.current = undefined
  }
}
