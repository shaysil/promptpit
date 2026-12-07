import { useTranslation } from 'react-i18next'
import { Avatar, type AvatarSize } from '@/components/Avatar'

/**
 * The current user's avatar, decorative: its link carries the name. A placeholder person until the session exists
 * (M2): the i18n'd "Demo user", with a fixed handle so the tint is the same in both languages.
 */
export function MyAvatar({ size, className }: { size: AvatarSize; className?: string }) {
  const { t } = useTranslation()
  return <Avatar name={t('app.demoUser')} handle="me" size={size} className={className} decorative />
}
