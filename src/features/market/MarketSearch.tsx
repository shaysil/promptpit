import { useEffect, useRef, useState, type Ref } from 'react'
import { SearchIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { MARKET } from '@shared/rules/market.ts'
import { Input } from '@/components/ui/input'
import { useUiDir } from '@/lib/useUiDir'
import { cleanQuery } from './params'

/**
 * The search field (MK-spec §5). The address holds the search: it changes `MARKET.searchDebounceMs` after the last key, so
 * one request goes out for a burst of typing, and Enter sends it at once. A search that changes from outside (Clear filters,
 * Back) shows in the field. Over-long text is cut by `cleanQuery`, never refused while typing.
 */
export function MarketSearch({ q, onSearch, inputRef }: { q: string | undefined; onSearch(q: string | undefined): void; inputRef?: Ref<HTMLInputElement> }) {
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
  function send(text: string) {
    const next = cleanQuery(text)
    if (next === sent.current) return
    sent.current = next
    notify.current(next)
  }
  useEffect(() => {
    if (cleanQuery(draft) === sent.current) return
    const timer = setTimeout(() => send(draft), MARKET.searchDebounceMs)
    return () => clearTimeout(timer)
  }, [draft])
  return (
    <form
      role="search"
      className="relative"
      onSubmit={(event) => {
        event.preventDefault()
        send(draft)
      }}
    >
      <SearchIcon aria-hidden className="pointer-events-none absolute inset-y-0 start-4 my-auto size-4 text-muted" />
      {/* Padded on both sides: what is typed may run the other way from the page. Empty, the hint follows the page. */}
      <Input
        ref={inputRef}
        type="search"
        dir={draft ? 'auto' : uiDir}
        aria-label={t('market.page.searchLabel')}
        placeholder={t('market.page.searchPlaceholder')}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className="px-11"
      />
    </form>
  )
}
