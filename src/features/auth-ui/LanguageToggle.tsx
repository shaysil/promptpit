import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { detectLanguage, setLanguage } from '@/i18n'

/** Switches to the other language; the button is named in that language, so its reader can find it (SPEC §9). */
export function LanguageToggle() {
  const { t, i18n } = useTranslation()
  const other = detectLanguage([i18n.language]) === 'he' ? 'en' : 'he'
  return (
    <Button variant="ghost" lang={other} onClick={() => void setLanguage(other)}>
      {t(`settings.language.${other}`)}
    </Button>
  )
}
