import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import { REACTIONS_UI } from '@shared/rules/reactions.ts'

/** How the picker was asked for: a held press, a resting hover, or a key (or a screen reader), which moves the focus into it. */
export type OpenHow = 'pointer' | 'hover' | 'keyboard'

/** How long the click that ends a hold stays swallowed if it never comes (the pointer let go away from the button). */
const SWALLOW_MS = 600
/** A `contextmenu` this soon after a pointer event belongs to that pointer (Windows sends it after the button is up). */
const POINTER_CONTEXT_MS = 400

const hoverCapable = () => typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches

interface Options {
  /** The Like button: a held touch must not scroll the page once the picker is open. */
  button: RefObject<HTMLElement | null>
  /** Whether the picker is open. */
  open: boolean
  onOpen(how: OpenHow): void
  /** A plain tap or click: like or take the reaction away. */
  onTap(): void
}

/**
 * The paths that open the reaction picker on Like (UX-spec §8.3): a press held 500 ms (touch, pen or the mouse button), a
 * 500 ms hover where the device hovers, ArrowUp, the Menu key or Shift+F10, and a `contextmenu`. A lifted pointer, a
 * cancelled pointer or a move of more than 10 px before the hold ends makes it a tap or a scroll, so scrolling the feed never
 * opens it. The click that ends a hold is swallowed once. It is small and stays in the first load; what the picker does once
 * it is open (slide to choose, the hover close) lives in the picker's own chunk.
 * `swallowClick` makes the next click on Like (within 600 ms) a no-op, for a choice made by sliding.
 */
export function useReactionTrigger({ button, open, onOpen, onTap }: Options) {
  // One timer serves the hold and the hover: a press cancels a pending hover, leaving cancels only a hover.
  const s = useRef({ timer: undefined as number | undefined, kind: 'hold' as 'hold' | 'hover', pressed: false, held: false, at: 0, swallowUntil: 0, x: 0, y: 0 })
  const latest = useRef({ open, onOpen, onTap })
  useEffect(() => {
    latest.current = { open, onOpen, onTap }
  })

  const clear = () => {
    window.clearTimeout(s.current.timer)
    s.current.timer = undefined
  }
  const openBy = (how: OpenHow) => {
    clear()
    latest.current.onOpen(how)
  }

  useEffect(() => {
    const el = button.current
    const state = s.current
    // React's own touchmove is passive, so it cannot stop the scroll: this one is native. Once the hold has opened the
    // picker, the finger may slide over it without the page moving.
    const stopScroll = (event: TouchEvent) => {
      if (state.held && event.cancelable) event.preventDefault()
    }
    el?.addEventListener('touchmove', stopScroll, { passive: false })
    return () => {
      el?.removeEventListener('touchmove', stopScroll)
      window.clearTimeout(state.timer)
    }
  }, [button])

  const triggerProps = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      s.current.at = Date.now()
      // A right button opens the picker through its `contextmenu`; only the primary button holds.
      if (event.pointerType === 'mouse' && event.button !== 0) return
      const st = s.current
      clear()
      st.swallowUntil = 0
      st.pressed = true
      st.held = false
      st.x = event.clientX
      st.y = event.clientY
      st.kind = 'hold'
      st.timer = window.setTimeout(() => {
        st.timer = undefined
        st.held = true
        openBy('pointer')
      }, REACTIONS_UI.holdMs)
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const st = s.current
      if (st.timer === undefined || st.kind !== 'hold') return
      if (Math.hypot(event.clientX - st.x, event.clientY - st.y) > REACTIONS_UI.moveCancelPx) clear()
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const st = s.current
      st.at = Date.now()
      if (st.kind === 'hold') clear()
      st.pressed = false
      if (!st.held) return
      st.held = false
      // Let go over the button: the click that follows is not a tap. Let go elsewhere (a reaction): no click comes. On touch the
      // pointer stays captured by the button, so what is under it is found by position.
      const under = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(event.clientX, event.clientY) : null
      if (under && !event.currentTarget.contains(under)) return
      st.swallowUntil = Date.now() + SWALLOW_MS
    },
    onPointerCancel: () => {
      const st = s.current
      if (st.kind === 'hold') clear()
      st.pressed = false
      st.held = false
    },
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType !== 'mouse' || !hoverCapable() || latest.current.open) return
      const st = s.current
      clear()
      st.kind = 'hover'
      st.timer = window.setTimeout(() => {
        st.timer = undefined
        openBy('hover')
      }, REACTIONS_UI.hoverOpenMs)
    },
    onPointerLeave: () => {
      if (s.current.kind === 'hover') clear()
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      const st = s.current
      if (Date.now() < st.swallowUntil) {
        st.swallowUntil = 0
        event.preventDefault()
        return
      }
      if (st.kind === 'hover') clear()
      latest.current.onTap()
    },
    // Touch long-press and right click: the browser's own menu never shows. A press in progress (or one that just ended) is the
    // pointer path: the hold is done, the picker opens without taking the focus. Anything else (a screen reader's long press, a
    // keyboard that sends this event) moves the focus into the picker.
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      event.preventDefault()
      const st = s.current
      if (st.pressed || Date.now() - st.at < POINTER_CONTEXT_MS) {
        clear()
        if (st.pressed) st.held = true
        openBy('pointer')
      } else openBy('keyboard')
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

  const swallowClick = () => {
    s.current.swallowUntil = Date.now() + SWALLOW_MS
  }

  return { triggerProps, swallowClick }
}
