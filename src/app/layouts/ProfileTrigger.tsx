import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { MyAvatar } from './MyAvatar'
import { ActiveBar, BOTTOM_ITEM_ACTIVE_CLASS, BOTTOM_ITEM_CLASS, TOP_ITEM_ACTIVE_CLASS, TOP_ITEM_CLASS, type NavVariant } from './NavItem'

/** The look of the Profile item of both bars; the plain button and the menu's trigger share it. */
export function profileTriggerClass(variant: NavVariant, active: boolean): string {
  return variant === 'bottom'
    ? cn(BOTTOM_ITEM_CLASS, 'w-full', active && BOTTOM_ITEM_ACTIVE_CLASS)
    : cn(TOP_ITEM_CLASS, active && TOP_ITEM_ACTIVE_CLASS)
}

export function ProfileTriggerContent({ variant, active }: { variant: NavVariant; active: boolean }): ReactNode {
  const { t } = useTranslation()
  return (
    <>
      <span className="inline-flex h-7 items-center justify-center">
        <MyAvatar size={28} />
      </span>
      <span data-slot="nav-label">{t('nav.profile')}</span>
      {variant === 'top' && active ? <ActiveBar /> : null}
    </>
  )
}
