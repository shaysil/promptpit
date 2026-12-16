import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useChatUnread } from '@/data'
import { Mascot } from '@/design/Mascot'
import { DockListPanel } from './DockListPanel'
import { dockStore } from './dock-state'

/**
 * The chat bubble (UX-spec §6): a round launcher at the inline-end corner, the lowest item of the dock rail, with Pit thinking.
 * It opens the list of chats in a panel above it; choosing a row opens that chat as a dock window. The badge is the number
 * the Messages item shows. It never moves at rest and has no transition; the panel's scale is off under reduced motion.
 * Escape closes the panel and gives the focus back to the bubble (Base UI's popover).
 */
export function ChatBubble() {
  const { t } = useTranslation()
  const unread = useChatUnread()
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-slot="chat-bubble"
        aria-label={unread > 0 ? t('dock.bubble.openUnread', { count: unread }) : t('dock.bubble.open')}
        className="pointer-events-auto relative inline-flex size-14 cursor-pointer items-center justify-center rounded-pill border border-brand-line bg-brand-soft shadow-card outline-none hover:bg-brand-line/40 active:bg-brand-line/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
      >
        <span className="flex size-full items-center justify-center overflow-hidden rounded-pill">
          <Mascot expression="thinking" crop="head" size={52} />
        </span>
        {unread > 0 ? (
          <Badge variant="brand" aria-hidden className="absolute -top-1 -end-1 h-[18px] min-w-[18px] px-[5px] text-small font-semibold">
            {unread > 99 ? '99+' : unread}
          </Badge>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        data-slot="chat-bubble-panel"
        className="w-80 gap-1 p-1.5 motion-reduce:data-open:zoom-in-100 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-[side=top]:slide-in-from-bottom-0"
      >
        <DockListPanel
          onChoose={(id) => {
            setOpen(false)
            dockStore.open(id)
          }}
          onSeeAll={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  )
}
