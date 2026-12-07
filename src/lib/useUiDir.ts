import { useTranslation } from 'react-i18next'
import type { TextDirection } from '@shared/rules/direction.ts'

/** The direction of the UI language: the fallback for `textDirection` on user text (SPEC §9). */
export function useUiDir(): TextDirection {
  const { i18n } = useTranslation()
  return i18n.dir() === 'rtl' ? 'rtl' : 'ltr'
}
