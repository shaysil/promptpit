import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import type { ErrorKey } from '../validate'
import { Field } from './Field'
import { LinkPreviewBox } from './LinkPreviewBox'

interface LinkFieldProps {
  value: string
  error?: ErrorKey
  onChange(value: string): void
  onBlur(): void
  /** Shows the card or player the address becomes (the composer). Editing a post shows none: the server reads the new address itself. */
  preview?: boolean
}

/** One web address (http or https), with the card or player it will become. */
export function LinkField({ value, error, onChange, onBlur, preview }: LinkFieldProps) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3">
      <Field label={t('composer.link.label')} error={error ? t(error) : undefined}>
        {(props) => (
          <Input
            {...props}
            type="url"
            inputMode="url"
            dir="ltr"
            autoComplete="off"
            value={value}
            placeholder="https://"
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
          />
        )}
      </Field>
      {preview ? <LinkPreviewBox value={value} /> : null}
    </div>
  )
}
