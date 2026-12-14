import { MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { useChatUnread } from '@/data'
import { TOP_ICON_CLASS } from '@/app/layouts/NavItem'

/** What the Messages item of the top bar shows (icon, unread badge, label), the same in its plain and its popover form. */
export function MessagesTriggerContent() {
  const { t } = useTranslation()
  const unread = useChatUnread()
  const label = t('nav.messages')
  return (
    <>
      <span className="relative inline-flex h-7 items-center justify-center">
        <MessageCircleIcon aria-hidden className={TOP_ICON_CLASS} />
        {unread > 0 ? (
          <Badge variant="brand" className="absolute -top-[5px] -end-[9px] h-[18px] min-w-[18px] px-[5px] text-small font-semibold">
            <span aria-hidden>{unread > 99 ? '99+' : unread}</span>
          </Badge>
        ) : null}
      </span>
      <span data-slot="nav-label" aria-hidden={unread > 0 ? true : undefined}>
        {label}
      </span>
      {unread > 0 ? <span className="sr-only">{t('nav.messagesBadge', { label, count: unread })}</span> : null}
    </>
  )
}
