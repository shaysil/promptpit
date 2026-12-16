import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useData, type AccountSummary } from '@/data'
import { useAccounts, useMediaCohort } from '@/data/screen-hooks'
import { authErrorKey } from '@/features/auth-ui/auth-error'
import { isolate } from '@/lib/bidi'
import { formatBytes } from '@/lib/bytes'
import { BLEED } from '@/features/profile/styles'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { ResetPasswordDialog } from './ResetPasswordDialog'

type OpenDialog = { kind: 'reset' | 'block'; userId: string; name: string }

/**
 * Every real account, with Reset password and Block (SPEC §6.12). Render it for the admin only. The dialogs live here,
 * not on a row: offline the rows go, and an open dialog has to stay to take what is typed and give the outcome.
 */
export function AdminAccounts({ myId }: { myId: string }) {
  const { t } = useTranslation()
  const { admin } = useData()
  const headingId = useId()
  const accounts = useAccounts()
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const close = () => setDialog(null)
  return (
    <Card as="section" id="accounts" aria-labelledby={headingId} className={cn(BLEED, 'scroll-mt-20')}>
      <h2 id={headingId} tabIndex={-1} className="text-name outline-none">
        {t('settings.accounts.title')}
      </h2>
      <p className="mt-1 text-meta text-muted">{t('settings.accounts.hint')}</p>
      <CohortImages />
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
            <AccountRow key={account.userId} account={account} own={account.userId === myId} onOpen={setDialog} />
          ))}
        </ul>
      )}
      {dialog?.kind === 'block' ? (
        <ConfirmDialog
          open
          tone="danger"
          title={t('settings.accounts.blockTitle', { name: dialog.name })}
          body={t('settings.accounts.blockBody')}
          confirmLabel={t('settings.accounts.block')}
          onConfirm={() => admin.setBlocked(dialog.userId, true)}
          onOpenChange={(open) => !open && close()}
        />
      ) : null}
      {/* Unmounted on close, so the password typed into it is gone with it. */}
      {dialog?.kind === 'reset' ? (
        <ResetPasswordDialog userId={dialog.userId} name={dialog.name} onClose={close} />
      ) : null}
    </Card>
  )
}

/**
 * The cohort's image storage and this month's uploads against the shared caps (IM-spec §3), which pause uploads for everyone
 * when passed. Nothing shows while it loads or when it cannot be read: the accounts below are the card's job.
 */
function CohortImages() {
  const { t, i18n } = useTranslation()
  const { data } = useMediaCohort()
  if (!data) return null
  const size = (bytes: number) => isolate(formatBytes(bytes, i18n.language))
  return (
    <div data-slot="cohort-images" className="mt-2 flex flex-col text-meta">
      <p>{t('settings.accounts.cohortStorage', { used: size(data.usedBytes), max: size(data.cap) })}</p>
      <p>{t('settings.accounts.cohortUploads', { used: data.uploadsThisMonth, max: data.uploadsCap })}</p>
    </div>
  )
}

/** The buttons wrap under the name when the row is too narrow for both. Your own row has none. */
function AccountRow({
  account,
  own,
  onOpen,
}: {
  account: AccountSummary
  own: boolean
  onOpen: (dialog: OpenDialog) => void
}) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const { admin } = useData()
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
            {/* The outer box aligns a wrapped name with the row; the inner one reads its letters their own way. */}
            <span className="max-w-full text-label break-words">
              <span dir={textDirection(displayName, uiDir)}>{displayName}</span>
            </span>
            {blocked ? <Badge variant="danger">{t('settings.accounts.blocked')}</Badge> : null}
          </div>
          {/* `rtl:text-end` of a left-to-right line is the row's own start in Hebrew. */}
          <span dir="ltr" className="block font-mono text-code break-all text-muted rtl:text-end">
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
              onClick={() => onOpen({ kind: 'reset', userId, name })}
            >
              {t('settings.accounts.reset')}
            </Button>
          ) : null}
          <Button
            variant={blocked ? 'secondary' : 'destructive'}
            size="sm"
            aria-label={t(blocked ? 'settings.accounts.unblockNamed' : 'settings.accounts.blockNamed', { name })}
            aria-disabled={unblocking || undefined}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={() => (blocked ? void unblock() : onOpen({ kind: 'block', userId, name }))}
          >
            {t(blocked ? 'settings.accounts.unblock' : 'settings.accounts.block')}
          </Button>
        </div>
      )}
    </li>
  )
}
