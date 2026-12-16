import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { LIMITS } from '@shared/domain/limits.ts'
import { CODE_LANGUAGES } from '@/features/code/languages'
import type { ErrorKey } from '../validate'
import { Suggest } from './Suggest'

interface LanguageComboboxProps {
  value: string
  error?: ErrorKey
  onChange(value: string): void
  onBlur(): void
}

/**
 * The code language (MK-spec §1): the list in `features/code/languages.ts` as suggestions, and any text of up to 30
 * characters. A listed name is stored as its label (`TypeScript`), which the card reads back in any letter case.
 */
export function LanguageCombobox({ value, error, onChange, onBlur }: LanguageComboboxProps) {
  const { t } = useTranslation()
  const typed = value.trim().toLowerCase()
  const options = useMemo(
    () => CODE_LANGUAGES.map((l) => l.label).filter((label) => label.toLowerCase().includes(typed) && label.toLowerCase() !== typed),
    [typed],
  )
  return (
    <Suggest
      label={t('composer.code.language')}
      listLabel={t('composer.code.language')}
      value={value}
      options={options}
      error={error ? t(error, { max: LIMITS.language }) : undefined}
      onChange={onChange}
      onPick={onChange}
      onBlur={onBlur}
    />
  )
}
