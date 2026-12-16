import { useEffect, useRef, useState } from 'react'
import { SearchIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { MARKET } from '@shared/rules/market.ts'
import { Input } from '@/components/ui/input'
import { useUiDir } from '@/lib/useUiDir'
import { cleanQuery } from './params'

/**
 * The search field (MK-spec §5). The address holds the search: it changes `MARKET.searchDebounceMs` after the last key, so
 * one request goes out for a burst of typing. A search that changes from outside (Clear filters, Back) shows in the field.
 */
export function MarketSearch({ q, onSearch }: { q: string | undefined; onSearch(q: string | undefined): void }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const [draft, setDraft] = useState(q ?? '')
  const sent = useRef(q)
  const notify = useRef(onSearch)
  useEffect(() => {
    notify.current = onSearch
  })
  useEffect(() => {
    if (q === sent.current) return
    sent.current = q
    setDraft(q ?? '')
  }, [q])
  useEffect(() => {
    const next = cleanQuery(draft)
    if (next === sent.current) return
    const timer = setTimeout(() => {
      sent.current = next
      notify.current(next)
    }, MARKET.searchDebounceMs)
    return () => clearTimeout(timer)
  }, [draft])
  return (
    <div className="relative">
      <SearchIcon aria-hidden className="pointer-events-none absolute inset-y-0 start-4 my-auto size-4 text-muted" />
      {/* Padded on both sides: what is typed may run the other way from the page. Empty, the hint follows the page. */}
      <Input
        type="search"
        dir={draft ? 'auto' : uiDir}
        aria-label={t('market.page.searchLabel')}
        placeholder={t('market.page.searchPlaceholder')}
        value={draft}
        maxLength={MARKET.qMax}
        onChange={(event) => setDraft(event.target.value)}
        className="px-11"
      />
    </div>
  )
}
