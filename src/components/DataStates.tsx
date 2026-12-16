import type { ReactNode } from 'react'
import { WifiOffIcon, RotateCwIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Mascot, type PitExpression } from '@/design/Mascot'
import { cn } from '@/lib/utils'

/** Pit's width in px inside a card or tab panel (MASCOT.md §3); on a page it is 170 px, 200 px from 640 px. */
const IN_CARD_PIT = 120

interface PitStateProps {
  mascot: PitExpression
  title: ReactNode
  /** Props for the title paragraph (a `role="alert"` for a failure). */
  titleProps?: { role?: 'alert' }
  hint?: ReactNode
  /** The next step (primary) or Retry (secondary); at most one is the intent, see MASCOT.md §3. */
  actions?: ReactNode
  inCard?: boolean
  role?: 'status' | 'alert'
  /** The title is the screen's one h1 (a page of its own, such as not found). */
  heading?: boolean
}

/**
 * MASCOT.md §3: a centred column of Pit, a title (18 / 600), one line of explanation (16, `--muted`, 300 px at most)
 * and the action. Pit is decorative; the text carries the message.
 */
function PitState({ mascot, title, titleProps, hint, actions, inCard = false, role, heading = false }: PitStateProps) {
  const Title = heading ? 'h1' : 'p'
  return (
    <div
      role={role}
      className={cn('flex flex-col items-center text-center', inCard ? 'gap-4 p-8' : 'gap-5 px-8 pt-6 pb-10')}
    >
      <Mascot
        expression={mascot}
        size={inCard ? IN_CARD_PIT : 170}
        className={inCard ? undefined : 'h-auto w-[170px] sm:w-[200px]'}
      />
      <div className="flex max-w-[300px] flex-col gap-1.5">
        <Title className="m-0 text-heading" {...(heading ? undefined : titleProps)}>
          {/* An h1 keeps its heading role: the alert is the span inside it (a screen reader still announces it). */}
          {heading && titleProps?.role ? <span role={titleProps.role}>{title}</span> : title}
        </Title>
        {hint ? <p className="m-0 text-body text-muted">{hint}</p> : null}
      </div>
      {actions ? <div className="flex flex-col items-center gap-1">{actions}</div> : null}
    </div>
  )
}

function RetryButton({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <Button variant="secondary" onClick={onRetry}>
      <RotateCwIcon aria-hidden />
      {t('states.retry')}
    </Button>
  )
}

/**
 * A list or screen with nothing in it (MASCOT.md §3). With `mascot` it is Pit, the title, the explanation and the
 * action; without, the plain muted line it was before, with the action under it.
 */
export function EmptyState({
  mascot,
  title,
  hint,
  action,
  inCard,
  heading,
}: {
  mascot?: PitExpression
  title: ReactNode
  hint?: ReactNode
  action?: ReactNode
  inCard?: boolean
  heading?: boolean
}) {
  if (mascot) return <PitState mascot={mascot} title={title} hint={hint} actions={action} inCard={inCard} heading={heading} />
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-8 text-center">
      <p className="m-0 text-muted">{title}</p>
      {hint ? <p className="m-0 text-muted">{hint}</p> : null}
      {action}
    </div>
  )
}

/**
 * A data screen with no connection (SPEC §6.13): a clear message instead of stale data. With `mascot` it is Pit, the
 * title and the hint, plus Retry when `onRetry` is given; without, the plain notice.
 */
export function OfflineState({
  mascot,
  onRetry,
  inCard,
  extra,
  heading,
}: {
  mascot?: PitExpression
  onRetry?: () => void
  inCard?: boolean
  /** A secondary way out under Retry (the route error page's Back to feed); only with `mascot`. */
  extra?: ReactNode
  /** The title is the screen's one h1: a route that failed to load has no page title of its own (WCAG 2.4.6). */
  heading?: boolean
}) {
  const { t } = useTranslation()
  if (mascot) {
    return (
      <PitState
        mascot={mascot}
        role="status"
        title={t('states.offline')}
        hint={t('states.offlineHint')}
        actions={
          onRetry || extra ? (
            <>
              {onRetry ? <RetryButton onRetry={onRetry} /> : null}
              {extra}
            </>
          ) : null
        }
        inCard={inCard}
        heading={heading}
      />
    )
  }
  return (
    <div role="status" className="flex flex-col items-center gap-3 px-4 py-12 text-center text-muted">
      <WifiOffIcon aria-hidden className="size-8" />
      <p>{t('states.offline')}</p>
    </div>
  )
}

/** A read that failed, with Retry. With `mascot` it is laid out as Pit, the title and Retry. */
export function ErrorState({
  onRetry,
  mascot,
  inCard,
  extra,
  heading,
}: {
  onRetry: () => void
  mascot?: PitExpression
  inCard?: boolean
  /** A secondary way out under Retry (the route error page's Back to feed); only with `mascot`. */
  extra?: ReactNode
  /** The title is the screen's one h1: a route that failed to load has no page title of its own (WCAG 2.4.6). */
  heading?: boolean
}) {
  const { t } = useTranslation()
  if (mascot) {
    return (
      <PitState
        mascot={mascot}
        title={t('states.loadError')}
        titleProps={{ role: 'alert' }}
        actions={
          <>
            <RetryButton onRetry={onRetry} />
            {extra}
          </>
        }
        inCard={inCard}
        heading={heading}
      />
    )
  }
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <p role="alert">{t('states.loadError')}</p>
      <Button variant="secondary" onClick={onRetry}>
        {t('states.retry')}
      </Button>
    </div>
  )
}
