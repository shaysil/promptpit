import { useId, useLayoutEffect, useRef, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { IncomingRequest } from '@shared/data-api.ts'
import { MAIN_ID } from '@/app/layouts/SkipLink'
import { BLEED } from '@/features/profile/styles'
import { FriendButton } from './FriendButton'
import { PersonCard } from './PersonCard'

/**
 * An answered request leaves the list and takes its buttons with it. If the focus was there (or was dropped when a
 * button was replaced), it goes on to `target()` instead of being lost.
 */
function useFocusHandover<T extends HTMLElement>(target: () => HTMLElement | null) {
  const ref = useRef<T>(null)
  const held = useRef(false)
  const next = useRef(target)
  useLayoutEffect(() => {
    const node = ref.current
    return () => {
      const active = document.activeElement
      const lost = !active || active === document.body || node?.contains(active)
      if (held.current && lost) next.current()?.focus({ preventScroll: true })
    }
  }, [])
  const onFocus = () => {
    held.current = true
  }
  return { ref, onFocus }
}

function RequestRow({ from, heading }: IncomingRequest & { heading: RefObject<HTMLHeadingElement | null> }) {
  const handover = useFocusHandover<HTMLLIElement>(() => heading.current)
  return (
    <li {...handover} className="min-w-0">
      <PersonCard
        person={from}
        className={BLEED}
        action={<FriendButton userId={from.id} name={from.displayName} quiet />}
      />
    </li>
  )
}

/** The requests waiting for an answer, at the top of People (SPEC §6.8). Render it only when there are some. */
export function RequestsList({ requests }: { requests: IncomingRequest[] }) {
  const { t } = useTranslation()
  const id = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  // The last one takes the whole section: then the focus goes to the page.
  const handover = useFocusHandover<HTMLElement>(() => document.getElementById(MAIN_ID))
  return (
    <section {...handover} aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} ref={heading} tabIndex={-1} className="text-name max-sm:px-1.5">
        {t('people.requests')}
      </h2>
      <ul className="flex flex-col gap-3 max-sm:gap-2">
        {requests.map((entry) => (
          <RequestRow key={entry.request.id} {...entry} heading={heading} />
        ))}
      </ul>
    </section>
  )
}
