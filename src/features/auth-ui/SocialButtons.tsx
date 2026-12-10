import { useTranslation } from 'react-i18next'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { SocialProvider } from '@/data'
import { GoogleLogo } from '@/design/GoogleLogo'

const PROVIDERS = {
  github: { Logo: GitHubLogo, label: 'auth.social.github' },
  google: { Logo: GoogleLogo, label: 'auth.social.google' },
} as const

/**
 * The provider buttons and the "or" between them and the form (SPEC §6.2): under them, or over them when they are
 * `below` the form. Nothing at all when no provider is set up. While the list is `loading`, their place is held:
 * buttons put in above the form later would arrive under a tap meant for a field. With `onRetry` the list could not be
 * read, and asking again is all there is to offer.
 */
export function SocialButtons({
  providers,
  loading = false,
  below = false,
  onRetry,
  pending,
  onPick,
}: {
  providers: SocialProvider[]
  loading?: boolean
  below?: boolean
  onRetry?: () => void
  pending: boolean
  onPick: (provider: SocialProvider) => void
}) {
  const { t } = useTranslation()
  if (onRetry) {
    return (
      <Button type="button" variant="text" onClick={onRetry}>
        {t('auth.social.retry')}
      </Button>
    )
  }
  if (loading) {
    return (
      <div data-slot="social-placeholder" aria-hidden="true" className="flex flex-col gap-4">
        <Skeleton className="h-12 rounded-pill" />
        <Skeleton className="h-12 rounded-pill" />
        {/* The divider's line. */}
        <div className="text-meta">{'\u00a0'}</div>
      </div>
    )
  }
  if (providers.length === 0) return null
  const divider = (
    <div className="flex items-center gap-3 text-meta text-muted-foreground before:flex-1 before:border-t before:border-line after:flex-1 after:border-t after:border-line">
      {t('auth.social.or')}
    </div>
  )
  return (
    <div className="flex flex-col gap-4">
      {below ? divider : null}
      {providers.map((provider) => {
        const { Logo, label } = PROVIDERS[provider]
        return (
          <Button
            key={provider}
            type="button"
            variant="secondary"
            size="lg"
            // Held with `aria-disabled`: a browser drops the focus of a button the moment it is `disabled`.
            disabled={pending}
            focusableWhenDisabled
            className="aria-disabled:opacity-50 aria-disabled:hover:bg-bg"
            onClick={() => onPick(provider)}
          >
            <Logo className="size-4.5" />
            {t(label)}
          </Button>
        )
      })}
      {below ? null : divider}
    </div>
  )
}
