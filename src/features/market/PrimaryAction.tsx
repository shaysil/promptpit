import { CheckIcon, CopyIcon, ExternalLinkIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Post } from '@shared/domain/types.ts'
import { isListable, primaryActionFor } from '@shared/rules/market.ts'
import { buttonVariants } from '@/components/ui/button'
import { useRecordUse } from '@/data'
import { useCopyText } from '@/features/post-card/useCopyText'
import { cn } from '@/lib/utils'

/** `https://github.com/<owner>/<repo>/generate`: GitHub's "Use this template" page. */
const templateUrl = (repo: { owner: string; name: string }) =>
  `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/generate`

/** The one violet button of a listing: Copy prompt, Copy code, Use this template or Open on GitHub (MK-spec §2, `primaryActionFor`). */
export function PrimaryAction({ post, isTemplate, className }: { post: Post; isTemplate: boolean; className?: string }) {
  if (!isListable(post)) return null
  const action = primaryActionFor(post, isTemplate)
  if (action === 'copy_prompt') return <CopyAction postId={post.id} text={(post as Extract<Post, { type: 'prompt' }>).prompt} kind="prompt" className={className} />
  if (action === 'copy_code') return <CopyAction postId={post.id} text={(post as Extract<Post, { type: 'code' }>).code} kind="code" className={className} />
  const repo = (post as Extract<Post, { type: 'link' | 'prompt' }>).repo
  if (!repo) return null
  return <GitHubAction postId={post.id} href={action === 'use_template' ? templateUrl(repo) : repo.url} template={action === 'use_template'} className={className} />
}

function CopyAction({ postId, text, kind, className }: { postId: string; text: string; kind: 'prompt' | 'code'; className?: string }) {
  const { t } = useTranslation()
  const recordUse = useRecordUse()
  const { copied, copy } = useCopyText(text, kind, () => recordUse(postId, 'copy'))
  const Icon = copied ? CheckIcon : CopyIcon
  return (
    <>
      <button type="button" onClick={copy} className={cn(buttonVariants(), className)}>
        <Icon aria-hidden />
        {copied ? t(`postCard.${kind}.copied`) : t(`postCard.${kind}.copy`)}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? t(`postCard.${kind}.copied`) : ''}
      </span>
    </>
  )
}

function GitHubAction({ postId, href, template, className }: { postId: string; href: string; template: boolean; className?: string }) {
  const { t } = useTranslation()
  const recordUse = useRecordUse()
  return (
    // A real link: the address is what opens, exactly. The use is counted on the click and never waited for.
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => recordUse(postId, template ? 'template' : 'github')}
      className={cn(buttonVariants(), className)}
    >
      <ExternalLinkIcon aria-hidden />
      {template ? t('market.panel.useTemplate') : t('repo.openOnGitHub')}
    </a>
  )
}
