import { useTranslation } from 'react-i18next'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { SocialProvider } from '@/data'
import { GoogleLogo } from '@/design/GoogleLogo'

// The brand name is the visible label and is not translated (SIGN-IN.md §7); the accessible name is the full string.
const PROVIDERS = {
  github: { Logo: GitHubLogo, name: 'GitHub', label: 'auth.social.github' },
  google: { Logo: GoogleLogo, name: 'Google', label: 'auth.social.google' },
} as const

/**
 * The "or" divider and the provider buttons under the form's own button (SPEC §6.2, SIGN-IN.md §3): one row of equal
 * secondary buttons, each with the logo and the brand name, named "Continue with ...". Nothing at all when no provider
 * is set up. While the list is `loading`, their place is held, so nothing under them moves when they arrive. With
 * `onRetry` the list could not be read, and asking again is all there is to offer.
 */
export function SocialButtons({
  providers,
  loading = false,
  onRetry,
  pending,
  onPick,
}: {
  providers: SocialProvider[]
  loading?: boolean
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
      <div data-slot="social-placeholder" aria-hidden="true" className="grid grid-cols-2 gap-x-3 gap-y-4">
        {/* The divider's line. */}
        <div className="col-span-2 text-meta">{' '}</div>
        <Skeleton className="h-12 rounded-pill" />
        <Skeleton className="h-12 rounded-pill" />
      </div>
    )
  }
  if (providers.length === 0) return null
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 text-meta text-muted-foreground before:flex-1 before:border-t before:border-line after:flex-1 after:border-t after:border-line">
        {t('auth.social.or')}
      </div>
      <div className="flex gap-3">
        {providers.map((provider) => {
          const { Logo, name, label } = PROVIDERS[provider]
          return (
            <Button
              key={provider}
              type="button"
              variant="secondary"
              size="lg"
              aria-label={t(label)}
              // Held with `aria-disabled`: a browser drops the focus of a button the moment it is `disabled`.
              disabled={pending}
              focusableWhenDisabled
              className="min-w-0 flex-1 gap-2.5 px-3 aria-disabled:opacity-50 aria-disabled:hover:bg-bg"
              onClick={() => onPick(provider)}
            >
              <Logo className="size-4.5" />
              <span className="truncate">{name}</span>
            </Button>
          )
        })}
      </div>
    </div>
  )
}
