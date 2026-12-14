import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { PageHeader } from '@/components/PageHeader'

/**
 * The shell of every `/messages/*` route (RC-spec §1). The list and thread panes (RC.14, RC.15) arrive in later tasks;
 * until then each child route renders `MessagesPlaceholder`.
 */
export function MessagesLayout() {
  return <Outlet />
}

/** A stand-in for the conversation list, the thread, the new-group form and the info panel until RC.14 to RC.19 replace it. */
export function MessagesPlaceholder() {
  const { t } = useTranslation()
  return <PageHeader title={t('nav.messages')} />
}
