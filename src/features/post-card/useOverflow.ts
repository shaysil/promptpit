import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

/**
 * Whether the element's content is cut off by its line clamp or max height (the "Show full prompt" and "Show more"
 * buttons exist only then). Measured after layout, again when the element is resized and when `content` changes.
 * Inactive, it reports false.
 */
export function useOverflow<T extends HTMLElement>(active: boolean, content: string): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [overflowing, setOverflowing] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!active || !el) {
      setOverflowing(false)
      return
    }
    const measure = () => setOverflowing(el.scrollHeight > el.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [active, content])
  return [ref, overflowing]
}
