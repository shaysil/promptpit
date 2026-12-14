import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

/**
 * The green dot of a friend who is online (RC-spec §4 Presence): 12 px, cut out of whatever sits behind it by a ring in
 * the card's fill. Place it at the corner of an avatar; it names itself for assistive tech. `ring` is the ring's colour
 * class when the surface behind is not `--bg` (a current or hovered row).
 */
export function PresenceDot({ className, ring = 'ring-bg' }: { className?: string; ring?: string }) {
  const { t } = useTranslation()
  return (
    <span
      data-slot="presence-dot"
      role="img"
      aria-label={t('messages.online')}
      className={cn('block size-3 rounded-pill bg-success ring-2', ring, className)}
    />
  )
}
