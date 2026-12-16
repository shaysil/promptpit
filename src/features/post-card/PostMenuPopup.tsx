// The menu of PostMenu: loaded on the first touch of the "more" button, not with the feed (SPEC §10.2).
import type { ReactElement, ReactNode } from 'react'
import { PencilIcon, SendIcon, StoreIcon, Trash2Icon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isListable } from '@shared/rules/market.ts'
import { useFirstOpenFocus, type MenuOpenHint } from '@/components/menu-open'
import type { Post } from '@shared/domain/types.ts'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

export default function PostMenuPopup({
  trigger,
  icon,
  hint,
  post,
  canEdit,
  canDelete,
  onEdit,
  onShare,
  onList,
  onUnlist,
  onDelete,
}: {
  trigger: ReactElement
  icon: ReactNode
  hint?: MenuOpenHint
  post: Post
  canEdit: boolean
  canDelete: boolean
  onEdit(): void
  onShare(): void
  /** List in the market, or edit the listing (MK-spec §2). */
  onList(): void
  onUnlist(): void
  onDelete(): void
}) {
  const { t } = useTranslation()
  const afterOpen = useFirstOpenFocus(hint)
  // The author lists, edits or removes a listing of a post that can be one (a prompt, a Code post, a project).
  const canList = canEdit && isListable(post)
  const listed = post.listing?.listed === true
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
        {canList ? (
          <DropdownMenuItem className="min-h-11" onClick={onList}>
            <StoreIcon aria-hidden />
            {listed ? t('post.editListing') : t('post.listInMarket')}
          </DropdownMenuItem>
        ) : null}
        {canList && listed ? (
          <DropdownMenuItem className="min-h-11" onClick={onUnlist}>
            <StoreIcon aria-hidden />
            {t('post.unlist')}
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
