import { useTranslation } from 'react-i18next'
import { Card } from '@/components/ui/card'

/** Desktop right column: white cards with the card shadow (SPEC §7.4). Placeholder panels; friend requests and cohort suggestions arrive with M5. */
export function RightRail() {
  const { t } = useTranslation()
  return (
    <aside aria-label={t('rightRail.label')} className="sticky top-0 flex h-dvh w-80 shrink-0 flex-col gap-3.5 p-5">
      {(['friendRequests', 'cohort'] as const).map((key) => (
        <Card key={key} as="section" className="p-3.5">
          <h2 className="text-button font-semibold">{t(`rightRail.${key}`)}</h2>
          <p className="mt-1 text-small text-muted-foreground">{t('app.comingSoon')}</p>
        </Card>
      ))}
    </aside>
  )
}
