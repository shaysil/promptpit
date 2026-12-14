import { PlusIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { buttonVariants } from '@/components/ui/button'

/** To the new-group form (RC-spec §5): a neutral button, the page's primary action is reading. */
export function NewGroupLink() {
  const { t } = useTranslation()
  return (
    <Link to="/messages/new" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
      <PlusIcon aria-hidden />
      {t('messages.newGroup')}
    </Link>
  )
}
