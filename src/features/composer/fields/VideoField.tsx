import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { VideoEmbed } from '@/features/post-card/VideoEmbed'
import { parseVideoUrl } from '@/lib/urls'
import type { ErrorKey } from '../validate'
import { Field } from './Field'

interface VideoFieldProps {
  value: string
  error?: ErrorKey
  onChange(value: string): void
  onBlur(): void
}

/** One YouTube or Vimeo link, with the player it will become (nothing loads from the provider until play). */
export function VideoField({ value, error, onChange, onBlur }: VideoFieldProps) {
  const { t } = useTranslation()
  const video = parseVideoUrl(value.trim())
  return (
    <div className="flex flex-col gap-3">
      <Field label={t('composer.video.label')} error={error ? t(error) : undefined}>
        {(props) => (
          <Input
            {...props}
            type="url"
            inputMode="url"
            dir="ltr"
            autoComplete="off"
            value={value}
            placeholder="https://www.youtube.com/watch?v=..."
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
          />
        )}
      </Field>
      {video ? <VideoEmbed key={`${video.source}:${video.id}`} {...video} /> : null}
    </div>
  )
}
