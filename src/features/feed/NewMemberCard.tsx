import { TerminalIcon } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useBreakpoint } from '@/app/useBreakpoint'
import { useOverlay } from '@/app/overlay'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useCurrentUser, usePostCounts } from '@/data'
import { Mascot } from '@/design/Mascot'
import { BLEED } from '@/features/profile/styles'
import { cn } from '@/lib/utils'
import { useFeedHasPit } from './feed-pit'

/**
 * Whether to welcome the signed-in person (MASCOT.md §4): they have shared no prompt and no project yet, read from the
 * counts the profile summary already uses (they are invalidated by every post, so the card goes with the first one,
 * with no reload). Nothing is stored and nothing is shown until the counts are known. It steps aside while the feed
 * column shows a Pit of its own: Pit is never twice on a screen.
 */
export function useShowNewMemberCard(): boolean {
  const me = useCurrentUser()
  const counts = usePostCounts(me?.id)
  const feedHasPit = useFeedHasPit()
  const known = counts.status === 'ready' ? counts.data : undefined
  return !feedHasPit && known !== undefined && known.prompts === 0 && known.projects === 0
}

/**
 * The new-member card on home. `side` is the side column from 1120 px: a `--brand-soft` panel with Pit standing at its
 * bottom edge, the text and a full-width button. `inline` is the feed column below that: Pit 88 px at the start, the
 * text and the button beside it. The button is home's one primary action while the card shows.
 */
export function NewMemberCard({ layout }: { layout: 'side' | 'inline' }) {
  const { t } = useTranslation()
  const id = useId()
  const { overlay, open } = useOverlay()
  const navigate = useNavigate()
  const phone = useBreakpoint() === 'phone'
  const show = useShowNewMemberCard()
  if (!show) return null
  // Like the composer card's Prompt shortcut: the dialog from 640 px; on phones the composer is its own screen.
  const compose = () => {
    if (phone) void navigate('/compose?type=prompt')
    else if (overlay?.view !== 'compose') open({ view: 'compose', type: 'prompt' })
  }
  const text = (
    <div className="flex flex-col gap-1">
      <h2 id={id} className="text-name">
        {t('feed.start.title')}
      </h2>
      <p className="text-meta text-muted">{t('feed.start.body')}</p>
    </div>
  )
  const action = (className?: string) => (
    <Button className={className} aria-haspopup={phone ? undefined : 'dialog'} onClick={compose}>
      <TerminalIcon aria-hidden />
      {t('feed.start.action')}
    </Button>
  )
  if (layout === 'side') {
    return (
      <Card as="section" aria-labelledby={id} className="flex flex-col gap-3 p-4">
        <div aria-hidden className="flex h-[140px] items-end justify-center overflow-hidden rounded-panel bg-brand-soft pt-1.5">
          <Mascot expression="wave-card" size={132} className="block" />
        </div>
        {text}
        {action('w-full')}
      </Card>
    )
  }
  return (
    <Card as="section" aria-labelledby={id} className={cn(BLEED, 'mb-3 flex items-center gap-3 p-4 max-sm:mt-2 max-sm:mb-2')}>
      <Mascot expression="wave-card" size={88} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        {text}
        {action()}
      </div>
    </Card>
  )
}
