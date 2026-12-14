import { useId, type Ref } from 'react'
import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { charCount } from '@shared/domain/limits.ts'
import { CHAT_LIMITS } from '@shared/rules/chat.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Counter } from '@/features/composer/fields/Field'

export interface CodeDraft {
  text: string
  label: string
}

/**
 * The one code block of a message being written (RC-spec §4): an optional label (30 characters at most) and the code, up to
 * 20,000. The code is always left to right and monospace, and the whole box never mirrors. Remove drops the block.
 */
export function CodeBlockField({
  value,
  onChange,
  onRemove,
  onLabelEnter,
  codeRef,
}: {
  value: CodeDraft
  onChange(next: CodeDraft): void
  onRemove(): void
  /** Enter in the label: it moves on to the code (it never sends the message). */
  onLabelEnter?(): void
  codeRef?: Ref<HTMLTextAreaElement>
}) {
  const { t } = useTranslation()
  const messageId = useId()
  const count = charCount(value.text)
  const tooLong = count > CHAT_LIMITS.codeMax
  return (
    <div data-slot="code-field" dir="ltr" className="flex min-w-0 flex-col gap-2 rounded-panel border border-line bg-surface p-2.5">
      <div className="flex items-center gap-2">
        <Input
          dir="auto"
          value={value.label}
          maxLength={CHAT_LIMITS.codeLabelMax}
          placeholder={t('chat.composer.codeLabelPlaceholder')}
          aria-label={t('chat.composer.codeLabel')}
          onChange={(event) => onChange({ ...value, label: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            onLabelEnter?.()
          }}
          className="h-11 flex-1"
        />
        <Button type="button" variant="ghost" size="icon" aria-label={t('chat.composer.removeCode')} onClick={onRemove}>
          <XIcon aria-hidden className="size-5" />
        </Button>
      </div>
      <Textarea
        ref={codeRef}
        dir="ltr"
        value={value.text}
        placeholder={t('chat.composer.codePlaceholder')}
        aria-label={t('chat.composer.codeText')}
        aria-invalid={tooLong || undefined}
        aria-describedby={tooLong ? messageId : undefined}
        onChange={(event) => onChange({ ...value, text: event.target.value })}
        className="max-h-[30dvh] min-h-20 overflow-y-auto font-mono text-code"
      />
      {count >= CHAT_LIMITS.codeMax * 0.8 ? (
        <div className="flex items-center justify-between gap-2">
          {tooLong ? (
            <p id={messageId} role="alert" className="m-0 text-meta text-danger">
              {t('chat.composer.codeTooLong', { max: CHAT_LIMITS.codeMax })}
            </p>
          ) : (
            <span />
          )}
          <Counter count={count} max={CHAT_LIMITS.codeMax} />
        </div>
      ) : null}
    </div>
  )
}
