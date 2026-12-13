// The people picker of the mention input (IM-spec §4): a listbox of up to 6 people, each with avatar, name and `@handle`. The
// textarea owns the focus (ARIA combobox); this list is only shown, and `aria-activedescendant` on the textarea names the
// highlighted option. Pointer picks keep the focus in the field (mousedown is cancelled).
import { useTranslation } from 'react-i18next'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { MAX_MENTIONS } from '@shared/rules/mentions.ts'
import { Avatar } from '@/components/Avatar'
import type { User } from '@/data'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

interface MentionPickerProps {
  /** Ids: the listbox id, and the prefix of each option's id. */
  id: string
  people: readonly User[]
  activeIndex: number
  /** Where it opens: above the field when there is no room below (a phone's keyboard covers the lower part of the screen). */
  placement: 'above' | 'below'
  /** The tenth mention is in: an 11th is refused, and this says why. */
  limitHint: boolean
  onPick(user: User): void
  onHover(index: number): void
}

export const optionId = (id: string, index: number) => `${id}-option-${index}`

export function MentionPicker({ id, people, activeIndex, placement, limitHint, onPick, onHover }: MentionPickerProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  return (
    <div
      className={cn(
        'absolute inset-x-0 z-20 overflow-hidden rounded-panel border border-line bg-panel p-1 dark:bg-surface',
        placement === 'above' ? 'bottom-full mb-1' : 'top-full mt-1',
      )}
    >
      <ul
        id={id}
        role="listbox"
        aria-label={t('mentions.picker')}
        className="m-0 flex max-h-[min(18rem,40dvh)] list-none flex-col gap-0.5 overflow-y-auto p-0"
      >
        {people.map((person, index) => (
          <li
            key={person.id}
            id={optionId(id, index)}
            role="option"
            aria-selected={index === activeIndex}
            data-active={index === activeIndex || undefined}
            // The field keeps the focus: a click must not blur it.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(person)}
            onMouseMove={() => index !== activeIndex && onHover(index)}
            className="flex min-h-11 cursor-default items-center gap-2.5 rounded-panel px-2 py-1.5 data-active:bg-brand-soft"
          >
            <Avatar name={person.displayName} handle={person.handle} {...avatarSources(person)} size={28} decorative />
            <span dir={textDirection(person.displayName, uiDir)} className="min-w-0 flex-1 truncate text-label text-ink">
              {person.displayName}
            </span>
            <span dir="ltr" className="shrink-0 text-code text-muted">
              @{person.handle}
            </span>
          </li>
        ))}
      </ul>
      <p role="status" className={limitHint ? 'm-0 px-2 py-1.5 text-meta text-muted' : 'sr-only'}>
        {limitHint ? t('mentions.limit', { max: MAX_MENTIONS }) : null}
      </p>
    </div>
  )
}
