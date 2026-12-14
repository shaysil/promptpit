// The menu of PostMenu: loaded on the first touch of the "more" button, not with the feed (SPEC §10.2).
import type { ReactElement, ReactNode } from 'react'
import { PencilIcon, SendIcon, Trash2Icon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useFirstOpenFocus, type MenuOpenHint } from '@/components/menu-open'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

export default function PostMenuPopup({
  trigger,
  icon,
  hint,
  canEdit,
  canDelete,
  onEdit,
  onShare,
  onDelete,
}: {
  trigger: ReactElement
  icon: ReactNode
  hint?: MenuOpenHint
  canEdit: boolean
  canDelete: boolean
  onEdit(): void
  onShare(): void
  onDelete(): void
}) {
  const { t } = useTranslation()
  const afterOpen = useFirstOpenFocus(hint)
  return (
    // Opened at once: it loads because the person pressed the button.
    <DropdownMenu defaultOpen onOpenChangeComplete={afterOpen}>
      <DropdownMenuTrigger render={trigger}>{icon}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {canEdit ? (
          <DropdownMenuItem className="min-h-11" onClick={onEdit}>
            <PencilIcon aria-hidden />
            {t('post.edit')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem className="min-h-11" onClick={onShare}>
          <SendIcon aria-hidden className="rtl:-scale-x-100" />
          {t('post.share')}
        </DropdownMenuItem>
        {canDelete ? (
          <DropdownMenuItem variant="destructive" className="min-h-11" onClick={onDelete}>
            <Trash2Icon aria-hidden />
            {t('post.delete')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
