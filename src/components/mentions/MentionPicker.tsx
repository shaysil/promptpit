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
  /** The list's tallest height in px (see `pickerMaxHeight`). */
  maxHeight: number
  /** The tenth mention is in: the rows are shown but cannot be picked. */
  atLimit: boolean
  /** Says why (the same text is in the status region for a screen reader). */
  limitHint: boolean
  onPick(user: User): void
  onHover(index: number): void
}

const ROW = 46 // a 44 px row and the 2 px gap
const CHROME = 14 // padding, border and the gap to the field
const HINT = 32

/** The tallest the list gets: 18 rem, or 40% of the visible screen. */
export const pickerMaxHeight = (viewport: number) => Math.min(288, viewport * 0.4)

/** Whether `rows` rows (and the limit hint) fit in `room` px: what is left under the field. */
export const pickerFits = (rows: number, maxHeight: number, hint: boolean, room: number) =>
  Math.min(rows * ROW, maxHeight) + CHROME + (hint ? HINT : 0) <= room

export const optionId = (id: string, index: number) => `${id}-option-${index}`

export function MentionPicker({ id, people, activeIndex, placement, maxHeight, atLimit, limitHint, onPick, onHover }: MentionPickerProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  return (
    <div
      className={cn(
        'absolute inset-x-0 z-20 overflow-hidden rounded-panel border border-line bg-bg p-1',
        placement === 'above' ? 'bottom-full mb-1' : 'top-full mt-1',
      )}
    >
      <ul
        id={id}
        role="listbox"
        aria-label={t('mentions.picker')}
        style={{ maxHeight }}
        className="m-0 flex list-none flex-col gap-0.5 overflow-y-auto p-0"
      >
        {people.map((person, index) => (
          <li
            key={person.id}
            id={optionId(id, index)}
            role="option"
            aria-selected={index === activeIndex}
            aria-disabled={atLimit || undefined}
            // The field keeps the focus: a click must not blur it.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(person)}
            onMouseMove={() => index !== activeIndex && onHover(index)}
            className={cn(
              'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-panel px-3 py-1.5 hover:bg-surface',
              index === activeIndex && 'bg-surface',
              atLimit && 'opacity-60',
            )}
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
      {limitHint ? (
        <p aria-hidden className="m-0 px-3 py-1.5 text-meta text-muted">
          {t('mentions.limit', { max: MAX_MENTIONS })}
        </p>
      ) : null}
    </div>
  )
}
