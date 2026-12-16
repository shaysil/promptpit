import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { isReaction, REACTIONS_UI, type Reaction } from '@shared/rules/reactions.ts'

/** How the picker was asked for: a held press, a resting hover, or a key (or a screen reader), which moves the focus into it. */
export type OpenHow = 'pointer' | 'hover' | 'keyboard'

/** How long the click that ends a hold stays swallowed if it never comes (the pointer let go away from the button). */
const SWALLOW_MS = 600

const hoverCapable = () => typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches

interface Options {
  /** Whether the picker is open, and how it was opened. */
  open: boolean
  how: OpenHow | undefined
  onOpen(how: OpenHow): void
  onClose(): void
  /** A plain tap or click: like or take the reaction away. */
  onTap(): void
  /** The press that opened the picker let go over this reaction (slide to choose). */
  onSlide(reaction: Reaction): void
}

/**
 * The paths that open the reaction picker on Like (UX-spec §8.3): a press held 500 ms (touch, pen or the mouse button), a
 * 500 ms hover where the device hovers, ArrowUp, the Menu key or Shift+F10, and a `contextmenu`. A lifted pointer, a
 * cancelled pointer or a move of more than 10 px before the hold ends makes it a tap or a scroll, so scrolling the feed never
 * opens it. The click that ends a hold is swallowed once. It is small: it stays in the first load; the picker does not.
 * `triggerProps` go on the Like button, `popupProps` on the picker, so a hover-opened picker stays while the pointer is over
 * either and closes 300 ms after it leaves both.
 */
export function useReactionTrigger({ open, how, onOpen, onClose, onTap, onSlide }: Options) {
  const state = useRef({
    holdTimer: undefined as number | undefined,
    hoverTimer: undefined as number | undefined,
    closeTimer: undefined as number | undefined,
    swallowTimer: undefined as number | undefined,
    pressed: false,
    held: false,
    swallow: false,
    x: 0,
    y: 0,
  })
  // The callbacks of the latest render, so a timer started earlier calls the current ones.
  const latest = useRef({ open, how, onOpen, onClose, onTap, onSlide })
  useEffect(() => {
    latest.current = { open, how, onOpen, onClose, onTap, onSlide }
  })

  useEffect(
    () => () => {
      const s = state.current
      window.clearTimeout(s.holdTimer)
      window.clearTimeout(s.hoverTimer)
      window.clearTimeout(s.closeTimer)
      window.clearTimeout(s.swallowTimer)
    },
    [],
  )

  const cancelHold = () => {
    window.clearTimeout(state.current.holdTimer)
    state.current.holdTimer = undefined
  }
  const cancelHover = () => {
    window.clearTimeout(state.current.hoverTimer)
    state.current.hoverTimer = undefined
  }
  const cancelClose = () => {
    window.clearTimeout(state.current.closeTimer)
    state.current.closeTimer = undefined
  }
  const stopSwallowing = () => {
    window.clearTimeout(state.current.swallowTimer)
    state.current.swallow = false
  }
  const scheduleClose = () => {
    if (!latest.current.open || latest.current.how !== 'hover') return
    cancelClose()
    state.current.closeTimer = window.setTimeout(() => latest.current.onClose(), REACTIONS_UI.hoverCloseMs)
  }
  const openBy = (next: OpenHow) => {
    cancelHover()
    cancelClose()
    latest.current.onOpen(next)
  }

  const triggerProps = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      const s = state.current
      cancelHover()
      cancelHold()
      stopSwallowing()
      s.pressed = true
      s.held = false
      s.x = event.clientX
      s.y = event.clientY
      s.holdTimer = window.setTimeout(() => {
        s.holdTimer = undefined
        s.held = true
        openBy('pointer')
      }, REACTIONS_UI.holdMs)
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const s = state.current
      if (s.holdTimer === undefined) return
      if (Math.hypot(event.clientX - s.x, event.clientY - s.y) > REACTIONS_UI.moveCancelPx) cancelHold()
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const s = state.current
      cancelHold()
      s.pressed = false
      if (!s.held) return
      s.held = false
      // Let go over a reaction: choose it (slide to choose). Let go over the button: the click that follows is not a tap.
      // On touch the pointer stays captured by the button, so the element under it is found by position.
      const under = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(event.clientX, event.clientY) : null
      const item = under?.closest<HTMLElement>('[data-reaction]')
      const id = item?.dataset.reaction
      if (id && isReaction(id)) {
        latest.current.onSlide(id)
        return
      }
      if (under && !event.currentTarget.contains(under)) return
      s.swallow = true
      s.swallowTimer = window.setTimeout(() => (s.swallow = false), SWALLOW_MS)
    },
    onPointerCancel: () => {
      cancelHold()
      state.current.pressed = false
      state.current.held = false
    },
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      cancelClose()
      if (event.pointerType !== 'mouse' || !hoverCapable() || latest.current.open) return
      cancelHover()
      state.current.hoverTimer = window.setTimeout(() => {
        state.current.hoverTimer = undefined
        openBy('hover')
      }, REACTIONS_UI.hoverOpenMs)
    },
    onPointerLeave: () => {
      cancelHover()
      scheduleClose()
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (state.current.swallow) {
        stopSwallowing()
        event.preventDefault()
        return
      }
      cancelHover()
      latest.current.onTap()
    },
    // Touch long-press and right click: the browser's own menu never shows; a press in progress is the picker's pointer path,
    // anything else (a screen reader's long press, a keyboard that sends this event) moves the focus into the picker.
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      event.preventDefault()
      openBy(state.current.pressed ? 'pointer' : 'keyboard')
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const menuKey = event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)
      const up = event.key === 'ArrowUp' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      if (up || menuKey) {
        event.preventDefault()
        openBy('keyboard')
      }
    },
  }

  const popupProps = {
    onPointerEnter: cancelClose,
    onPointerLeave: scheduleClose,
  }

  return { triggerProps, popupProps }
}
