import type { Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { avatarSources } from '@shared/rules/avatar.ts'
import { LIMITS } from '@shared/domain/limits.ts'
import { displayLength } from '@shared/rules/mentions.ts'
import { Avatar } from '@/components/Avatar'
import { MentionInput } from '@/components/mentions/MentionInput'
import { useHandleOf } from '@/components/mentions/useMentionState'
import { useCurrentUser, type PostType } from '@/data'
import type { ErrorKey } from '../validate'
import { Counter, Field } from './Field'

/** The counter shows from here (the limit is LIMITS.caption). */
const COUNTER_FROM = 4000

interface CaptionFieldProps {
  type: PostType
  value: string
  error?: ErrorKey
  onChange(value: string): void
  onBlur(): void
  fieldRef?: Ref<HTMLTextAreaElement>
}

/**
 * The caption, beside the author's avatar. Required for a text post, optional for the others. Anyone in the cohort can be
 * mentioned (IM-spec §4): `value` is the stored text with `<@ID>` tokens, and the counter counts each as its `@handle`.
 */
export function CaptionField({ type, value, error, onChange, onBlur, fieldRef }: CaptionFieldProps) {
  const { t } = useTranslation()
  const me = useCurrentUser()
  const length = displayLength(value, useHandleOf())
  return (
    <div className="flex items-start gap-3">
      <Avatar name={me?.displayName ?? ''} handle={me?.handle ?? 'me'} {...(me && avatarSources(me))} size={38} decorative className="mt-7" />
      <Field
        className="flex-1"
        label={type === 'text' ? t('composer.caption.text') : t('composer.caption.optional')}
        error={error ? t(error, { max: LIMITS.caption }) : undefined}
        aside={length >= COUNTER_FROM ? <Counter count={length} max={LIMITS.caption} /> : undefined}
      >
        {(props) => (
          <MentionInput
            {...props}
            ref={fieldRef}
            rows={3}
            value={value}
            maxLength={LIMITS.caption}
            placeholder={type === 'text' ? t('composer.caption.textPlaceholder') : t('composer.caption.placeholder')}
            onChange={onChange}
            onBlur={onBlur}
            className="max-h-[40dvh] min-h-24 overflow-y-auto"
          />
        )}
      </Field>
    </div>
  )
}
