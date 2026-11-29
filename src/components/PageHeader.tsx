import { useTranslation } from 'react-i18next'

/**
 * Page title (the one h1 per screen) plus the document title. Placeholder screens show a
 * "coming soon" line until their milestone replaces the body.
 */
export function PageHeader({ title, placeholder = true }: { title: string; placeholder?: boolean }) {
  const { t } = useTranslation()
  return (
    <>
      <title>{`${title} | ${t('app.name')}`}</title>
      <h1 className="text-2xl font-extrabold wdth-125">{title}</h1>
      {placeholder ? <p className="mt-2 text-muted-foreground">{t('app.comingSoon')}</p> : null}
    </>
  )
}
