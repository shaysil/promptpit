import { useCallback, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { LIMITS, charCount } from '@shared/domain/limits.ts'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { ErrorKey } from '../validate'
import { Counter } from './Field'
import { ModelCombobox } from './ModelCombobox'
import { RepoField } from './RepoField'

interface FieldProps {
  value: string
  error?: ErrorKey
  onChange(value: string): void
  onBlur(): void
}

interface BlockProps extends FieldProps {
  label: string
  placeholder: string
  max: number
  tone: 'prompt' | 'output'
  dir: 'ltr' | 'auto'
  mono?: boolean
}

/**
 * A block-shaped textarea: the prompt block's look (`--brand-soft`, `--brand-line`) or the output block's (`--surface`).
 * A dark dialog is `--surface` too, so there the output field gets the inputs' border.
 */
export function BlockField({ label, placeholder, max, tone, dir, mono, value, error, onChange, onBlur }: BlockProps) {
  const { t } = useTranslation()
  const id = useId()
  const count = charCount(value)
  const messageId = `${id}-message`
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div
        className={cn(
          'min-w-0 rounded-panel px-3.5 pb-3 text-ink',
          tone === 'prompt' ? 'border border-brand-line bg-brand-soft' : 'bg-surface dark:border dark:border-line-strong',
        )}
      >
        <div className="flex h-11 items-center justify-between gap-3">
          <label htmlFor={id} className={cn('text-small font-semibold', tone === 'prompt' ? 'text-brand-text' : 'text-muted')}>
            {label}
          </label>
          {count >= max * 0.8 ? <Counter count={count} max={max} /> : null}
        </div>
        <Textarea
          id={id}
          dir={dir}
          value={value}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? messageId : undefined}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          className={cn(
            'max-h-[45dvh] min-h-28 overflow-y-auto border-0 bg-transparent p-0 text-ink aria-invalid:border-0',
            // 16 px like every input, so iOS does not zoom in.
            mono && 'font-mono text-body',
          )}
        />
      </div>
      {error ? (
        <p id={messageId} className="m-0 text-meta text-danger">
          {t(error, { max })}
        </p>
      ) : null}
    </div>
  )
}

interface PromptFieldsProps {
  field(name: string): string
  errors: Partial<Record<'prompt' | 'model' | 'output' | 'repo' | 'liveUrl', ErrorKey>>
  set(name: string, value: string): void
  touch(name: 'prompt' | 'model' | 'output' | 'repo' | 'liveUrl'): void
  /** An edit cannot change the repository (SPEC §6.4.4). */
  withRepo?: boolean
  onLiveDetected?(fullName: string | null): void
}

/**
 * The Prompt post's fields (SPEC §6.4.1): the prompt in the prompt block's look (always left to right, like the
 * post), the model, the output (`--surface`, Markdown), and an optional GitHub repository.
 */
export function PromptFields({ field, errors, set, touch, withRepo = true, onLiveDetected }: PromptFieldsProps) {
  const setLiveUrl = useCallback((value: string) => set('liveUrl', value), [set])
  const { t } = useTranslation()
  const bind = (name: 'prompt' | 'model' | 'output' | 'repo') => ({
    value: field(name),
    error: errors[name],
    onChange: (value: string) => set(name, value),
    onBlur: () => touch(name),
  })
  return (
    <div className="flex flex-col gap-4">
      <BlockField
        {...bind('prompt')}
        tone="prompt"
        dir="ltr"
        mono
        max={LIMITS.prompt}
        label={t('composer.prompt.label')}
        placeholder={t('composer.prompt.placeholder')}
      />
      <ModelCombobox {...bind('model')} />
      <BlockField
        {...bind('output')}
        tone="output"
        dir="auto"
        max={LIMITS.output}
        label={t('composer.prompt.output')}
        placeholder={t('composer.prompt.outputPlaceholder')}
      />
      {withRepo ? (
        <RepoField
          {...bind('repo')}
          withInput
          liveUrl={field('liveUrl')}
          liveError={errors.liveUrl}
          onLiveUrlChange={setLiveUrl}
          onLiveUrlBlur={() => touch('liveUrl')}
          onLiveDetected={onLiveDetected}
        />
      ) : null}
    </div>
  )
}
