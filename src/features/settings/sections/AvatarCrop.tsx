// The avatar crop overlay (IM-spec §2, `?view=avatar`): the picked photo fills a circle; drag it, zoom with the slider, move
// it with the arrow keys (8 px of the preview each) and zoom with + and - (0.1 each). "Use photo" cuts the 256 x 256 WebP on
// the device, uploads it and sets it as the avatar. Each step maps its failure to copy by reason or code, never by server text.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { LoaderCircleIcon } from 'lucide-react'
import type { OverlayState } from '@/app/overlay'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useCurrentUser, useData } from '@/data'
import { imageFailure, type ImageFailure } from '@/features/composer/image-failure'
import { clampCrop } from '@/lib/image/crop'
import type { CropBox } from '@/lib/image/types'
import { toast } from '@/lib/toast'
import { useReducedMotion } from '@/lib/useReducedMotion'
import { getPendingAvatar, setPendingAvatar } from '../avatar-pick'

/** The circle's diameter in CSS px; the preview scale is this over the crop's side. */
const VIEW = 240
/** One arrow press moves the photo this far in the preview. */
const KEY_STEP = 8
const ZOOM_STEP = 0.1
const ZOOM_MIN = 1
const ZOOM_MAX = 4

const roundZoom = (zoom: number) => Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)) * 10) / 10

type Size = { w: number; h: number }
type Pose = { zoom: number; box: CropBox }

/** The crop at `zoom` that keeps the middle of `box`, inside the image. */
function zoomedPose(pose: Pose, zoom: number, { w, h }: Size): Pose {
  const size = Math.max(1, Math.floor(Math.min(w, h) / zoom))
  const cx = pose.box.x + pose.box.size / 2
  const cy = pose.box.y + pose.box.size / 2
  return { zoom, box: clampCrop({ x: cx - size / 2, y: cy - size / 2, size }, w, h, zoom) }
}

/** The pose that shows the whole short side, in the middle. */
function firstPose({ w, h }: Size): Pose {
  const size = Math.min(w, h)
  return { zoom: 1, box: clampCrop({ x: (w - size) / 2, y: (h - size) / 2, size }, w, h, 1) }
}

