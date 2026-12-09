// The "more" menu of a post and its two actions (SPEC §6.4.4).
import { useState } from 'react'
import { EllipsisIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { canDeletePost, canEditPost } from '@shared/rules/permissions.ts'
import { useOverlay } from '@/app/overlay'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DataError, useCurrentUser, useData } from '@/data'
import type { Post } from '@/data/types'
import { refusalKey } from './refusal'

/** "More", only when the viewer has an action in it: Edit and Delete for the author, Delete for an admin. */
export function PostMenu({ post, onDeleted }: { post: Post; onDeleted?: () => void }) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const { open } = useOverlay()
  const [confirming, setConfirming] = useState(false)
  if (!me || !canDeletePost(me, post)) return null

  async function remove() {
    try {
      await data.posts.remove(me!.id, post.id)
    } catch (error) {
      const refused = error instanceof DataError ? refusalKey(error.code) : undefined
      if (!refused) throw error // Stays in the dialog.
      toast.error(t(refused))
      return
    }
    toast.success(t('post.deleted'))
    onDeleted?.()
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" className="ms-auto -me-2 shrink-0 text-muted" aria-label={t('post.more')} />}
        >
          <EllipsisIcon aria-hidden className="size-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canEditPost(me, post) ? (
            <DropdownMenuItem className="min-h-11" onClick={() => open({ view: 'edit', postId: post.id })}>
              <PencilIcon aria-hidden />
              {t('post.edit')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem variant="destructive" className="min-h-11" onClick={() => setConfirming(true)}>
            <Trash2Icon aria-hidden />
            {t('post.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('post.deleteTitle')}
        body={t('post.deleteBody')}
        confirmLabel={t('common.delete')}
        tone="danger"
        onConfirm={remove}
      />
    </>
  )
}
