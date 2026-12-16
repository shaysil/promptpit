import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import type { Post } from '@/data/types'
import { shortAgoPhrase } from '@/lib/time'
import { useUiDir } from '@/lib/useUiDir'
import type { PostAuthor } from './types'

/** What the post is, for "Shared a ...": a link post with a GitHub repo is a project. An image post has its own verb (below). */
function kindOf(post: Exclude<Post, { type: 'image' }>): 'text' | 'prompt' | 'project' | 'video' | 'link' | 'code' {
  return post.type === 'link' && post.repo ? 'project' : post.type
}

/**
 * The "post.meta" line: the translation marks the age with `<time>...</time>`, which becomes a `<time>` element. A small split
 * instead of react-i18next's `Trans`, which would bring an HTML parser (about 3 KB gzip) into the feed route's JS (SPEC §10.2).
 */
function MetaLine({ text, dateTime }: { text: string; dateTime: string }) {
  const match = /^([\s\S]*?)<time>([\s\S]*?)<\/time>([\s\S]*)$/.exec(text)
  if (!match) return text
  return (
    <>
      {match[1]}
      <time dateTime={dateTime}>{match[2]}</time>
      {match[3]}
    </>
  )
}

/**
 * Avatar (48), name (to the profile), "Shared a prompt, 5 h ago", "edited" and the menu slot (NETWORK §4). The menu
 * is `PostMenu`: Send in a message for anyone signed in, Edit and Delete where the viewer may.
 */
export function PostHeader({ post, author, menu, now }: { post: Post; author: PostAuthor; menu?: ReactNode; now?: Date }) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  // An image post says how many photos: "Shared a photo", "Shared 3 photos" (plural forms per language).
  const verb = post.type === 'image' ? t('post.verb.photo', { count: post.images.length }) : t(`post.kind.${kindOf(post)}`)
  return (
    <header className="flex items-center gap-3">
      <Avatar name={author.displayName} handle={author.handle} {...avatarSources(author)} size={48} decorative />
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
            <MetaLine text={t('post.meta', { kind: verb, when: shortAgoPhrase(post.createdAt, t, i18n.language, now) })} dateTime={post.createdAt} />
          </span>
          {post.editedAt ? <span>{t('post.edited')}</span> : null}
        </p>
      </div>
      {menu}
    </header>
  )
}
