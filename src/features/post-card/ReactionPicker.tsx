// The reaction picker (UX-spec §8.4): loaded on the first hold, hover or key on Like, not with the feed (SPEC §10.2).
import { useRef, type KeyboardEvent, type RefObject } from 'react'
import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { useTranslation } from 'react-i18next'
import { REACTIONS, type Reaction } from '@shared/rules/reactions.ts'
import { cn } from '@/lib/utils'
import { ReactionGlyph } from './ReactionGlyph'
import type { OpenHow } from './useReactionTrigger'

interface ReactionPickerProps {
  open: boolean
  how: OpenHow | undefined
  /** The Like button: the picker stands above it, at its inline-start edge. */
  anchor: RefObject<HTMLElement | null>
  /** The person's reaction now. */
  current: Reaction | null
  onChoose(reaction: Reaction, byKeyboard: boolean): void
  /** `refocus`: the focus goes back to Like (Escape, Tab). */
  onClose(refocus: boolean): void
  popupProps: { onPointerEnter(): void; onPointerLeave(): void }
}

/** Left and Right move by what the person sees: in Hebrew the first reaction stands at the right. */
const isRtl = (element: Element) => element.closest('[dir]')?.getAttribute('dir') === 'rtl'

export default function ReactionPicker({ open, how, anchor, current, onChoose, onClose, popupProps }: ReactionPickerProps) {
  const { t } = useTranslation()
  const items = useRef<Array<HTMLButtonElement | null>>([])
  const start = Math.max(0, REACTIONS.indexOf(current ?? 'like'))

  function focusAt(index: number) {
    items.current[(index + REACTIONS.length) % REACTIONS.length]?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const at = items.current.findIndex((el) => el === document.activeElement)
    const step = isRtl(event.currentTarget) ? -1 : 1
    switch (event.key) {
      case 'ArrowRight':
        focusAt(at + step)
        break
      case 'ArrowLeft':
        focusAt(at - step)
        break
      case 'Home':
        focusAt(0)
        break
      case 'End':
        focusAt(REACTIONS.length - 1)
        break
      case 'Tab':
        onClose(true)
        break
      default:
        return
    }
    event.preventDefault()
  }

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next, details) => {
        if (next) return
        // The press that opened the picker ends on Like; that is not a tap outside.
        const target = details.event?.target
        if (details.reason === 'outside-press' && target instanceof Node && anchor.current?.contains(target)) return
        onClose(details.reason === 'escape-key')
      }}
    >
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner anchor={anchor} side="top" align="start" sideOffset={8} collisionPadding={8} className="isolate z-50">
          <PopoverPrimitive.Popup
            role="menu"
            aria-label={t('reactions.pickerLabel')}
            aria-orientation="horizontal"
            data-slot="reaction-picker"
            initialFocus={how === 'keyboard' ? () => items.current[start] : false}
            finalFocus={false}
            onKeyDown={onKeyDown}
            {...popupProps}
            className={cn(
              'flex origin-(--transform-origin) gap-0 rounded-pill border border-line bg-card p-2 text-ink shadow-dialog outline-none duration-100',
              'data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
              'motion-reduce:data-open:zoom-in-100 motion-reduce:data-closed:zoom-out-100',
            )}
          >
            {REACTIONS.map((reaction, index) => {
              const checked = reaction === current
              const name = t(`reactions.name.${reaction}`)
              return (
                <button
                  key={reaction}
                  ref={(el) => {
                    items.current[index] = el
                  }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={checked}
                  aria-label={name}
                  data-reaction={reaction}
                  tabIndex={index === start ? 0 : -1}
                  onClick={(event) => onChoose(reaction, event.detail === 0)}
                  className={cn(
                    'group/reaction relative flex size-11 shrink-0 items-center justify-center rounded-pill text-ink outline-none select-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring',
                    checked && 'bg-brand-soft ring-1 ring-brand-line',
                    reaction === 'like' && 'text-brand-text',
                  )}
                >
                  <ReactionGlyph reaction={reaction} size={reaction === 'like' ? 24 : 28} />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute bottom-full mb-2 hidden rounded-panel border border-line bg-bg px-2 py-1 text-meta whitespace-nowrap text-ink group-hover/reaction:block group-focus-visible/reaction:block"
                  >
                    {name}
                  </span>
                </button>
              )
            })}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
