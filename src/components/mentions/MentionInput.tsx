// A text field where people can be mentioned (IM-spec §4): a native `<textarea dir="auto">` with a mirrored, aria-hidden layer
// behind it that highlights each mention, and an ARIA combobox people picker. `value` and `onChange` use the STORED form
// (`<@USER_ID>` tokens); the field shows `@handle`. Used by the caption and comment fields.
import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type Ref } from 'react'
import { charCount } from '@shared/domain/limits.ts'
import { Textarea } from '@/components/ui/textarea'
import type { User } from '@/data'
import { cn } from '@/lib/utils'
import { MentionPicker, optionId } from './MentionPicker'
import { useMentionState } from './useMentionState'

export interface MentionInputProps extends Omit<ComponentProps<'textarea'>, 'value' | 'onChange' | 'dir' | 'maxLength' | 'ref'> {
  /** The stored text. */
  value: string
  onChange(stored: string): void
  /** Characters allowed, counted as shown (`@handle`, not the token). The field is marked invalid past it; typing is never cut off. */
  maxLength?: number
  /** Who the picker offers. Everyone in the cohort when not given (a members-only picker passes the members). */
  candidates?: readonly User[]
  /** The classes of the box that holds the field and the picker (its place in a row or column). `className` is for the textarea. */
  wrapperClassName?: string
  ref?: Ref<HTMLTextAreaElement>
}

/** The picker opens above the field when less than this is free below it (the room a phone keyboard leaves is measured by the visual viewport). */
const ROOM_BELOW = 260

function setRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === 'function') ref(node)
  else if (ref) ref.current = node
}

export function MentionInput({
  value,
  onChange,
  maxLength,
  candidates,
  wrapperClassName,
  className,
  ref,
  onKeyDown,
  onFocus,
  onBlur,
  onSelect,
  onKeyUp,
  onClick,
  onScroll,
  onCompositionStart,
  onCompositionEnd,
  'aria-invalid': ariaInvalid,
  ...props
}: MentionInputProps) {
  const listId = useId()
  const field = useRef<HTMLTextAreaElement | null>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const state = useMentionState({ value, onChange, field, candidates })
  const [placement, setPlacement] = useState<'above' | 'below'>('below')

  // Decided as the picker opens, from where the field is on the screen.
  const open = state.open
  useLayoutEffect(() => {
    const el = field.current
    if (!open || !el) return
    const viewport = window.visualViewport?.height ?? window.innerHeight
    setPlacement(viewport - el.getBoundingClientRect().bottom < ROOM_BELOW ? 'above' : 'below')
  }, [open])

  const tooLong = maxLength !== undefined && charCount(state.text) > maxLength
  const active = state.options[state.activeIndex]

  // Text around each mention, and the mention itself in a mark: transparent text, so only the highlight shows from behind the field.
  const parts: (string | { key: number; text: string })[] = []
  let at = 0
  for (const r of [...state.ranges].sort((a, b) => a.start - b.start)) {
    if (r.start > at) parts.push(state.text.slice(at, r.start))
    parts.push({ key: r.start, text: state.text.slice(r.start, r.end) })
    at = r.end
  }
  parts.push(state.text.slice(at))

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (state.onKey(event)) return
    onKeyDown?.(event)
  }

  return (
    <div className={cn('relative isolate min-w-0 rounded-panel bg-bg', wrapperClassName)}>
      {/* The same box, wrapping and direction as the field, so each mark sits exactly under its `@handle`. */}
      <div
        ref={mirror}
        aria-hidden
        dir="auto"
        data-slot="mention-mirror"
        className="pointer-events-none absolute inset-0 -z-10 overflow-y-auto rounded-panel border border-transparent px-3 py-2.5 text-base break-words whitespace-pre-wrap text-transparent [scrollbar-color:transparent_transparent]"
      >
        {parts.map((part, index) =>
          typeof part === 'string' ? (
            part
          ) : (
            <mark key={`${part.key}-${index}`} className="rounded-none bg-brand-soft text-transparent outline outline-1 outline-brand-line">
              {part.text}
            </mark>
          ),
        )}
        {'​'}
      </div>
      <Textarea
        {...props}
        ref={(node) => {
          field.current = node
          setRef(ref, node)
        }}
        dir="auto"
        value={state.text}
        role="combobox"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active ? optionId(listId, state.activeIndex) : undefined}
        aria-invalid={ariaInvalid ?? (tooLong || undefined)}
        // Transparent, so the marks behind it show; the box (background) is the wrapper's.
        className={cn('relative bg-transparent', className)}
        onChange={state.onInput}
        onKeyDown={keyDown}
        onScroll={(event) => {
          if (mirror.current) mirror.current.scrollTop = event.currentTarget.scrollTop
          onScroll?.(event)
        }}
        onSelect={(event) => {
          state.handlers.onSelect(event)
          onSelect?.(event)
        }}
        onKeyUp={(event) => {
          state.handlers.onKeyUp(event)
          onKeyUp?.(event)
        }}
        onClick={(event) => {
          state.handlers.onClick(event)
          onClick?.(event)
        }}
        onFocus={(event) => {
          state.handlers.onFocus(event)
          onFocus?.(event)
        }}
        onBlur={(event) => {
          state.handlers.onBlur()
          onBlur?.(event)
        }}
        onCompositionStart={(event) => {
          state.handlers.onCompositionStart()
          onCompositionStart?.(event)
        }}
        onCompositionEnd={(event) => {
          state.handlers.onCompositionEnd(event)
          onCompositionEnd?.(event)
        }}
      />
      {open ? (
        <MentionPicker
          id={listId}
          people={state.options}
          activeIndex={state.activeIndex}
          placement={placement}
          limitHint={state.limitHint}
          onPick={state.pick}
          onHover={state.setActive}
        />
      ) : null}
    </div>
  )
}
