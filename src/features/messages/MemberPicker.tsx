import { useId, useMemo, useState } from 'react'
import { CheckIcon, SearchIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { Input } from '@/components/ui/input'
import type { User } from '@/data/types'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

interface MemberPickerProps {
  /** The people to choose from (the person's friends). */
  friends: readonly User[]
  selected: ReadonlySet<string>
  onToggle(userId: string): void
  /** The most people that can be chosen. Once that many are, the others cannot be ticked, and `fullText` says why. */
  max: number
  fullText: string
}

/** True when `person` matches what was typed: any part of the name or the handle, in any case. */
function matches(person: User, query: string): boolean {
  const q = query.trim().toLocaleLowerCase()
  return q === '' || person.displayName.toLocaleLowerCase().includes(q) || person.handle.toLocaleLowerCase().includes(q)
}

/**
 * A searchable list of friends to tick (RC-spec §5): the new-group form and "Add people" share it. Each row is one checkbox, so
 * a keyboard or screen reader person ticks it with Space; a name takes its direction from the letter rule and the handle is
 * always left to right. Rows that would go over `max` are `aria-disabled` and ignore a click (so they stay in the tab order and the line that says the group is full can be reached).
 */
export function MemberPicker({ friends, selected, onToggle, max, fullText }: MemberPickerProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const [query, setQuery] = useState('')
  const noteId = useId()
  const shown = useMemo(() => friends.filter((friend) => matches(friend, query)), [friends, query])
  const full = selected.size >= max
  return (
    <div data-slot="member-picker" className="flex flex-col gap-3">
      <div className="relative">
        <SearchIcon aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
        <Input
          type="search"
          dir="auto"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t('chat.newGroup.search')}
          placeholder={t('chat.newGroup.search')}
          className="ps-10"
        />
      </div>
      <p id={noteId} role="status" className="m-0 flex flex-wrap gap-x-3 text-meta text-muted">
        <span>{t('chat.newGroup.selected', { count: selected.size })}</span>
        {full ? <span>{fullText}</span> : null}
      </p>
      {shown.length === 0 ? (
        <p className="m-0 py-4 text-center text-body text-muted">{t('chat.newGroup.noMatch')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {shown.map((friend) => {
            const on = selected.has(friend.id)
            const blocked = !on && full
            return (
              <li key={friend.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  aria-disabled={blocked || undefined}
                  aria-describedby={blocked ? noteId : undefined}
                  onClick={() => !blocked && onToggle(friend.id)}
                  className={cn(
                    'flex min-h-14 w-full items-center gap-3 rounded-panel px-2 text-start transition-colors hover:bg-surface aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
                    on && 'bg-brand-soft hover:bg-brand-soft',
                  )}
                >
                  <Avatar name={friend.displayName} handle={friend.handle} {...avatarSources(friend)} size={38} decorative />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span dir={textDirection(friend.displayName, uiDir)} className="truncate text-label">
                      {friend.displayName}
                    </span>
                    <span dir="ltr" className="truncate text-start font-mono text-code text-muted">
                      @{friend.handle}
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className={cn('flex size-6 shrink-0 items-center justify-center rounded-panel border border-line-strong', on && 'border-brand-mark bg-brand-mark text-bg')}
                  >
                    {on ? <CheckIcon className="size-4" /> : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
