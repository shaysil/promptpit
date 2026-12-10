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
 * The provider buttons and the "or" under them (SPEC §6.2). Nothing at all when no provider is set up. While the list
 * is `loading`, their place is held: buttons put in above the form later would arrive under a tap meant for a field.
 */
export function SocialButtons({
  providers,
  loading = false,
  pending,
  onPick,
}: {
  providers: SocialProvider[]
  loading?: boolean
  pending: boolean
  onPick: (provider: SocialProvider) => void
}) {
  const { t } = useTranslation()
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
  return (
    <div className="flex flex-col gap-4">
      {providers.map((provider) => {
        const { Logo, label } = PROVIDERS[provider]
        return (
          <Button
            key={provider}
            type="button"
            variant="secondary"
            size="lg"
            disabled={pending}
            onClick={() => onPick(provider)}
          >
            <Logo className="size-4.5" />
            {t(label)}
          </Button>
        )
      })}
      <div className="flex items-center gap-3 text-meta text-muted-foreground before:flex-1 before:border-t before:border-line after:flex-1 after:border-t after:border-line">
        {t('auth.social.or')}
      </div>
    </div>
  )
}
