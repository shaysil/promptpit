import type { ReactNode } from 'react'
import { Link } from 'react-router'

/** The line at the foot of the sign-in card (SIGN-IN.md §3): a muted lead-in, then a text link to the other page. */
export function SignInFooter({ lead, to, children }: { lead: string; to: string; children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-1.5 text-meta text-muted-foreground">
      {lead}
      <Link to={to} className="inline-flex h-11 items-center text-label text-brand-text hover:underline">
        {children}
      </Link>
    </p>
  )
}
