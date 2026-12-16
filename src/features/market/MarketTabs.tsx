import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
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
  const { hash } = useLocation()
  const wrapper = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)
  // `#reviews` brings the tabs into view once, when the Reviews tab is shown.
  useEffect(() => {
    if (hash !== '#reviews' || tab !== 'reviews' || scrolled.current) return
    scrolled.current = true
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    wrapper.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
  }, [hash, tab])
  return (
    <div id="reviews" ref={wrapper} className="scroll-mt-20">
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
    </div>
  )
}
