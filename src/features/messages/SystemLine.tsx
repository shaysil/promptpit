import { useTranslation } from 'react-i18next'
import type { ChatSystem } from '@shared/rules/chat.ts'
import type { User } from '@/data/types'
import { useUiDir } from '@/lib/useUiDir'
import { systemText } from './preview'

/**
 * A system line of a group ("Omar added Maya", RC-spec §5): centred, muted, one sentence from `chat.system.<kind>`. The
 * sentence is the UI's own copy, so it takes the UI's direction, not the letter rule; each name inside it is isolated.
 * `people` are the members, former ones included, so every name can be found.
 */
export function SystemLine({ system, people }: { system: ChatSystem; people: readonly User[] }) {
  const { t, i18n } = useTranslation()
  const dir = useUiDir()
  return (
    <p data-slot="system-line" dir={dir} className="m-0 text-center text-small text-muted">
      {systemText(system, people, t, i18n.language)}
    </p>
  )
}
