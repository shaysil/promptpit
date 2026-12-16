// The "more" menu of a post and its two actions (SPEC §6.4.4).
import { useEffect, useRef, useState } from 'react'
import { EllipsisIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { canDeletePost, canEditPost } from '@shared/rules/permissions.ts'
import { useOverlay } from '@/app/overlay'
import { Button } from '@/components/ui/button'
import { useDeferredMenu } from '@/components/useDeferredMenu'
import { DataError, useCurrentUser, useData } from '@/data'
import type { Post } from '@/data/types'
import { once, prefetch } from '@/lib/deferred'
import { toast } from '@/lib/toast'
import { useDeferredModule } from '@/lib/useDeferred'
import { refusalKey } from './refusal'

// The menu and the confirm dialog load on the first touch, not with the feed (SPEC §10.2).
const loadPopup = once(() => import('./PostMenuPopup'))
const loadConfirm = once(() => import('@/components/ConfirmDialog'))

/**
 * "More" for anyone signed in: Send in a message (RC-spec §4) is for every post; Edit and Delete are the author's, and
 * an admin's Delete.
 */
export function PostMenu({ post, onDeleted }: { post: Post; onDeleted?: () => void }) {
  const me = useCurrentUser()
  if (!me) return null
  return <PostMenuButton post={post} canEdit={canEditPost(me, post)} canDelete={canDeletePost(me, post)} actorId={me.id} onDeleted={onDeleted} />
}

function PostMenuButton({
  post,
  canEdit,
  canDelete,
  actorId,
  onDeleted,
}: {
  post: Post
  canEdit: boolean
  canDelete: boolean
  actorId: string
  onDeleted?: () => void
}) {
  const { t } = useTranslation()
  const data = useData()
  const { overlay, open } = useOverlay()
  const trigger = useRef<HTMLButtonElement>(null)
  const [confirming, setConfirming] = useState(false)
  const [unlisting, setUnlisting] = useState(false)
  const { Popup, hint, plainProps } = useDeferredMenu(loadPopup)
  const confirm = useDeferredModule(loadConfirm, () => {
    setConfirming(false)
    setUnlisting(false)
    toast.error(t('common.actionFailed'))
  })
  // A Delete still waiting for the dialog's code is dropped when the page changes: the dialog does not open late.
  const { key } = useLocation()
  useEffect(() => {
    confirm.cancel()
    setConfirming(false)
    setUnlisting(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // With the menu there, the Delete dialog is fetched too, so Delete does not wait for it.
  useEffect(() => {
    if (Popup) prefetch(loadConfirm)
  }, [Popup])

  // The share picker, the edit dialog and the listing dialog are overlays in the URL, opened from a menu item that is gone by
  // then: when one closes, focus goes back to this card's More button, where the person was (SPEC §10.1).
  const sharing = (overlay?.view === 'share' || overlay?.view === 'listing' || overlay?.view === 'edit') && overlay.postId === post.id
  const wasSharing = useRef(false)
  useEffect(() => {
    if (wasSharing.current && !sharing) trigger.current?.focus()
    wasSharing.current = sharing
  }, [sharing])

  async function remove() {
    try {
      await data.posts.remove(actorId, post.id)
    } catch (error) {
      const refused = error instanceof DataError ? refusalKey(error.code) : undefined
      if (!refused) throw error // Stays in the dialog.
      toast.error(t(refused))
      return
    }
    toast.success(t('post.deleted'))
    onDeleted?.()
  }

  // Takes the post out of the market; the post, its saves, ratings and reviews stay (MK-spec §2).
  async function unlist() {
    try {
      await data.market.unlist(post.id)
    } catch (error) {
      const refused = error instanceof DataError ? refusalKey(error.code) : undefined
      if (!refused) throw error // Stays in the dialog.
      toast.error(t(refused))
      return
    }
    toast.success(t('post.unlisted'))
  }

  const triggerProps = {
    variant: 'ghost',
    size: 'icon',
    className: 'ms-auto -me-2 shrink-0 text-muted',
    'aria-label': t('post.more'),
  } as const
  const icon = <EllipsisIcon aria-hidden className="size-5" />
  const ConfirmDialog = confirm.module?.ConfirmDialog

  return (
    <>
      {Popup ? (
        <Popup
          trigger={<Button ref={trigger} {...triggerProps} />}
          icon={icon}
          hint={hint}
          post={post}
          canEdit={canEdit}
          canDelete={canDelete}
          onEdit={() => open({ view: 'edit', postId: post.id })}
          onShare={() => open({ view: 'share', postId: post.id })}
          onList={() => open({ view: 'listing', postId: post.id })}
          onUnlist={() => {
            setUnlisting(true)
            confirm.request()
          }}
          onDelete={() => {
            setConfirming(true)
            confirm.request()
          }}
        />
      ) : (
        <Button ref={trigger} {...triggerProps} {...plainProps}>
          {icon}
        </Button>
      )}
      {ConfirmDialog ? (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t('post.deleteTitle')}
          body={t('post.deleteBody')}
          confirmLabel={t('common.delete')}
          tone="danger"
          onConfirm={remove}
        />
      ) : null}
      {ConfirmDialog ? (
        <ConfirmDialog
          open={unlisting}
          onOpenChange={setUnlisting}
          title={t('post.unlistTitle')}
          body={t('post.unlistBody')}
          confirmLabel={t('post.unlist')}
          onConfirm={unlist}
        />
      ) : null}
    </>
  )
}
