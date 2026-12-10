import { useEffect } from 'react'
import { useLocation } from 'react-router'

/** The id a hash names; an address edited by hand into something undecodable names nothing. */
function idOf(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return ''
  }
}

/** How long the page may keep moving the section back into view while the cards above it fill in. */
const SETTLE_MS = 3000
const LEAVES = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const

/**
 * `/settings#profile` and the other anchors of SPEC §6.11: scrolls to the section the hash names and moves the focus to
 * its heading, so a keyboard or screen-reader user starts there. Runs after the shell's own move of focus to <main>
 * (which comes with every page change), and again when the hash changes on the page. The cards above a section fill in
 * as their data arrives (alerts, sign-ins) and push it down, so it is put back in view until the person scrolls or
 * `SETTLE_MS` is over.
 */
export function useSectionAnchor() {
  const { hash, key } = useLocation()
  useEffect(() => {
    const target = document.getElementById(idOf(hash))
    if (!target) return
    let following = true
    const stop = () => {
      following = false
    }
    for (const type of LEAVES) window.addEventListener(type, stop, { once: true, passive: true })
    const column = target.parentElement
    const resized = new ResizeObserver(() => following && target.scrollIntoView())
    if (column) resized.observe(column)
    const first = setTimeout(() => {
      target.scrollIntoView()
      target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
    })
    const settled = setTimeout(stop, SETTLE_MS)
    return () => {
      clearTimeout(first)
      clearTimeout(settled)
      resized.disconnect()
      for (const type of LEAVES) window.removeEventListener(type, stop)
    }
  }, [hash, key])
}
