import { ArrowDownIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

/**
 * "New messages" with a down arrow (RC-spec §4): shown when a message from someone else arrives while the list is scrolled
 * up; it takes the person to the bottom. It floats over the foot of the list, styled like the feed's "N new posts" pill (a
 * violet pill that comes and goes, with the card shadow).
 */
export function NewMessagesPill({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
      <Button className="pointer-events-auto shadow-card" onClick={onClick}>
        <ArrowDownIcon aria-hidden className="size-4" />
        {t('chat.thread.newMessages')}
      </Button>
    </div>
  )
}
