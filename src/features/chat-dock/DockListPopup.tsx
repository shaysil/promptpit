import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TOP_ITEM_CLASS } from '@/app/layouts/NavItem'
import { cn } from '@/lib/utils'
import { DockListPanel } from './DockListPanel'
import { dockStore } from './dock-state'
import { MessagesTriggerContent } from './MessagesTriggerContent'

/**
 * The popover of the Messages item with its trigger (`DockListPopover.tsx`, which loads this file on the first touch of the
 * item, SPEC §10.2), so it starts open. It opens a compact list of the conversations. Choosing a row opens its chat
 * window; "See all in Messages" goes to the page.
 */
export default function MessagesPopup() {
  const [open, setOpen] = useState(true)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-slot="nav-messages" className={cn(TOP_ITEM_CLASS, 'cursor-pointer', open && 'text-ink')}>
        <MessagesTriggerContent />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={4} className="w-80 gap-1 p-1.5">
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
