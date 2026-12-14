import { useId } from 'react'
import { BellIcon, BellOffIcon, EllipsisIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ConversationRowWire } from '@shared/chat-api.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DataError, useData } from '@/data'
import { shortAgo } from '@/lib/time'
import { toast } from '@/lib/toast'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { ConversationAvatar } from './ConversationAvatar'
import { conversationName, previewText } from './preview'

/**
 * One row of the conversation list (RC-spec §2). The whole row opens the thread, through the name; the menu (Mute or
 * Unmute) sits above that link. Unread: the preview is bold and ink, with a 10 px `--brand-mark` dot (as in Alerts); a muted
 * conversation keeps the bold but shows no dot, only the muted icon (it is left out of the Messages badge too, RC-spec §6).
 * The link is described by the preview and a status line for assistive tech (unread count, muted, online).
 */
export function ConversationRow({ row, online, current }: { row: ConversationRowWire; online: boolean; current: boolean }) {
  const { t, i18n } = useTranslation()
  const data = useData()
  const uiDir = useUiDir()
  const name = conversationName(row, t)
  const preview = previewText(row.preview, t, i18n.language)
  const previewId = useId()
  const statusId = useId()
  const unread = row.unread > 0
  const ring = current ? 'ring-surface' : 'ring-bg'

  async function toggleMute() {
    try {
      await data.chat.mute(row.id, !row.muted)
    } catch (error) {
      toast.error(t(error instanceof DataError && error.code === 'offline' ? 'auth.error.offline' : 'common.actionFailed'))
    }
  }

  return (
    <li className="min-w-0">
      <div
        data-slot="conversation-row"
        data-unread={unread || undefined}
        className={cn(
          'relative flex min-h-[68px] min-w-0 items-center gap-3 px-4 py-2 has-[a:focus-visible]:bg-surface',
          current && 'bg-surface',
        )}
      >
        <ConversationAvatar row={row} name={name} online={online} ring={ring} />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-baseline justify-between gap-2">
            <Link
              to={`/messages/${encodeURIComponent(row.id)}`}
              aria-current={current ? 'page' : undefined}
              dir={textDirection(name, uiDir)}
              aria-describedby={`${previewId} ${statusId}`}
              className={cn('min-w-0 truncate text-label after:absolute after:inset-0', !unread && 'font-normal')}
            >
              {name}
            </Link>
            {row.lastMessageAt ? (
              <time dateTime={row.lastMessageAt} className="shrink-0 text-small text-muted">
                {shortAgo(row.lastMessageAt, t, i18n.language)}
              </time>
            ) : null}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <p
              id={previewId}
              dir={row.preview.key === 'chat.preview.text' ? textDirection(preview, uiDir) : uiDir}
              className={cn('m-0 min-w-0 flex-1 truncate text-meta', unread ? 'font-semibold text-ink' : 'text-muted')}
            >
              {preview}
            </p>
            {row.muted ? <BellOffIcon role="img" aria-label={t('messages.muted')} className="size-4 shrink-0 text-muted" /> : null}
            {unread && !row.muted ? (
              <span data-slot="unread-dot" aria-hidden className="size-2.5 shrink-0 rounded-pill bg-brand-mark" />
            ) : null}
            <span id={statusId} className="sr-only">
              {[unread ? t('messages.unread', { count: row.unread }) : null, row.muted ? t('messages.muted') : null, online ? t('messages.online') : null]
                .filter(Boolean)
                .join('. ')}
            </span>
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon" className="relative z-10 -me-2 text-muted" aria-label={t('messages.options', { name })} />}
          >
            <EllipsisIcon aria-hidden className="size-5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem className="min-h-11" onClick={() => void toggleMute()}>
              {row.muted ? <BellIcon aria-hidden /> : <BellOffIcon aria-hidden />}
              {row.muted ? t('messages.unmute') : t('messages.mute')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}
