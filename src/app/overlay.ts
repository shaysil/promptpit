// History-pushing overlays (SPEC §6.1): dialogs and full-screen viewers live in the URL's search
// params, so the Android back button and browser Back close them instead of leaving the page.
import { useCallback, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router'

export type OverlayView = 'compose' | 'likers' | 'code' | 'live' | 'lightbox'

export interface OverlayState {
  view: OverlayView
  postId?: string
  type?: string
  path?: string
  index?: number
}

const VIEWS: readonly OverlayView[] = ['compose', 'likers', 'code', 'live', 'lightbox']
const OVERLAY_PARAMS = ['view', 'post', 'type', 'path', 'i'] as const

/** Marks a history entry this app pushed for an overlay, so close() knows Back is safe. */
const PUSHED_KEY = 'ppOverlayPushed'

function isView(value: string | null): value is OverlayView {
  return value !== null && (VIEWS as readonly string[]).includes(value)
}

export function parseOverlay(search: string): OverlayState | null {
  const params = new URLSearchParams(search)
  const view = params.get('view')
  if (!isView(view)) return null
  const overlay: OverlayState = { view }
  const post = params.get('post')
  const type = params.get('type')
  const path = params.get('path')
  const i = params.get('i')
  if (post) overlay.postId = post
  if (type) overlay.type = type
  if (path) overlay.path = path
  if (i !== null && /^\d+$/.test(i)) overlay.index = Number(i)
  return overlay
}

function withoutOverlay(search: string): URLSearchParams {
  const params = new URLSearchParams(search)
  for (const key of OVERLAY_PARAMS) params.delete(key)
  return params
}

function toSearch(params: URLSearchParams): string {
  const s = params.toString()
  return s ? `?${s}` : ''
}

export function useOverlay(): { overlay: OverlayState | null; open(o: OverlayState): void; close(): void } {
  const location = useLocation()
  const navigate = useNavigate()
  const { pathname, search, hash } = location
  const pushed = (location.state as Record<string, unknown> | null)?.[PUSHED_KEY] === true

  const overlay = useMemo(() => parseOverlay(search), [search])

  const open = useCallback(
    (o: OverlayState) => {
      const params = withoutOverlay(search)
      params.set('view', o.view)
      if (o.postId !== undefined) params.set('post', o.postId)
      if (o.type !== undefined) params.set('type', o.type)
      if (o.path !== undefined) params.set('path', o.path)
      if (o.index !== undefined) params.set('i', String(o.index))
      void navigate({ pathname, search: toSearch(params), hash }, { state: { [PUSHED_KEY]: true } })
    },
    [navigate, pathname, search, hash],
  )

  const close = useCallback(() => {
    if (pushed) {
      void navigate(-1)
    } else {
      void navigate({ pathname, search: toSearch(withoutOverlay(search)), hash }, { replace: true })
    }
  }, [navigate, pathname, search, hash, pushed])

  return { overlay, open, close }
}
