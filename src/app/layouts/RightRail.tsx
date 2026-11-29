import { useTranslation } from 'react-i18next'

/** Desktop right column. Placeholder panels; friend requests and cohort suggestions arrive with M5. */
export function RightRail() {
  const { t } = useTranslation()
  return (
    <aside aria-label={t('rightRail.label')} className="sticky top-0 flex h-dvh w-72 shrink-0 flex-col gap-3 p-3">
      {(['friendRequests', 'cohort'] as const).map((key) => (
        <section key={key} className="rounded-card bg-panel p-3.5">
          <h2 className="text-lg font-bold wdth-108">{t(`rightRail.${key}`)}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('app.comingSoon')}</p>
        </section>
      ))}
    </aside>
  )
}
