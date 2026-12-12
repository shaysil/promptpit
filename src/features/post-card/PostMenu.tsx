// The "more" menu of a post and its two actions (SPEC §6.4.4).
import { Suspense, lazy, useEffect, useState } from 'react'
import { EllipsisIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { canDeletePost, canEditPost } from '@shared/rules/permissions.ts'
import { useOverlay } from '@/app/overlay'
import { hintFromClick, hintFromKey, type MenuOpenHint } from '@/components/menu-open'
import { Button } from '@/components/ui/button'
import { DataError, useCurrentUser, useData } from '@/data'
import type { Post } from '@/data/types'
import { once, whenIdle } from '@/lib/deferred'
import { refusalKey } from './refusal'

// The menu and the confirm dialog load on the first touch, not with the feed (SPEC §10.2).
const loadPopup = once(() => import('./PostMenuPopup'))
const PostMenuPopup = lazy(loadPopup)
const loadConfirm = once(() => import('@/components/ConfirmDialog'))
const ConfirmDialog = lazy(() => loadConfirm().then((m) => ({ default: m.ConfirmDialog })))

/** "More", only when the viewer has an action in it: Edit and Delete for the author, Delete for an admin. */
export function PostMenu({ post, onDeleted }: { post: Post; onDeleted?: () => void }) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const { open } = useOverlay()
  const [pressed, setPressed] = useState(false)
  const [hint, setHint] = useState<MenuOpenHint>()
  const [confirming, setConfirming] = useState(false)
  const [confirmLoaded, setConfirmLoaded] = useState(false)
  // Once the page is idle, so a tap on a slow network finds the code there.
  useEffect(() => whenIdle(() => void loadPopup()), [])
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

  const triggerProps = {
    variant: 'ghost',
    size: 'icon',
    className: 'ms-auto -me-2 shrink-0 text-muted',
    'aria-label': t('post.more'),
  } as const
  const trigger = <Button {...triggerProps} />
  const icon = <EllipsisIcon aria-hidden className="size-5" />

  return (
    <>
      {pressed ? (
        <Suspense fallback={<Button {...triggerProps} aria-haspopup="menu" aria-expanded={false}>
            {icon}
          </Button>}>
          <PostMenuPopup
            trigger={trigger}
            icon={icon}
            hint={hint}
            canEdit={canEditPost(me, post)}
            onEdit={() => open({ view: 'edit', postId: post.id })}
            onDelete={() => {
              setConfirmLoaded(true)
              setConfirming(true)
            }}
          />
        </Suspense>
      ) : (
        <Button
          {...triggerProps}
          aria-haspopup="menu"
          aria-expanded={false}
          onPointerEnter={() => void loadPopup()}
          onFocus={() => void loadPopup()}
          onPointerDown={() => void loadPopup()}
          onKeyDown={(event) => {
            const key = hintFromKey(event)
            if (!key) return
            event.preventDefault()
            setHint(key)
            setPressed(true)
          }}
          onClick={(event) => {
            setHint(hintFromClick(event))
            setPressed(true)
          }}
        >
          {icon}
        </Button>
      )}
      {confirmLoaded ? (
        <Suspense fallback={null}>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={t('post.deleteTitle')}
            body={t('post.deleteBody')}
            confirmLabel={t('common.delete')}
            tone="danger"
            onConfirm={remove}
          />
        </Suspense>
      ) : null}
    </>
  )
}
