import { useId, type ReactNode, type Ref } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import { Link } from 'react-router'
import { Card } from '@/components/ui/card'

interface SideCardProps {
  title: string
  headingRef?: Ref<HTMLHeadingElement>
  /** The text link at the foot. */
  more: { to: string; label: string }
  children: ReactNode
}

/** One card of the home side column: a heading, its rows and a text link at the foot (NETWORK §5). */
export function SideCard({ title, headingRef, more, children }: SideCardProps) {
  const id = useId()
  return (
    <Card as="section" aria-labelledby={id} className="flex flex-col gap-2 py-3.5">
      <h2 id={id} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-name">
        {title}
      </h2>
      {children}
      <Link to={more.to} className="-mb-2.5 inline-flex h-11 min-w-11 items-center gap-0.5 self-start text-label text-brand-text">
        {more.label}
        <ChevronRightIcon aria-hidden className="size-4 rtl:-scale-x-100" />
      </Link>
    </Card>
  )
}
