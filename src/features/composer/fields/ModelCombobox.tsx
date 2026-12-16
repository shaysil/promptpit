import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { LIMITS } from '@shared/domain/limits.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Input } from '@/components/ui/input'
import { useUsedModels } from '@/data/screen-hooks'
import { MODEL_SUGGESTIONS } from '@/config/models'
import { cn } from '@/lib/utils'
import { useUiDir } from '@/lib/useUiDir'
import type { ErrorKey } from '../validate'
import { Field } from './Field'

interface ModelComboboxProps {
  value: string
  error?: ErrorKey
  onChange(value: string): void
  onBlur(): void
}

/** The suggestions followed by the models posts already use, each once (compared without letter case). */
export function mergeModels(used: readonly string[]): string[] {
  const seen = new Set<string>()
  return [...MODEL_SUGGESTIONS, ...used].filter((model) => {
    const key = model.trim().toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * A text input that suggests models (SPEC §6.4.1): the list in `src/config/models.ts` and the models already used.
 * Anything can be typed, up to 60 characters. The list opens under the field and is part of the form's flow.
 */
export function ModelCombobox(props: ModelComboboxProps) {
  return <ModelInput {...props} used={useUsedModels()} />
}

/** The combobox for a given list of already-used models (the data hook stays in `ModelCombobox`, so the gallery can show this). */
export function ModelInput({ value, error, onChange, onBlur, used }: ModelComboboxProps & { used: readonly string[] }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const typed = value.trim().toLowerCase()
  const options = useMemo(
    () => mergeModels(used).filter((model) => model.toLowerCase().includes(typed) && model.toLowerCase() !== typed),
    [used, typed],
  )
  const showing = open && options.length > 0
  const optionId = (index: number) => `${listId}-${index}`

  function choose(model: string) {
    onChange(model)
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
    } else if (event.key === 'Enter' && showing && active >= 0) {
      event.preventDefault() // chooses the suggestion, does not send the form
      choose(options[active]!)
    } else if (event.key === 'Escape' && showing) {
      event.preventDefault()
      event.stopPropagation() // closes the list, not the dialog behind it (the dialog listens on its own React tree too)
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <Field label={t('composer.prompt.model')} error={error ? t(error, { max: LIMITS.model }) : undefined}>
      {(props) => (
        <>
          <Input
            {...props}
            role="combobox"
            aria-expanded={showing}
            aria-controls={showing ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={showing && active >= 0 ? optionId(active) : undefined}
            dir="auto"
            autoComplete="off"
            value={value}
            placeholder={t('composer.prompt.modelPlaceholder')}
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
            <ul
              id={listId}
              role="listbox"
              aria-label={t('composer.prompt.modelOptions')}
              className="m-0 flex list-none flex-col overflow-hidden rounded-panel border border-line bg-bg p-1"
            >
              {options.map((model, index) => (
                <li
                  key={model}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  // The mouse must not blur the input before the click is read.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(model)}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center rounded-panel px-3 text-body text-ink hover:bg-surface',
                    index === active && 'bg-surface',
                  )}
                >
                  <bdi dir={textDirection(model, uiDir)}>{model}</bdi>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </Field>
  )
}
