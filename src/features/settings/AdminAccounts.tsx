import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccounts, useData, type AccountSummary } from '@/data'
import { authErrorKey } from '@/features/auth-ui/auth-error'
import { isolate } from '@/lib/bidi'
import { useUiDir } from '@/lib/useUiDir'
import { ResetPasswordDialog } from './ResetPasswordDialog'

/** Every real account, with Reset password and Block (SPEC §6.12). Render it for the admin only. */
export function AdminAccounts({ myId }: { myId: string }) {
  const { t } = useTranslation()
  const headingId = useId()
  const accounts = useAccounts()
  return (
    <Card as="section" aria-labelledby={headingId}>
      <h2 id={headingId} className="text-name">
        {t('settings.accounts.title')}
      </h2>
      <p className="mt-1 text-meta text-muted">{t('settings.accounts.hint')}</p>
      {accounts.status === 'offline' ? (
        <OfflineState />
      ) : accounts.status === 'error' ? (
        <ErrorState onRetry={accounts.refetch} />
      ) : accounts.status === 'loading' ? (
        <div role="status" aria-label={t('auth.loading')} className="mt-3 flex flex-col gap-3">
          <Skeleton className="h-12 w-full rounded-panel" />
          <Skeleton className="h-12 w-full rounded-panel" />
        </div>
      ) : (
        <ul className="mt-2">
          {accounts.data?.map((account) => (
            <AccountRow key={account.userId} account={account} own={account.userId === myId} />
          ))}
        </ul>
      )}
    </Card>
  )
}

/** The buttons wrap under the name when the row is too narrow for both. Your own row has none. */
function AccountRow({ account, own }: { account: AccountSummary; own: boolean }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const { admin } = useData()
  const [confirming, setConfirming] = useState(false)
  // `round` gives each opening of the reset dialog a fresh form.
  const [reset, setReset] = useState({ open: false, round: 0 })
  const running = useRef(false)
  const [unblocking, setUnblocking] = useState(false)
  const { userId, displayName, handle, email, hasPassword, blocked } = account
  const name = isolate(displayName)

  // Unblock asks nothing first. One request however fast the presses are.
  const unblock = async () => {
    if (running.current) return
    running.current = true
    setUnblocking(true)
    try {
      await admin.setBlocked(userId, false)
    } catch (error) {
      toast.error(t(authErrorKey(error)))
    }
    running.current = false
    setUnblocking(false)
  }

  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-line py-3 first:border-t-0">
      {/* Wide enough a basis that on a phone the buttons go under, and the email keeps the row. */}
      <div className="flex min-w-0 flex-1 basis-72 items-center gap-3">
        <Avatar name={displayName} handle={handle ?? undefined} size={38} decorative />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5">
            <span dir={textDirection(displayName, uiDir)} className="max-w-full text-label break-words">
              {displayName}
            </span>
            {blocked ? <Badge variant="danger">{t('settings.accounts.blocked')}</Badge> : null}
          </div>
          {/* `rtl:text-end` of a left-to-right line is the row's own start in Hebrew. */}
          <span dir="ltr" className="block truncate font-mono text-code text-muted rtl:text-end">
            {email}
          </span>
        </div>
      </div>
      {own ? null : (
        <div className="ms-auto flex flex-wrap justify-end gap-x-2 gap-y-3">
          {hasPassword ? (
            <Button
              variant="secondary"
              size="sm"
              aria-label={t('settings.accounts.resetNamed', { name })}
              onClick={() => setReset(({ round }) => ({ open: true, round: round + 1 }))}
            >
              {t('settings.accounts.reset')}
            </Button>
          ) : null}
          <Button
            variant={blocked ? 'secondary' : 'destructive'}
            size="sm"
            aria-label={t(blocked ? 'settings.accounts.unblockNamed' : 'settings.accounts.blockNamed', { name })}
            aria-disabled={unblocking || undefined}
            className="aria-disabled:opacity-50"
            onClick={() => (blocked ? void unblock() : setConfirming(true))}
          >
            {t(blocked ? 'settings.accounts.unblock' : 'settings.accounts.block')}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        tone="danger"
        title={t('settings.accounts.blockTitle', { name })}
        body={t('settings.accounts.blockBody')}
        confirmLabel={t('settings.accounts.block')}
        onConfirm={() => admin.setBlocked(userId, true)}
        onOpenChange={setConfirming}
      />
      <ResetPasswordDialog
        key={reset.round}
        open={reset.open}
        userId={userId}
        name={name}
        onOpenChange={(open) => setReset((current) => ({ ...current, open }))}
      />
    </li>
  )
}
