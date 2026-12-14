import type { TFunction } from 'i18next'
import type { ChatPreview, ConversationRowWire } from '@shared/chat-api.ts'
import type { ChatSystem } from '@shared/rules/chat.ts'
import type { User } from '@/data/types'
import { isolate } from '@/lib/bidi'

/** The name of a conversation row (RC-spec §2): the group's name, or the other person's. */
export function conversationName(row: Pick<ConversationRowWire, 'kind' | 'name' | 'other'>, t: TFunction): string {
  if (row.kind === 'group') return row.name ?? ''
  return row.other?.displayName ?? t('feed.unknownAuthor')
}

/**
 * A system line ("Omar added Maya") as the text to show, from `chat.system.<kind>`: each person is named by id and isolated
 * so the name keeps its own direction inside the sentence. A person who is not in `users` shows as an unknown person. `lang` is
 * the UI language, for joining several targets ("Ana, Ben and Cy"). The thread's system lines and the list's previews share it.
 */
export function systemText(system: ChatSystem, users: readonly Pick<User, 'id' | 'displayName'>[], t: TFunction, lang: string): string {
  const byId = new Map(users.map((user) => [user.id, user.displayName]))
  const nameOf = (id: string | undefined) => isolate(((id !== undefined && byId.get(id)) || t('feed.unknownAuthor')) as string)
  const targets = (system.targetIds ?? []).map(nameOf)
  return t(`chat.system.${system.kind}`, {
    actor: nameOf(system.actorId),
    target: targets.length > 0 ? new Intl.ListFormat(lang, { type: 'conjunction' }).format(targets) : isolate(t('feed.unknownAuthor')),
    name: isolate(system.name ?? ''),
  })
}

/**
 * The one-line preview of a conversation's newest message (RC-spec §2), as the text to show. The server sends an i18n key
 * (`previewOf`, shared/rules/chat.ts): a text arrives ready (mentions already `@handle`), a system line names its people
 * by id (`system.actorId`, `system.targetIds`; `users` holds those it could find) and each name is isolated so it keeps its
 * own direction inside the sentence. A person who is not in `users` shows as an unknown person. `lang` is the UI language,
 * for joining several targets ("Ana, Ben and Cy").
 */
export function previewText(preview: ChatPreview, t: TFunction, lang: string): string {
  if (preview.key === 'chat.preview.text') return preview.text ?? ''
  if (preview.key === 'chat.preview.system' && preview.system) return systemText(preview.system, preview.users ?? [], t, lang)
  if (preview.key === 'chat.preview.photo') return t('chat.preview.photo')
  if (preview.key === 'chat.preview.code') return t('chat.preview.code')
  if (preview.key === 'chat.preview.sharedPost') return t('chat.preview.sharedPost')
  return t('chat.preview.deleted')
}

/** What assistive tech hears about a conversation besides its name and preview: the unread count, "Muted", "Online". */
export function rowStatus(row: Pick<ConversationRowWire, 'unread' | 'muted'>, online: boolean, t: TFunction): string {
  return [row.unread > 0 ? t('messages.unread', { count: row.unread }) : null, row.muted ? t('messages.muted') : null, online ? t('messages.online') : null]
    .filter(Boolean)
    .join('. ')
}
