// A text field where people can be mentioned (IM-spec §4): a native `<textarea dir="auto">` with a mirrored, aria-hidden layer
// behind it that highlights each mention, and an ARIA combobox people picker. `value` and `onChange` use the STORED form
// (`<@USER_ID>` tokens); the field shows `@handle`. Used by the caption and comment fields.
import { useCallback, useId, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { MAX_MENTIONS, displayLength } from '@shared/rules/mentions.ts'
import { Textarea } from '@/components/ui/textarea'
import type { User } from '@/data'
import { cn } from '@/lib/utils'
import { MentionPicker, optionId, pickerFits, pickerMaxHeight } from './MentionPicker'
import { useHandleOf } from './mention-people'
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
  const { t } = useTranslation()
  const listId = useId()
  const handleOf = useHandleOf()
  const field = useRef<HTMLTextAreaElement | null>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const state = useMentionState({ value, onChange, field, candidates })
  const [placement, setPlacement] = useState<'above' | 'below'>('below')
  const [maxHeight, setMaxHeight] = useState(pickerMaxHeight(window.innerHeight))
  // One ref function for the life of the component (and of the caller's ref): a new one each render would run the caller's ref
  // again on every keystroke (a focus-at-the-end ref would drag the caret to the end).
  const setField = useCallback(
    (node: HTMLTextAreaElement | null) => {
      field.current = node
      setRef(ref, node)
    },
    [ref],
  )

  // Decided as the picker opens or changes its rows: does the list fit in what the screen shows below the field? The visible
  // part is the visual viewport (a phone keyboard shrinks it, and it can be scrolled away from the layout viewport).
  const open = state.open
  const rows = state.options.length
  const hinted = state.limitHint
  useLayoutEffect(() => {
    const el = field.current
    if (!open || !el) return
    const viewport = window.visualViewport
    const height = viewport?.height ?? window.innerHeight
    const bottom = (viewport?.offsetTop ?? 0) + height
    const max = pickerMaxHeight(height)
    setMaxHeight(max)
    setPlacement(pickerFits(rows, max, hinted, bottom - el.getBoundingClientRect().bottom) ? 'below' : 'above')
  }, [open, rows, hinted])

  // The same length as the counter: a mention as its `@handle` (the shortest handle while the people are not known).
  const tooLong = maxLength !== undefined && displayLength(value, handleOf) > maxLength
  const invalid = (ariaInvalid ?? (tooLong || undefined)) === true || ariaInvalid === 'true'
  const active = state.options[state.activeIndex]

  // Text around each mention, and the mention itself in a mark: transparent text, so only the highlight shows from behind the field.
  const parts: (string | { key: number; text: string; known: boolean })[] = []
  let at = 0
  for (const r of [...state.ranges].sort((a, b) => a.start - b.start)) {
    if (r.start > at) parts.push(state.text.slice(at, r.start))
    parts.push({ key: r.start, text: state.text.slice(r.start, r.end), known: state.known(r.userId) })
    at = r.end
  }
  parts.push(state.text.slice(at))

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (state.onKey(event)) return
    onKeyDown?.(event)
  }

  return (
    <div className={cn('relative isolate min-w-0 rounded-panel bg-bg', open && 'z-20', wrapperClassName)}>
      {/* The same box, wrapping and direction as the field, so each mark sits exactly under its `@handle`. */}
      <div
        ref={mirror}
        aria-hidden
        dir="auto"
        data-slot="mention-mirror"
        className={cn(
          'pointer-events-none absolute inset-0 -z-10 overflow-y-auto rounded-panel border-transparent px-3 py-2.5 text-base break-words whitespace-pre-wrap text-transparent [scrollbar-color:transparent_transparent]',
          // The field's invalid border is thicker: the same here, so the text and the marks sit alike.
          invalid ? 'border-[1.5px]' : 'border',
        )}
      >
        {parts.map((part, index) =>
          typeof part === 'string' || !part.known ? (
            typeof part === 'string' ? part : part.text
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
        ref={setField}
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
      {/* Always mounted, so a screen reader hears the text appear. */}
      <p role="status" className="sr-only">
        {state.limitHint ? t('mentions.limit', { max: MAX_MENTIONS }) : null}
      </p>
      {open ? (
        <MentionPicker
          id={listId}
          people={state.options}
          activeIndex={state.activeIndex}
          placement={placement}
          maxHeight={maxHeight}
          atLimit={state.atLimit}
          limitHint={state.limitHint}
          onPick={state.pick}
          onHover={state.setActive}
        />
      ) : null}
    </div>
  )
}
