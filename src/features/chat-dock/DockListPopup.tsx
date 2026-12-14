import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ConversationRowWire } from '@shared/chat-api.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { buttonVariants } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { useConversations, useOnlineFriends } from '@/data'
import { TOP_ITEM_CLASS } from '@/app/layouts/NavItem'
import { ConversationAvatar } from '@/features/messages/ConversationAvatar'
import { conversationName, previewText, rowStatus } from '@/features/messages/preview'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { dockStore } from './dock-state'
import { MessagesTriggerContent } from './MessagesTriggerContent'

function Row({ row, online, onChoose }: { row: ConversationRowWire; online: boolean; onChoose: () => void }) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const name = conversationName(row, t)
  const preview = previewText(row.preview, t, i18n.language)
  const unread = row.unread > 0
  const statusId = useId()
  const status = rowStatus(row, online, t)
  return (
    <li>
      <button
        type="button"
        data-slot="dock-list-row"
        aria-describedby={status ? statusId : undefined}
        onClick={onChoose}
        className="flex min-h-14 w-full min-w-0 items-center gap-3 rounded-panel px-2 py-1.5 text-start outline-none hover:bg-surface focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ConversationAvatar row={row} name={name} online={online} ring="ring-bg" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir={textDirection(name, uiDir)} className={cn('truncate text-label', !unread && 'font-normal')}>
            {name}
          </span>
          <span
            dir={row.preview.key === 'chat.preview.text' ? textDirection(preview, uiDir) : uiDir}
            className={cn('truncate text-meta', unread ? 'font-semibold text-ink' : 'text-muted')}
          >
            {preview}
          </span>
        </span>
        {status ? (
          <span id={statusId} className="sr-only">
            {status}
          </span>
        ) : null}
        {unread && !row.muted ? <span data-slot="unread-dot" aria-hidden className="size-2.5 shrink-0 rounded-pill bg-brand-mark" /> : null}
      </button>
    </li>
  )
}

/** The list inside the popover; it reads the conversations only while the popover is open. */
function List({ onChoose }: { onChoose: (id: string) => void }) {
  const { t } = useTranslation()
  const conversations = useConversations()
  const onlineFriends = useOnlineFriends()
  const rows = conversations.data
  if (conversations.status === 'offline') return <p role="status" className="m-0 px-2 py-6 text-center text-meta text-muted">{t('states.offline')}</p>
  if (conversations.status === 'error') return <p role="alert" className="m-0 px-2 py-6 text-center text-meta text-muted">{t('states.loadError')}</p>
  if (!rows)
    return (
      <div role="status" aria-label={t('messages.loading')} className="flex flex-col gap-2 p-2">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
      </div>
    )
  if (rows.length === 0) return <p className="m-0 px-2 py-6 text-center text-meta text-muted">{t('dock.empty')}</p>
  return (
    <ul aria-label={t('dock.listTitle')} className="m-0 flex list-none flex-col p-0">
      {rows.map((row) => (
        <Row
          key={row.id}
          row={row}
          online={row.kind === 'direct' && (onlineFriends.data && row.other ? onlineFriends.data.includes(row.other.id) : row.online === true)}
          onChoose={() => onChoose(row.id)}
        />
      ))}
    </ul>
  )
}

/**
 * The popover of the Messages item with its trigger (`DockListPopover.tsx`, which loads this file on the first touch of the
 * item, SPEC §10.2), so it starts open. It opens a compact list of the conversations. Choosing a row opens its chat
 * window; "See all in Messages" goes to the page.
 */
export default function MessagesPopup() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(true)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-slot="nav-messages" className={cn(TOP_ITEM_CLASS, 'cursor-pointer', open && 'text-ink')}>
        <MessagesTriggerContent />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={4} className="w-80 gap-1 p-1.5">
        <p className="m-0 px-2 pt-1 text-label">{t('dock.listTitle')}</p>
        <div className="max-h-[min(360px,calc(100dvh-200px))] overflow-y-auto">
          <List
            onChoose={(id) => {
              setOpen(false)
              dockStore.open(id)
            }}
          />
        </div>
        <Link to="/messages" onClick={() => setOpen(false)} className={cn(buttonVariants({ variant: 'ghost' }), 'w-full')}>
          {t('dock.seeAll')}
        </Link>
      </PopoverContent>
    </Popover>
  )
}
