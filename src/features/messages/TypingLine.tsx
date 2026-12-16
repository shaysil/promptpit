import { useTranslation } from 'react-i18next'
import { useTyping } from '@/data/chat-hooks'
import type { User } from '@/data/types'
import { isolate } from '@/lib/bidi'
import { useUiDir } from '@/lib/useUiDir'

/** The line for a conversation: the people typing now (live events), not me, by name. Only this line re-renders as people type. */
export function LiveTypingLine({ conversationId, meId, people }: { conversationId?: string; meId: string; people: ReadonlyMap<string, User> }) {
  const { t } = useTranslation()
  const ids = useTyping(conversationId)
  return <TypingLine names={ids.filter((id) => id !== meId).map((id) => people.get(id)?.displayName ?? t('feed.unknownAuthor'))} />
}

/**
 * "Omar is typing…", "Omar and Maya are typing…", "Several people are typing…" for 3 or more (RC-spec §4). `names` are the
 * people typing now, not the signed-in person. The polite region stays in the page when nobody types, so the first line is
 * announced, and keeps its height so the list above it does not move. The line is the UI's own sentence: it takes the UI's
 * direction, and each name is isolated so a Latin name in a Hebrew sentence keeps its order.
 */
export function TypingLine({ names }: { names: readonly string[] }) {
  const { t } = useTranslation()
  const dir = useUiDir()
  const text =
    names.length === 0
      ? ''
      : names.length === 1
        ? t('chat.typing.one', { name: isolate(names[0]!) })
        : names.length === 2
          ? t('chat.typing.two', { first: isolate(names[0]!), second: isolate(names[1]!) })
          : t('chat.typing.many')
  return (
    <p role="status" data-slot="typing-line" dir={dir} className="m-0 min-h-6 px-4 py-0.5 text-small text-muted">
      {text}
    </p>
  )
}
