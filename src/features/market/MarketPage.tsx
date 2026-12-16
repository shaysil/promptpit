import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'

/** The market screen (MK-spec §6). A shell until MK.13 builds the search, the tabs and the list. */
export function MarketPage() {
  const { t } = useTranslation()
  return <PageHeader title={t('market.title')} />
}
