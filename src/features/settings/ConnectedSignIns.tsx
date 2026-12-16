import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useData, useSocialProviders, type DataState, type SocialProvider } from '@/data'
import { useConnectedProviders } from '@/data/screen-hooks'
import { GoogleLogo } from '@/design/GoogleLogo'
import { FormError } from '@/features/auth-ui/form'
import { useSocialStart } from '@/features/auth-ui/useSocialStart'
import { BLEED } from '@/features/profile/styles'

const PROVIDERS = {
  github: { Logo: GitHubLogo, name: 'settings.connected.github' },
  google: { Logo: GoogleLogo, name: 'settings.connected.google' },
} as const

/** The sign-ins connected to this account, and Connect for the others (SPEC §6.11). No providers, no card. */
export function ConnectedSignIns() {
  const providers = useSocialProviders()
  // Nothing while loading, so a server without providers never flashes a card.
  if (providers.status === 'loading' || providers.data?.length === 0) return null
  return <ConnectedCard providers={providers} />
}

function ConnectedCard({ providers }: { providers: DataState<SocialProvider[]> }) {
  const { t } = useTranslation()
  const { session } = useData()
  const headingId = useId()
  const connected = useConnectedProviders()
  const { pick, pending, error } = useSocialStart(
    () => undefined,
    (provider) => session.startConnect(provider),
  )
  const status = providers.status === 'ready' ? connected.status : providers.status
  const retry = () => {
    providers.refetch()
    connected.refetch()
  }

  return (
    <Card as="section" aria-labelledby={headingId} className={BLEED}>
      <h2 id={headingId} className="text-name">
        {t('settings.connected.title')}
      </h2>
      <p className="mt-1 text-meta text-muted">{t('settings.connected.hint')}</p>
      {/* FormError stays mounted to be announced; only a message gets the space. */}
      <div className={error ? 'mt-2' : undefined}>
        <FormError message={error} />
      </div>
      {status === 'offline' ? (
        <OfflineState />
      ) : status === 'error' ? (
        <ErrorState onRetry={retry} />
      ) : status === 'loading' ? (
        <div role="status" aria-label={t('auth.loading')} className="mt-3">
          <Skeleton className="h-11 w-full rounded-panel" />
        </div>
      ) : (
        <ul className="mt-2">
          {providers.data?.map((provider) => {
            const { Logo, name } = PROVIDERS[provider]
            return (
              <li key={provider} className="flex min-h-14 items-center gap-3 border-t border-line py-2 first:border-t-0">
                <Logo className="size-4.5" />
                <span className="min-w-0 flex-1 text-label">{t(name)}</span>
                {connected.data?.includes(provider) ? (
                  <span className="text-label text-success">{t('settings.connected.on')}</span>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={t('settings.connected.connectNamed', { provider: t(name) })}
                    // Held with `aria-disabled`, so the focus stays on it.
                    disabled={pending}
                    focusableWhenDisabled
                    className="aria-disabled:opacity-50 aria-disabled:hover:bg-bg"
                    onClick={() => void pick(provider)}
                  >
                    {t('settings.connected.connect')}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
