// History-pushing overlays (SPEC §6.1): dialogs and full-screen viewers live in the URL's search
// params, so the Android back button and browser Back close them instead of leaving the page.
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'

export type OverlayView = 'compose' | 'edit' | 'likers' | 'code' | 'live' | 'image' | 'avatar' | 'share' | 'listing'

export interface OverlayState {
  view: OverlayView
  postId?: string
  /** A chat message whose images the viewer shows (`msg`, RC-spec §4); the thread is the route's conversation. */
  messageId?: string
  /** The conversation of that message (`conv`), when the page's route is not the thread: a chat window of the dock. */
  conversationId?: string
  type?: string
  path?: string
  index?: number
}

const VIEWS: readonly OverlayView[] = ['compose', 'edit', 'likers', 'code', 'live', 'image', 'avatar', 'share', 'listing']
export const OVERLAY_PARAMS = ['view', 'post', 'msg', 'conv', 'type', 'path', 'i'] as const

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
  const msg = params.get('msg')
  const conv = params.get('conv')
  const type = params.get('type')
  const path = params.get('path')
  const i = params.get('i')
  if (post) overlay.postId = post
  if (msg) overlay.messageId = msg
  if (conv) overlay.conversationId = conv
  if (type) overlay.type = type
  if (path) overlay.path = path
  if (i !== null && /^\d+$/.test(i)) overlay.index = Number(i)
  return overlay
}

/** The search params minus the overlay's. Without an overlay, `type`/`path` etc. belong to the page. */
export function withoutOverlay(search: string): URLSearchParams {
  const params = new URLSearchParams(search)
  if (parseOverlay(search)) {
    for (const key of OVERLAY_PARAMS) params.delete(key)
  } else {
    params.delete('view')
  }
  return params
}

function toSearch(params: URLSearchParams): string {
  const s = params.toString()
  return s ? `?${s}` : ''
}

export function useOverlay(): { overlay: OverlayState | null; open(o: OverlayState): void; close(): void } {
  const location = useLocation()
  const navigate = useNavigate()
  const { pathname, search, hash, key } = location
  const closingKey = useRef<string | null>(null)
  const pushed = (location.state as Record<string, unknown> | null)?.[PUSHED_KEY] === true

  const overlay = useMemo(() => parseOverlay(search), [search])

  // A new history entry (including Forward onto this one again) can be closed afresh.
  useEffect(() => {
    closingKey.current = null
  }, [key])

  const open = useCallback(
    (o: OverlayState) => {
      const params = withoutOverlay(search)
      params.set('view', o.view)
      if (o.postId !== undefined) params.set('post', o.postId)
      if (o.messageId !== undefined) params.set('msg', o.messageId)
      if (o.conversationId !== undefined) params.set('conv', o.conversationId)
      if (o.type !== undefined) params.set('type', o.type)
      if (o.path !== undefined) params.set('path', o.path)
      if (o.index !== undefined) params.set('i', String(o.index))
      void navigate(
        { pathname, search: toSearch(params), hash },
        { state: { [PUSHED_KEY]: true }, preventScrollReset: true },
      )
    },
    [navigate, pathname, search, hash],
  )

  const close = useCallback(() => {
    // One close per history entry: a double Escape or double click must not go back twice.
    if (closingKey.current === key) return
    closingKey.current = key
    if (pushed) {
      void navigate(-1)
    } else {
      void navigate(
        { pathname, search: toSearch(withoutOverlay(search)), hash },
        { replace: true, preventScrollReset: true },
      )
    }
  }, [navigate, key, pathname, search, hash, pushed])

  return { overlay, open, close }
}