export function AvatarCrop({ onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  const { media, users } = useData()
  const me = useCurrentUser()
  const [file] = useState(getPendingAvatar)
  const [size, setSize] = useState<Size>()
  const [pose, setPose] = useState<Pose>()
  const [broken, setBroken] = useState(false)
  const [working, setWorking] = useState(false)
  /** The upload is done and the profile is being set: it cannot be stopped any more, so the overlay stays until it ends. */
  const [setting, setSetting] = useState(false)
  const [failure, setFailure] = useState<ImageFailure>()
  const hintId = useId()
  /** Where the drag began: the pointer and the crop then, so each move is the whole distance from there (no drift). */
  const drag = useRef<{ x: number; y: number; box: CropBox; zoom: number } | null>(null)
  const area = useRef<HTMLDivElement>(null)
  const controller = useRef<AbortController | null>(null)
  const mounted = useRef(true)

  // No photo (the page was reloaded on this overlay): nothing to crop.
  useEffect(() => {
    if (!file) onClose()
  }, [file, onClose])

  // An object URL is an external resource: made when the file is set, let go in the cleanup. Made in render instead, StrictMode's
  // simulated unmount would revoke the URL the second mount still shows. `setUrl` runs once per file and `file` never changes
  // (it is state with no setter), so this cannot loop.
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') return
    const objectUrl = URL.createObjectURL(file)
    // oxlint-disable-next-line react/set-state-in-effect
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])

  // Under reduced motion an animated GIF shows its first frame (WCAG 2.2.2): the loaded image is drawn to a canvas once and the
  // still replaces it. Until it is ready, or when it cannot be drawn, nothing moves: the picture waits hidden, then shows.
  const reduced = useReducedMotion()
  const freezing = reduced && file?.type === 'image/gif'
  const [still, setStill] = useState<string>()
  const [stillFailed, setStillFailed] = useState(false)
  useEffect(() => {
    if (!still) return
    return () => URL.revokeObjectURL(still)
  }, [still])
  const freeze = (image: HTMLImageElement) => {
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) return setStillFailed(true)
    context.drawImage(image, 0, 0)
    canvas.toBlob((blob) => {
      if (!blob || !mounted.current) return setStillFailed(true)
      setStill(URL.createObjectURL(blob))
    }, 'image/png')
  }

  // Leaving stops an upload on its way (it discards its own row) and lets go of the picked file.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      controller.current?.abort()
      setPendingAvatar(null)
    }
  }, [])

  // The crop area takes the focus once, when the photo is shown, so the arrow and zoom keys work at once.
  const ready = !!pose && !!size
  useEffect(() => {
    if (ready) area.current?.focus()
  }, [ready])

  /** The photo follows the pointer, so the crop moves the other way. `from` is the crop the move starts from. */
  const moveFrom = (from: CropBox, dx: number, dy: number) => {
    if (!size) return
    const scale = VIEW / from.size
    setPose((p) => (p ? { ...p, box: clampCrop({ ...from, x: from.x - dx / scale, y: from.y - dy / scale }, size.w, size.h, p.zoom) } : p))
  }
  const nudge = (dx: number, dy: number) => {
    if (!size) return
    setPose((p) => {
      if (!p) return p
      const scale = VIEW / p.box.size
      return { ...p, box: clampCrop({ ...p.box, x: p.box.x - dx / scale, y: p.box.y - dy / scale }, size.w, size.h, p.zoom) }
    })
  }
  const zoomBy = (change: (zoom: number) => number) => {
    if (!size) return
    setPose((p) => (p ? zoomedPose(p, roundZoom(change(p.zoom)), size) : p))
  }
  const scale = pose ? VIEW / pose.box.size : 1

  const onKeyDown = (event: KeyboardEvent) => {
    if (working) return
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, -KEY_STEP],
      ArrowDown: [0, KEY_STEP],
    }
    const step = arrows[event.key]
    if (step) nudge(step[0], step[1])
    else if (event.key === '+' || event.key === '=') zoomBy((zoom) => zoom + ZOOM_STEP)
    else if (event.key === '-' || event.key === '_') zoomBy((zoom) => zoom - ZOOM_STEP)
    else return
    event.preventDefault()
  }
  const onPointerDown = (event: PointerEvent) => {
    if (working || !pose) return
    drag.current = { x: event.clientX, y: event.clientY, box: pose.box, zoom: pose.zoom }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent) => {
    const start = drag.current
    if (!start) return
    moveFrom(start.box, event.clientX - start.x, event.clientY - start.y)
  }
  const endDrag = () => {
    drag.current = null
  }

  async function save() {
    if (!file || !pose || !me || working) return
    setWorking(true)
    setFailure(undefined)
    const run = new AbortController()
    controller.current = run
    let mediaId: string | undefined
    try {
      const image = await media.process(file, 'avatar', pose.box)
      if (run.signal.aborted) return
      const stored = await media.upload(image, 'avatar', () => undefined, run.signal)
      mediaId = stored.id
      if (run.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      setSetting(true)
      await users.update(me.id, { avatarMediaId: stored.id })
      toast.success(t('settings.photo.updated'))
      if (mounted.current) onClose()
    } catch (error) {
      // The upload is on the server but not on the profile: take it back, so a retry starts clean.
      if (mediaId) void media.remove(mediaId).catch(() => undefined)
      if (!run.signal.aborted && mounted.current) setFailure(imageFailure(error))
    } finally {
      if (mounted.current) {
        setSetting(false)
        setWorking(false)
      }
    }
  }

  const statusText = working ? t('settings.photo.crop.saving') : !url || (!ready && !broken) ? t('settings.photo.crop.loading') : undefined

  return (
    <Dialog open onOpenChange={(open) => !open && !setting && onClose()}>
      <DialogContent showCloseButton={false} aria-busy={working || undefined} className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{t('settings.photo.crop.title')}</DialogTitle>
          <DialogDescription id={hintId}>{t('settings.photo.crop.hint')}</DialogDescription>
        </DialogHeader>

        {/* The photo is picture, not text: it never mirrors, whatever the language. */}
        <div
          dir="ltr"
          role="group"
          tabIndex={ready && !working ? 0 : -1}
          aria-label={t('settings.photo.crop.area')}
          aria-describedby={hintId}
          ref={area}
          data-slot="avatar-crop-area"
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="relative mx-auto size-60 shrink-0 touch-none overflow-hidden rounded-pill border border-line-strong bg-surface outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {url && !broken ? (
            <img
              src={still ?? url}
              alt=""
              draggable={false}
              onLoad={(event) => {
                // The still is the same picture: only the first load sets the crop (and starts the freeze).
                if (still) return
                const { naturalWidth: w, naturalHeight: h } = event.currentTarget
                if (w < 1 || h < 1) return setBroken(true)
                setSize({ w, h })
                setPose(firstPose({ w, h }))
                if (freezing) freeze(event.currentTarget)
              }}
              onError={() => setBroken(true)}
              className="absolute start-0 top-0 max-w-none origin-top-left select-none"
              style={
                pose && size && !(freezing && !still && !stillFailed)
                  ? { width: size.w * scale, height: size.h * scale, transform: `translate(${-pose.box.x * scale}px, ${-pose.box.y * scale}px)` }
                  : { visibility: 'hidden' }
              }
            />
          ) : null}
        </div>

        <div role="status" className="min-h-5 text-center text-meta text-muted">
          {statusText}
        </div>
        {broken ? (
          <p role="alert" className="text-meta text-danger">
            {t('composer.images.fail.unsupported')}
          </p>
        ) : null}
        {failure ? (
          <p role="alert" className="text-meta text-danger">
            {t(failure.key)}
          </p>
        ) : null}

        <label className="flex items-center gap-3 text-label">
          <span className="shrink-0">{t('settings.photo.crop.zoom')}</span>
          <input
            type="range"
            min={ZOOM_MIN}
            max={ZOOM_MAX}
            step={ZOOM_STEP}
            value={pose?.zoom ?? ZOOM_MIN}
            disabled={!ready || working}
            aria-valuetext={t('settings.photo.crop.zoomValue', { percent: Math.round((pose?.zoom ?? 1) * 100) })}
            onChange={(event) => { const value = Number(event.currentTarget.value); zoomBy(() => value) }}
            className="h-11 min-w-0 flex-1 accent-brand-mark disabled:opacity-50"
          />
        </label>

        <DialogFooter>
          <Button
            variant="secondary"
            disabled={setting}
            focusableWhenDisabled
            onClick={onClose}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => void save()}
            disabled={!ready || !me || working || (!!failure && !failure.retry)}
            focusableWhenDisabled
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {working ? <LoaderCircleIcon aria-hidden className="animate-spin motion-reduce:animate-none" /> : null}
            {t('settings.photo.crop.use')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
