import { HeartIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isolate } from '@/lib/bidi'
import { cn } from '@/lib/utils'

interface LikersLineProps {
  /** The one liker named in the line. Without it (not loaded yet) the line says how many likes there are. */
  name?: string
  /** All likes, that person's included. */
  count: number
  /** Opens the likers list (SPEC §6.7). Without it the line is plain text. */
  onOpen?: () => void
  className?: string
}

/**
 * The counts row's likers (NETWORK §4): a 20 px `--brand` circle with a filled white heart, then "Sofia Alvarez and
 * 2 others like this". It wraps and never cuts a name; absent with no likes.
 */
export function LikersLine({ name, count, onOpen, className }: LikersLineProps) {
  const { t } = useTranslation()
  if (count < 1) return null
  const values = { name: isolate(name ?? '') }
  const text = !name
    ? t('postCard.likes', { count })
    : count === 1
      ? t('postCard.likers.solo', values)
      : t('postCard.likers.others', { ...values, count: count - 1 })
  const line = (
    <>
      <span
        aria-hidden
        data-slot="likers-heart"
        className="grid size-5 shrink-0 place-items-center rounded-pill bg-brand text-brand-foreground"
      >
        <HeartIcon className="size-3 fill-current text-brand-foreground" />
      </span>
      <span className="min-w-0">{text}</span>
    </>
  )
  const style = cn('flex min-h-11 min-w-11 items-center gap-2 text-start text-meta break-words text-muted', className)
  if (!onOpen) return <p className={cn('m-0', style)}>{line}</p>
  return (
    <button type="button" onClick={onOpen} className={style}>
      {line}
    </button>
  )
}
