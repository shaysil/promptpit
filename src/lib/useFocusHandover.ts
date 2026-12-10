import { useLayoutEffect, useRef, type FocusEvent } from 'react'

/**
 * For a part of the page that an action takes away with its buttons (an answered request). If the focus was there (or
 * was dropped when a button was replaced), it goes on to `target()` instead of being lost. Spread the result on the part.
 */
export function useFocusHandover<T extends HTMLElement>(target: () => HTMLElement | null) {
  const ref = useRef<T>(null)
  const held = useRef(false)
  const next = useRef(target)
  useLayoutEffect(() => {
    const node = ref.current
    return () => {
      const active = document.activeElement
      const lost = !active || active === document.body || node?.contains(active)
      if (held.current && lost) next.current()?.focus({ preventScroll: true })
    }
  }, [])
  const onFocus = () => {
    held.current = true
  }
  // Gone to something else outside the part. A button that is taken away blurs with no new target and stays held.
  const onBlur = ({ currentTarget, relatedTarget }: FocusEvent<T>) => {
    if (relatedTarget && !currentTarget.contains(relatedTarget)) held.current = false
  }
  return { ref, onFocus, onBlur }
}
