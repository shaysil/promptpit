import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import type { LinkPreview } from '@/data'
import type { ErrorKey } from '../validate'
import { Field } from './Field'
import { LinkPreviewBox } from './LinkPreviewBox'

interface LinkFieldProps {
  value: string
  error?: ErrorKey
  onChange(value: string): void
  onBlur(): void
  /** Called with the preview the server read for the address (SPEC §6.6), or null. Without it (editing a post) no preview is shown: an edited address drops the stored one. */
  onPreview?(preview: LinkPreview | null): void
}

/** One web address (http or https), with the card or player it will become. */
export function LinkField({ value, error, onChange, onBlur, onPreview }: LinkFieldProps) {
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
      {onPreview ? <LinkPreviewBox value={value} onPreview={onPreview} /> : null}
    </div>
  )
}
