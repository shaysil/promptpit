// Touch and mouse gestures of the image viewer: pinch to zoom, double tap (or double click) to zoom in and out, drag to
// move a zoomed image, and a horizontal swipe on an unzoomed image to change image. Pointer events cover mouse, pen and touch.
import { useCallback, useRef, useState, type PointerEvent } from 'react'

export const MAX_ZOOM = 4
const DOUBLE_TAP_ZOOM = 2.5
const DOUBLE_TAP_MS = 300
const TAP_SLOP = 10
const SWIPE_MIN = 50

interface Point {
  x: number
  y: number
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

export function useZoomPan(onSwipe: (dx: number) => void) {
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 })
  const pointers = useRef(new Map<number, Point>())
  const start = useRef({ point: { x: 0, y: 0 }, offset: { x: 0, y: 0 }, scale: 1, dist: 0, moved: 0, pinched: false })
  const lastTap = useRef(0)

  const toggle = useCallback(() => {
    setScale((s) => (s > 1 ? 1 : DOUBLE_TAP_ZOOM))
    setOffset({ x: 0, y: 0 })
  }, [])

  const limit = (el: HTMLElement, s: number, o: Point): Point => {
    const rect = el.getBoundingClientRect()
    const x = (rect.width * (s - 1)) / 2
    const y = (rect.height * (s - 1)) / 2
    return { x: clamp(o.x, -x, x), y: clamp(o.y, -y, y) }
  }

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const s = start.current
    s.point = { x: e.clientX, y: e.clientY }
    s.offset = offset
    s.scale = scale
    if (pointers.current.size === 1) {
      s.moved = 0
      s.pinched = false
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [Point, Point]
      s.dist = distance(a, b)
      s.pinched = true
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const s = start.current
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [Point, Point]
      if (s.dist > 0) {
        const next = clamp((s.scale * distance(a, b)) / s.dist, 1, MAX_ZOOM)
        const el = e.currentTarget
        setScale(next)
        setOffset((o) => (next === 1 ? { x: 0, y: 0 } : limit(el, next, o)))
      }
      return
    }
    const dx = e.clientX - s.point.x
    const dy = e.clientY - s.point.y
    s.moved = Math.max(s.moved, Math.hypot(dx, dy))
    if (scale > 1 && !s.pinched) setOffset(limit(e.currentTarget, scale, { x: s.offset.x + dx, y: s.offset.y + dy }))
  }

  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    if (!pointers.current.delete(e.pointerId)) return
    const s = start.current
    if (pointers.current.size > 0) {
      // One finger of a pinch lifted: the other one carries on from where it is, as a drag.
      const [rest] = [...pointers.current.values()] as [Point]
      s.point = rest
      s.offset = offset
      s.scale = scale
      return
    }
    if (s.pinched) return
    const dx = e.clientX - s.point.x
    const dy = e.clientY - s.point.y
    if (s.moved < TAP_SLOP) {
      const now = e.timeStamp
      if (lastTap.current && now - lastTap.current < DOUBLE_TAP_MS) {
        lastTap.current = 0
        toggle()
      } else {
        lastTap.current = now || 1
      }
      return
    }
    if (scale === 1 && Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 1.5) onSwipe(dx)
  }

  const onPointerCancel = (e: PointerEvent<HTMLElement>) => {
    pointers.current.delete(e.pointerId)
  }

  return { scale, offset, toggle, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel } }
}
