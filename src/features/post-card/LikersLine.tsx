import { useTranslation } from 'react-i18next'
import { isolate } from '@/lib/bidi'
import { cn } from '@/lib/utils'

interface LikersLineProps {
  /** The one liker named in the line. */
  name: string
  /** All likes, that person's included. */
  count: number
  /** Opens the likers list (SPEC §6.7, M4.1). Without it the line is plain text. */
  onOpen?: () => void
  className?: string
}

/** "Sofia Alvarez and 2 others like this" (SPEC §6.4.3). It wraps and never cuts a name; absent with no likes. */
export function LikersLine({ name, count, onOpen, className }: LikersLineProps) {
  const { t } = useTranslation()
  if (count < 1) return null
  const values = { name: isolate(name) }
  const line = (
    <span className="min-w-0">
      {count === 1 ? t('postCard.likers.solo', values) : t('postCard.likers.others', { ...values, count: count - 1 })}
    </span>
  )
  const style = cn('flex min-h-11 min-w-11 items-center text-start text-meta break-words text-muted', className)
  if (!onOpen) return <p className={cn('m-0', style)}>{line}</p>
  return (
    <button type="button" onClick={onOpen} className={style}>
      {line}
    </button>
  )
}
