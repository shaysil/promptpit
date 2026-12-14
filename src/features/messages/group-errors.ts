import type { TFunction } from 'i18next'
import { DataError } from '@/data'

export type GroupFailureKey =
  | 'chat.newGroup.createFailed'
  | 'chat.info.renameFailed'
  | 'chat.info.addFailed'
  | 'chat.info.muteFailed'
  | 'chat.info.removeFailed'
  | 'chat.info.leaveFailed'

/**
 * Why a group change failed, in words (RC-spec §5): the server's refusals have their own lines, being offline says so, a person who
 * is no longer in the group is told so, a refusal of a rename or a removal names the owner, and anything else is the screen's own
 * `fallback` key.
 */
export function groupErrorText(error: unknown, t: TFunction, fallback: GroupFailureKey): string {
  if (error instanceof DataError) {
    if (error.code === 'offline') return t('states.offline')
    if (error.reason === 'not_friends') return t('chat.group.notFriends')
    if (error.reason === 'blocked') return t('chat.group.blocked')
    if (error.reason === 'group_full') return t('chat.group.full')
    if (error.reason === 'already_member') return t('chat.group.alreadyMember')
    if (error.reason === 'not_member') return t('chat.readOnly.left')
    if (error.code === 'forbidden' && fallback === 'chat.info.renameFailed') return t('chat.group.renameOwnerOnly')
    if (error.code === 'forbidden' && fallback === 'chat.info.removeFailed') return t('chat.group.removeOwnerOnly')
  }
  return t(fallback)
}
