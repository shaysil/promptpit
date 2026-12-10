import type { ReactNode } from 'react'
import { Card } from '@/components/ui/card'
import { BLEED } from '@/features/profile/styles'
import { cn } from '@/lib/utils'

const headingOf = (id: string) => `${id}-title`

/**
 * One white card of Settings (NETWORK §2): a name (16 / 600), an optional line of explanation, then the section. `id`
 * is the section's anchor (SPEC §6.11); its heading takes the focus (`useSectionAnchor`), and `scroll-mt-20` keeps the
 * card clear of the sticky bars when scrolled to. On phones the cards are full-bleed, as on the other pages.
 */
export function SettingsSection({
  id,
  title,
  hint,
  children,
}: {
  id: string
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <Card as="section" id={id} aria-labelledby={headingOf(id)} className={cn(BLEED, 'scroll-mt-20')}>
      <h2 id={headingOf(id)} tabIndex={-1} className="text-name outline-none">
        {title}
      </h2>
      {hint ? <p className="mt-1 text-meta text-muted">{hint}</p> : null}
      {children ? <div className="mt-3">{children}</div> : null}
    </Card>
  )
}
