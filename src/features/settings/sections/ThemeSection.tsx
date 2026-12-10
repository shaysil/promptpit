import { useTranslation } from 'react-i18next'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { ThemePref } from '@/data'
import { useTheme } from '@/design/theme'
import { SettingsSection } from './SettingsSection'

const THEMES: ThemePref[] = ['system', 'light', 'dark']

/** System, Light or Dark, on this device (SPEC §6.11). */
export function ThemeSection() {
  const { t } = useTranslation()
  const { pref, setPref } = useTheme()
  return (
    <SettingsSection id="theme" title={t('settings.theme.title')}>
      <ToggleGroup
        aria-label={t('settings.theme.title')}
        variant="outline"
        value={[pref]}
        onValueChange={(next) => {
          const chosen = THEMES.find((theme) => next.includes(theme) && theme !== pref)
          if (chosen) setPref(chosen)
        }}
      >
        {THEMES.map((theme) => (
          <ToggleGroupItem key={theme} value={theme}>
            {t(`settings.theme.${theme}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </SettingsSection>
  )
}
