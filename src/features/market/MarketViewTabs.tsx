import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { MarketTab } from '@shared/market-api.ts'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TABS } from './params'

/**
 * All | Saved | My listings (MK-spec §5; the tab is `?tab=` in the address). `MarketTabs.tsx` is the other pair, Comments |
 * Reviews on a listing's page. The sort menu sits at the inline-end of the same row, as on the feed; `children` is the list.
 */
export function MarketViewTabs({ tab, onTab, aside, children }: { tab: MarketTab; onTab(tab: MarketTab): void; aside: ReactNode; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as MarketTab)} className="gap-3">
      <div className="flex items-stretch justify-between gap-4 border-b border-line max-sm:px-1.5">
        <TabsList aria-label={t('market.page.tabsLabel')} className="w-auto gap-5 border-b-0">
          {TABS.map((value) => (
            <TabsTrigger key={value} value={value}>
              {t(`market.page.tab.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="flex items-stretch">{aside}</div>
      </div>
      <TabsContent value={tab} className="flex flex-col gap-3 max-sm:gap-2">
        {children}
      </TabsContent>
    </Tabs>
  )
}
