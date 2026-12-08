import { useTranslation } from 'react-i18next'
import { useUser } from '@/data'
import type { PostAuthor } from './types'

/** `undefined` while loading. A person who cannot be read still has a card, with a stand-in name. */
export function useAuthor(authorId: string): PostAuthor | undefined {
  const { t } = useTranslation()
  const { data, status } = useUser(authorId)
  if (data) return data
  return status === 'loading' ? undefined : { displayName: t('feed.unknownAuthor'), handle: authorId }
}
