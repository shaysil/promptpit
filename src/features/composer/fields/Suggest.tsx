import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { Field } from './Field'

interface SuggestProps {
  label: string
  placeholder?: string
  /** The accessible name of the list of suggestions. */
  listLabel: string
  value: string
  options: readonly string[]
  error?: string
  hint?: string
  aside?: ReactNode
  /** Typing changes the text. */
  onChange(value: string): void
  /** A suggestion was chosen. */
  onPick(option: string): void
  /** Enter with no suggestion highlighted, and a comma (when `commit` is set). */
  onCommit?(): void
  onBlur(): void
  /** Text before the field (chips). */
  before?: ReactNode
  disabled?: boolean
}

/**
 * A text input with a list of suggestions under it (the Model field's pattern, SPEC §6.4.1): Arrow keys move through the list,
 * Enter picks, Escape closes the list and nothing else. Used for the code language and the listing tags.
 */
export function Suggest({ label, placeholder, listLabel, value, options, error, hint, aside, onChange, onPick, onCommit, onBlur, before, disabled }: SuggestProps) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const showing = open && options.length > 0
  const optionId = (index: number) => `${listId}-${index}`

  function pick(option: string) {
    onPick(option)
    setOpen(false)
    setActive(-1)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return
      event.preventDefault()
      setOpen(true)
      const down = event.key === 'ArrowDown'
      setActive((current) => (down ? (current + 1) % options.length : current <= 0 ? options.length - 1 : current - 1))
    } else if (event.key === 'Enter') {
      if (showing && active >= 0) {
        event.preventDefault() // picks the suggestion, does not send the form
        pick(options[active]!)
      } else if (onCommit) {
        event.preventDefault()
        onCommit()
      }
    } else if (event.key === ',' && onCommit) {
      event.preventDefault()
      onCommit()
    } else if (event.key === 'Escape' && showing) {
      event.preventDefault()
      event.stopPropagation() // closes the list, not the dialog behind it
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <Field label={label} error={error} hint={hint} aside={aside}>
      {(props) => (
        <>
          {before}
          <Input
            {...props}
            role="combobox"
            aria-expanded={showing}
            aria-controls={showing ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={showing && active >= 0 ? optionId(active) : undefined}
            dir="auto"
            autoComplete="off"
            disabled={disabled}
            value={value}
            placeholder={placeholder}
            onChange={(event) => {
              onChange(event.target.value)
              setOpen(true)
              setActive(-1)
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              setOpen(false)
              onBlur()
            }}
            onKeyDown={onKeyDown}
          />
          {showing ? (
            <ul id={listId} role="listbox" aria-label={listLabel} className="m-0 flex list-none flex-col overflow-hidden rounded-panel border border-line bg-bg p-1">
              {options.map((option, index) => (
                <li
                  key={option}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  // The mouse must not blur the input before the click is read.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(option)}
                  className={cn('flex min-h-11 cursor-pointer items-center rounded-panel px-3 text-body text-ink hover:bg-surface', index === active && 'bg-surface')}
                >
                  <bdi dir="auto">{option}</bdi>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </Field>
  )
}
