import { useState } from 'react'
import { MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ConversationRowWire } from '@shared/chat-api.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { useChatUnread, useOnlineFriends, type ConversationsState } from '@/data'
import { ConversationAvatar } from '@/features/messages/ConversationAvatar'
import { conversationName, previewText } from '@/features/messages/preview'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { dockStore } from './dock-state'

function Row({ row, online, onChoose }: { row: ConversationRowWire; online: boolean; onChoose: () => void }) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const name = conversationName(row, t)
  const preview = previewText(row.preview, t, i18n.language)
  const unread = row.unread > 0
  return (
    <li>
      <button
        type="button"
        data-slot="dock-list-row"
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
        {unread && !row.muted ? <span data-slot="unread-dot" aria-hidden className="size-2.5 shrink-0 rounded-pill bg-brand-mark" /> : null}
      </button>
    </li>
  )
}

/**
 * The dock's Chats button (RC-spec §3): a round neutral button with the Messages badge (unread, unmuted conversations),
 * which opens a compact list of the conversations above it. Choosing a row opens its chat window. "See all in Messages" goes
 * to the page. The nav item itself stays a link to `/messages`, so the page is always one click away.
 */
export function DockListPopover({ conversations }: { conversations: ConversationsState }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const unread = useChatUnread()
  const onlineFriends = useOnlineFriends()
  const label = t('dock.launcher')
  const rows = conversations.data

  let list
  if (conversations.status === 'offline') list = <p role="status" className="m-0 px-2 py-6 text-center text-meta text-muted">{t('states.offline')}</p>
  else if (conversations.status === 'error') list = <p role="alert" className="m-0 px-2 py-6 text-center text-meta text-muted">{t('states.loadError')}</p>
  else if (!rows)
    list = (
      <div role="status" aria-label={t('messages.loading')} className="flex flex-col gap-2 p-2">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
      </div>
    )
  else if (rows.length === 0) list = <p className="m-0 px-2 py-6 text-center text-meta text-muted">{t('dock.empty')}</p>
  else
    list = (
      <ul aria-label={t('dock.listTitle')} className="m-0 flex list-none flex-col p-0">
        {rows.map((row) => (
          <Row
            key={row.id}
            row={row}
            online={row.kind === 'direct' && (onlineFriends.data && row.other ? onlineFriends.data.includes(row.other.id) : row.online === true)}
            onChoose={() => {
              setOpen(false)
              dockStore.open(row.id)
            }}
          />
        ))}
      </ul>
    )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-slot="dock-launcher"
        aria-label={unread > 0 ? t('dock.launcherBadge', { count: unread }) : label}
        className="pointer-events-auto relative inline-flex size-12 items-center justify-center rounded-pill border border-line bg-bg text-ink outline-none transition-colors hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MessageCircleIcon aria-hidden className="size-[22px] rtl:-scale-x-100" />
        {unread > 0 ? (
          <Badge variant="brand" aria-hidden className="absolute -top-1 -end-1 h-[18px] min-w-[18px] px-[5px] text-small font-semibold">
            {unread > 99 ? '99+' : unread}
          </Badge>
        ) : null}
      </PopoverTrigger>
      <PopoverContent side="top" align="end" sideOffset={8} className="w-80 gap-1 p-1.5">
        <p className="m-0 px-2 pt-1 text-label">{t('dock.listTitle')}</p>
        <div className="max-h-[min(360px,calc(100dvh-200px))] overflow-y-auto">{list}</div>
        <Link to="/messages" onClick={() => setOpen(false)} className={cn(buttonVariants({ variant: 'ghost' }), 'w-full')}>
          {t('dock.seeAll')}
        </Link>
      </PopoverContent>
    </Popover>
  )
}
