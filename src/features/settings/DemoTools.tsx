import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { textDirection } from '@shared/rules/direction.ts'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DataError, useData, useSession, useUsers, type User } from '@/data'
import { isolate } from '@/lib/bidi'
import { useUiDir } from '@/lib/useUiDir'
import { SettingsSection } from './sections/SettingsSection'

/**
 * Demo tools (SPEC §6.11, `#demo`): Act as, Simulate activity and Reset demo data. Local development only: shown in a
 * dev build (`demo.enabled`) whose server reports the tools on (`devTools` from GET /me); otherwise nothing at all.
 */
export function DemoTools() {
  const { demo } = useData()
  const session = useSession()
  const me = session.data?.user
  if (!demo.enabled || session.data?.devTools !== true || !me) return null
  return <DemoPanel key={me.id} me={me} />
}

const HELD = 'aria-disabled:opacity-50 aria-disabled:hover:bg-bg'

function DemoPanel({ me }: { me: User }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const { demo } = useData()
  const people = useUsers()
  const selectId = useId()
  const [chosen, setChosen] = useState(me.id)
  const [pending, setPending] = useState<'act' | 'simulate' | null>(null)
  const running = useRef(false)
  const [confirming, setConfirming] = useState(false)

  const run = async (kind: 'act' | 'simulate', action: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setPending(kind)
    try {
      await action()
    } catch (error) {
      toast.error(t(error instanceof DataError && error.code === 'offline' ? 'auth.error.offline' : 'common.actionFailed'))
    }
    running.current = false
    setPending(null)
  }

  const actAs = () =>
    run('act', async () => {
      const person = people.data?.find((p) => p.id === chosen)
      await demo.actAs(chosen)
      toast.success(t('settings.demo.actingAs', { name: isolate(person?.displayName ?? chosen) }))
    })
  const simulate = () =>
    run('simulate', async () => {
      const count = await demo.simulateActivity(me.id)
      toast.success(t('settings.demo.simulated', { count }))
    })

  return (
    <SettingsSection id="demo" title={t('settings.demo.title')} hint={t('settings.demo.hint')}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1.5">
            <label htmlFor={selectId} className="text-label">
              {t('settings.demo.person')}
            </label>
            <select
              id={selectId}
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
              className="h-11 w-full min-w-0 rounded-panel border border-input bg-bg px-3 text-base text-ink"
            >
              {(people.data ?? [me]).map((person) => (
                <option key={person.id} value={person.id} dir={textDirection(person.displayName, uiDir)}>
                  {person.displayName}
                </option>
              ))}
            </select>
          </div>
          <Button
            disabled={pending !== null}
            focusableWhenDisabled
            className={HELD}
            onClick={() => void actAs()}
          >
            {t('settings.demo.actAs')}
          </Button>
        </div>
        <div className="flex flex-wrap gap-3 border-t border-line pt-4">
          <Button
            variant="secondary"
            disabled={pending !== null}
            focusableWhenDisabled
            className={HELD}
            onClick={() => void simulate()}
          >
            {t('settings.demo.simulate')}
          </Button>
          <Button variant="destructive" onClick={() => setConfirming(true)}>
            {t('settings.demo.reset')}
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        tone="danger"
        title={t('settings.demo.resetTitle')}
        body={t('settings.demo.resetBody')}
        confirmLabel={t('settings.demo.resetConfirm')}
        onConfirm={async () => {
          await demo.reset()
          toast.success(t('settings.demo.resetDone'))
        }}
        onOpenChange={setConfirming}
      />
    </SettingsSection>
  )
}
