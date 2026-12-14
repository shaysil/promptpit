import { useId, useState } from 'react'
import { MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ConversationRowWire } from '@shared/chat-api.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { useChatUnread, useConversations, useOnlineFriends } from '@/data'
import { TOP_ICON_CLASS, TOP_ITEM_CLASS } from '@/app/layouts/NavItem'
import { ConversationAvatar } from '@/features/messages/ConversationAvatar'
import { conversationName, previewText, rowStatus } from '@/features/messages/preview'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { dockStore } from './dock-state'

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
 * The Messages item of the top bar from 1120 px, off the chat pages (RC-spec §3): it looks as the other items do, shows the
 * Messages badge, and opens a compact list of the conversations. Choosing a row opens its chat window; "See all in Messages"
 * goes to the page. On the chat pages and below 1120 px the item is the plain link (`TopBar`).
 */
export function MessagesPopover() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const unread = useChatUnread()
  const label = t('nav.messages')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-slot="nav-messages" className={cn(TOP_ITEM_CLASS, 'cursor-pointer', open && 'text-ink')}>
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
