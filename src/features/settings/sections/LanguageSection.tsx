import { useTranslation } from 'react-i18next'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { detectLanguage, setLanguage } from '@/i18n'
import { SettingsSection } from './SettingsSection'

const LANGS = ['en', 'he'] as const

/** English or עברית, on this device (SPEC §6.11). Each name is in its own language, so its reader can find it. */
export function LanguageSection() {
  const { t, i18n } = useTranslation()
  const current = detectLanguage([i18n.language])
  return (
    <SettingsSection id="language" title={t('settings.language.title')}>
      <ToggleGroup
        aria-label={t('settings.language.title')}
        variant="outline"
        value={[current]}
        // Pressing the current one would clear the group; one language is always chosen.
        onValueChange={(next) => {
          const lang = LANGS.find((l) => next.includes(l) && l !== current)
          if (lang) void setLanguage(lang)
        }}
      >
        {LANGS.map((lang) => (
          <ToggleGroupItem key={lang} value={lang} lang={lang}>
            {t(`settings.language.${lang}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </SettingsSection>
  )
}
