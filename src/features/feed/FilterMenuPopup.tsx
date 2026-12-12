// The filter menu of FeedControls: loaded on the first touch of its button, not with the feed (SPEC §10.2).
import { ChevronDownIcon } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useFirstOpenFocus, type MenuOpenHint } from '@/components/menu-open'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { FeedFilter, FeedTab } from '@/data/types'
import { FILTERS, homeHref } from './params'

export default function FilterMenuPopup({
  tab,
  filter,
  trigger,
  hint,
  filterName,
}: {
  tab: FeedTab
  filter: FeedFilter
  trigger: { type: 'button'; 'aria-label': string; className: string }
  hint?: MenuOpenHint
  filterName(value: FeedFilter): string
}) {
  const navigate = useNavigate()
  const afterOpen = useFirstOpenFocus(hint)
  return (
    // Opened at once: it loads because the person pressed the button.
    <DropdownMenu defaultOpen onOpenChangeComplete={afterOpen}>
      <DropdownMenuTrigger render={<button {...trigger} />}>
        {filterName(filter)}
        <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuRadioGroup value={filter} onValueChange={(value) => void navigate(homeHref(tab, value as FeedFilter))}>
          {FILTERS.map((value) => (
            <DropdownMenuRadioItem key={value} value={value} closeOnClick className="min-h-11">
              {filterName(value)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
