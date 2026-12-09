import { useState, type ReactNode } from 'react'
import { EllipsisIcon, Trash2Icon } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { avatarSrc } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { canDeletePost } from '@shared/rules/permissions.ts'
import { Avatar } from '@/components/Avatar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useCurrentUser, useData } from '@/data'
import type { Post } from '@/data/types'
import { shortAgoPhrase } from '@/lib/time'
import { useUiDir } from '@/lib/useUiDir'
import type { PostAuthor } from './types'

/** "More", only when the viewer has an action in it. Delete for the author or an admin; Edit arrives with M3.8. */
export function PostMenu({ post }: { post: Post }) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  if (!me || !canDeletePost(me, post)) return null

  async function remove() {
    await data.posts.remove(me!.id, post.id) // A failure stays in the dialog.
    toast.success(t('post.deleted'))
    await navigate('/', { replace: true })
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

/** What the post is, for "Shared a ...": a link post with a GitHub repo is a project. */
function kindOf(post: Post): 'text' | 'prompt' | 'project' | 'video' | 'link' {
  return post.type === 'link' && post.repo ? 'project' : post.type
}

/**
 * Avatar (48), name (to the profile), "Shared a prompt, 5 h ago", "edited" and the menu slot (NETWORK §4). The menu
 * is `PostMenu`, which renders nothing unless the viewer has an action in it.
 */
export function PostHeader({ post, author, menu, now }: { post: Post; author: PostAuthor; menu?: ReactNode; now?: Date }) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  return (
    <header className="flex items-center gap-3">
      <Avatar name={author.displayName} handle={author.handle} src={avatarSrc(author)} size={48} decorative />
      <div className="flex min-w-0 flex-1 flex-col items-start">
        <Link
          to={`/u/${encodeURIComponent(author.handle)}`}
          dir={textDirection(author.displayName, uiDir)}
          className="relative max-w-full text-name break-words hit-area"
        >
          {author.displayName}
        </Link>
        <p className="m-0 flex flex-wrap gap-x-2 text-meta text-muted">
          <span>
            <Trans
              i18nKey="post.meta"
              values={{ kind: t(`post.kind.${kindOf(post)}`), when: shortAgoPhrase(post.createdAt, t, i18n.language, now) }}
              components={{ time: <time dateTime={post.createdAt} /> }}
            />
          </span>
          {post.editedAt ? <span>{t('post.edited')}</span> : null}
        </p>
      </div>
      {menu}
    </header>
  )
}
