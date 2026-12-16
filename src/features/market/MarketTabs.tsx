import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ReviewsTab } from './ReviewsTab'

export type MarketTab = 'comments' | 'reviews'

/**
 * Comments | Reviews under a listing's post (MK-spec §5). `#reviews` in the address opens Reviews (the post page sets the tab);
 * `comments` is the post page's comment list and field, given as it is.
 */
export function MarketTabs({
  postId,
  isAuthor,
  tab,
  onTab,
  comments,
}: {
  postId: string
  isAuthor: boolean
  tab: MarketTab
  onTab(tab: MarketTab): void
  comments: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as MarketTab)}>
      <TabsList aria-label={t('market.tabs.label')}>
        <TabsTrigger value="comments">{t('market.tabs.comments')}</TabsTrigger>
        <TabsTrigger value="reviews">{t('market.tabs.reviews')}</TabsTrigger>
      </TabsList>
      <TabsContent value="comments" className="flex flex-col gap-3">
        {comments}
      </TabsContent>
      <TabsContent value="reviews">
        <ReviewsTab postId={postId} isAuthor={isAuthor} />
      </TabsContent>
    </Tabs>
  )
}
