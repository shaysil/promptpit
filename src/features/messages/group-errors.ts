import type { TFunction } from 'i18next'
import { DataError } from '@/data'

/**
 * Why a group change failed, in words (RC-spec §5): the server's refusals have their own lines, being offline says so, and
 * anything else is the screen's own `fallback` key.
 */
export type GroupFailureKey = 'chat.newGroup.createFailed' | 'chat.info.renameFailed' | 'chat.info.addFailed' | 'chat.info.muteFailed'

export function groupErrorText(error: unknown, t: TFunction, fallback: GroupFailureKey): string {
  if (error instanceof DataError) {
    if (error.code === 'offline') return t('auth.error.offline')
    if (error.reason === 'not_friends') return t('chat.group.notFriends')
    if (error.reason === 'blocked') return t('chat.group.blocked')
    if (error.reason === 'group_full') return t('chat.group.full')
    if (error.reason === 'already_member') return t('chat.group.alreadyMember')
  }
  return t(fallback)
}
