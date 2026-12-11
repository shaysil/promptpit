import { Ellipsis, MonitorDown, Plus, Share, SquarePlus } from 'lucide-react'
import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import type { Platform } from './platform'

type Icon = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>

type StepKey =
  | 'pwa.install.steps.ios.1'
  | 'pwa.install.steps.ios.2'
  | 'pwa.install.steps.android.1'
  | 'pwa.install.steps.android.2'
  | 'pwa.install.steps.desktop.1'

const STEPS: Record<Platform, { Icon: Icon; text: StepKey }[]> = {
  ios: [
    { Icon: Share, text: 'pwa.install.steps.ios.1' },
    { Icon: SquarePlus, text: 'pwa.install.steps.ios.2' },
  ],
  android: [
    { Icon: Ellipsis, text: 'pwa.install.steps.android.1' },
    { Icon: Plus, text: 'pwa.install.steps.android.2' },
  ],
  desktop: [{ Icon: MonitorDown, text: 'pwa.install.steps.desktop.1' }],
}

/** The numbered steps to install the app by hand on one platform (SPEC §6.13), each with a small lucide icon. */
export function InstallSteps({ platform }: { platform: Platform }) {
  const { t } = useTranslation()
    return (
    <ol className="flex flex-col gap-2 text-body">
      {STEPS[platform].map(({ Icon, text }) => (
        <li key={text} className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-panel bg-surface text-ink">
            <Icon aria-hidden className="size-5" />
          </span>
          <span>{t(text)}</span>
        </li>
      ))}
    </ol>
  )
}
