import { useId, useRef, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { LIMITS, charCount } from '@shared/domain/limits.ts'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { ErrorKey } from '../validate'
import { Counter, Field } from './Field'
import { LanguageCombobox } from './LanguageCombobox'

/** What a Tab key puts in the code (MK-spec §1). */
export const TAB_TEXT = '  '

/**
 * Tab in the code box. A caret or a selection within one line is replaced by two spaces and the caret goes after them; a
 * selection over several lines indents each of its lines and stays selected. The browser's own text insertion is used
 * when there is one, so Undo still works; without it (an old browser, the tests) the text is set directly.
 */
function indent(area: HTMLTextAreaElement, set: (name: string, value: string) => void): void {
  const { value, selectionStart: start, selectionEnd: end } = area
  const lines = value.slice(start, end).includes('\n')
  const from = lines ? value.lastIndexOf('\n', start - 1) + 1 : start
  const text = lines
    ? value
        .slice(from, end)
        .split('\n')
        // A selection that ends at the start of a line does not indent that empty last line.
        .map((line, index, all) => (index === all.length - 1 && line === '' ? line : TAB_TEXT + line))
        .join('\n')
    : TAB_TEXT
  area.setSelectionRange(from, end)
  if (!(typeof document.execCommand === 'function' && document.execCommand('insertText', false, text))) {
    area.setRangeText(text, from, end, 'end')
    set('code', area.value)
  }
  if (lines) area.setSelectionRange(from, from + text.length)
}

type CodeFieldName = 'code' | 'language' | 'sourceUrl'

interface CodeFieldsProps {
  field(name: string): string
  errors: Partial<Record<CodeFieldName, ErrorKey>>
  set(name: string, value: string): void
  touch(name: CodeFieldName): void
}

/**
 * The Code post's fields (MK-spec §1): the code in a box that never wraps and always reads left to right, the language and
 * the source address. Tab puts two spaces at the caret (or in place of the selection); Escape, then Tab, moves on to the next field;
 * so does Shift+Tab, which is never taken.
 */
export function CodeFields({ field, errors, set, touch }: CodeFieldsProps) {
  const { t } = useTranslation()
  const id = useId()
  const hintId = `${id}-hint`
  const messageId = `${id}-message`
  // Escape was pressed: the next Tab leaves the box instead of adding spaces, until another key is pressed.
  const released = useRef(false)
  const code = field('code')
  const count = charCount(code)
  const error = errors.code

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Tab') {
      if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || released.current) return
      event.preventDefault()
      indent(event.currentTarget, set)
      return
    }
    if (event.key === 'Escape' && !released.current) {
      // The first Escape only frees the Tab key: it must not also close the dialog around the form.
      released.current = true
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (event.key !== 'Shift' && event.key !== 'Escape') released.current = false
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="min-w-0 rounded-panel bg-surface px-3.5 pb-3 text-ink dark:border dark:border-line-strong">
          <div className="flex h-11 items-center justify-between gap-3">
            <label htmlFor={id} className="text-small font-semibold text-muted">
              {t('composer.code.label')}
            </label>
            {count >= LIMITS.code * 0.8 ? <Counter count={count} max={LIMITS.code} /> : null}
          </div>
          <Textarea
            id={id}
            dir="ltr"
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            value={code}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${hintId} ${messageId}` : hintId}
            onChange={(event) => set('code', event.target.value)}
            onKeyDown={onKeyDown}
            onBlur={() => {
              released.current = false
              touch('code')
            }}
            className="max-h-[45dvh] min-h-40 overflow-auto border-0 bg-transparent p-0 font-mono text-body whitespace-pre text-ink aria-invalid:border-0"
          />
        </div>
        <p id={hintId} className="m-0 text-meta text-muted">
          {t('composer.code.hint')}
        </p>
        {error ? (
          <p id={messageId} className="m-0 text-meta text-danger">
            {t(error, { max: LIMITS.code })}
          </p>
        ) : null}
      </div>
      <LanguageCombobox value={field('language')} error={errors.language} onChange={(value) => set('language', value)} onBlur={() => touch('language')} />
      <Field label={t('composer.code.source')} error={errors.sourceUrl ? t(errors.sourceUrl) : undefined}>
        {(props) => (
          <Input
            {...props}
            type="url"
            inputMode="url"
            dir="ltr"
            autoComplete="off"
            value={field('sourceUrl')}
            placeholder="https://github.com/owner/name"
            onChange={(event) => set('sourceUrl', event.target.value)}
            onBlur={() => touch('sourceUrl')}
          />
        )}
      </Field>
    </div>
  )
}
