import type { TFunction } from 'i18next'
import type { ChatPreview, ConversationRowWire } from '@shared/chat-api.ts'
import { isolate } from '@/lib/bidi'

/** The name of a conversation row (RC-spec §2): the group's name, or the other person's. */
export function conversationName(row: Pick<ConversationRowWire, 'kind' | 'name' | 'other'>, t: TFunction): string {
  if (row.kind === 'group') return row.name ?? ''
  return row.other?.displayName ?? t('feed.unknownAuthor')
}

/**
 * The one-line preview of a conversation's newest message (RC-spec §2), as the text to show. The server sends an i18n key
 * (`previewOf`, shared/rules/chat.ts): a text arrives ready (mentions already `@handle`), a system line names its people
 * (the actor, then each target) and each name is isolated so it keeps its own direction inside the sentence.
 */
export function previewText(preview: ChatPreview, t: TFunction): string {
  if (preview.key === 'chat.preview.text') return preview.text ?? ''
  if (preview.key === 'chat.preview.system' && preview.system) {
    const { system, users = [] } = preview
    const unknown = t('feed.unknownAuthor')
    const [actor, ...targets] = users.map((user) => isolate(user.displayName))
    return t(`chat.system.${system.kind}`, {
      actor: actor ?? isolate(unknown),
      target: targets.length > 0 ? targets.join(', ') : isolate(unknown),
      name: isolate(system.name ?? ''),
    })
  }
  if (preview.key === 'chat.preview.photo') return t('chat.preview.photo')
  if (preview.key === 'chat.preview.code') return t('chat.preview.code')
  if (preview.key === 'chat.preview.sharedPost') return t('chat.preview.sharedPost')
  return t('chat.preview.deleted')
}
