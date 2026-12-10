import { useEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'

/**
 * For a section that appears only after its data: scrolls to it when the URL's hash names it. Once it is there,
 * React Router's <ScrollRestoration> handles hash links itself, and Back and Forward keep the restored position.
 */
export function useAnchor<T extends HTMLElement>(id: string) {
  const ref = useRef<T>(null)
  const { hash, key } = useLocation()
  const type = useNavigationType()
  // As things were when the section appeared. `default` is a page load, which counts as POP too.
  const wanted = useRef(hash === `#${id}` && (type !== 'POP' || key === 'default'))
  useEffect(() => {
    if (wanted.current) ref.current?.scrollIntoView()
  }, [])
  return ref
}
