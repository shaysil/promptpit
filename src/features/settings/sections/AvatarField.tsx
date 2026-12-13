// The photo row of Settings → Profile (IM-spec §2): the avatar, Change photo (picker, then the crop overlay), Remove photo while
// one is set, and the person's stored image bytes against their quota ("Images: 12.4 MB of 40 MB").
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { avatarSources } from '@shared/rules/avatar.ts'
import { MEDIA_LIMITS } from '@shared/rules/media.ts'
import { useOverlay } from '@/app/overlay'
import { Avatar } from '@/components/Avatar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useData, useMediaUsage, type User } from '@/data'
import { isolate } from '@/lib/bidi'
import { formatBytes } from '@/lib/bytes'
import { toast } from '@/lib/toast'
import { setPendingAvatar } from '../avatar-pick'

/** What the picker offers: the formats the device pipeline reads (a GIF becomes its first frame). */
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'

export function AvatarField({ user }: { user: User }) {
  const { t, i18n } = useTranslation()
  const { users } = useData()
  const { overlay, open } = useOverlay()
  const usage = useMediaUsage()
  const input = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  const [removing, setRemoving] = useState(false)
  const [problem, setProblem] = useState<string>()
  const hasPhoto = !!user.avatarMediaId

  // The picked file is only for the overlay: once it is closed, the file is let go.
  useEffect(() => {
    if (overlay?.view !== 'avatar') setPendingAvatar(null)
  }, [overlay?.view])

  const pick = (file: File | undefined) => {
    if (!file) return
    if (file.size > MEDIA_LIMITS.inputMaxBytes) {
      setProblem(t('composer.images.fail.tooLarge'))
      return
    }
    setProblem(undefined)
    setPendingAvatar(file)
    open({ view: 'avatar' })
  }

  const removePhoto = async () => {
    if (busy.current) return
    busy.current = true
    setRemoving(true)
    setProblem(undefined)
    try {
      await users.update(user.id, { avatarMediaId: null })
      toast.success(t('settings.photo.removed'))
    } catch (error) {
      setProblem(t(error instanceof DataError && error.code === 'offline' ? 'composer.images.fail.offline' : 'common.actionFailed'))
    }
    busy.current = false
    setRemoving(false)
  }

  const used = usage.data ? isolate(formatBytes(usage.data.usedBytes, i18n.language)) : undefined
  const max = usage.data ? isolate(formatBytes(usage.data.quota, i18n.language)) : undefined

  return (
    <div data-slot="avatar-field" className="flex flex-col gap-2 border-b border-line pb-4">
      <span className="text-label">{t('settings.photo.title')}</span>
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={user.displayName} handle={user.handle} {...avatarSources(user)} size={64} decorative />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => input.current?.click()}>
            {t('settings.photo.change')}
          </Button>
          {hasPhoto ? (
            <Button
              variant="secondary"
              disabled={removing}
              focusableWhenDisabled
              onClick={() => void removePhoto()}
              className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              {t('settings.photo.remove')}
            </Button>
          ) : null}
        </div>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          hidden
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            pick(event.currentTarget.files?.[0])
            // The same file can be picked again.
            event.currentTarget.value = ''
          }}
        />
      </div>
      {problem ? (
        <p role="alert" className="text-meta text-danger">
          {problem}
        </p>
      ) : null}
      {usage.status === 'loading' ? (
        <div role="status" aria-label={t('settings.photo.usageLoading')}>
          <Skeleton className="h-5 w-44" />
        </div>
      ) : used && max ? (
        <p className="text-meta text-muted">{t('settings.photo.usage', { used, max })}</p>
      ) : null}
    </div>
  )
}
