import { useTranslation } from 'react-i18next'
import { LogoMark } from '@/components/LogoMark'

/**
 * The top of the sign-in card (docs/design/SIGN-IN.md §3, §4): the app icon, the display title and an optional tagline.
 * `display={false}` (onboarding) keeps the icon but sets the title in the ordinary `text-title`: the display size is for
 * /welcome and /welcome/create only.
 * The icon is the app's own (a violet rounded square with the white Ring P), so it names the app; Pit beside the card
 * stays decoration. Like the logo, it never mirrors.
 */
export function SignInHeader({ title, tagline, display = true }: { title: string; tagline?: string; display?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-start gap-3 sm:gap-4">
      <span
        role="img"
        aria-label={t('app.name')}
        // The Ring P's dot is white here, as on the app icon (docs/design/icons/app-icon.svg); only the dot carries a class.
        className="flex size-11 shrink-0 items-center justify-center rounded-panel bg-brand text-brand-foreground [&_circle[class]]:fill-brand-foreground"
      >
        <LogoMark className="size-[29px]" />
      </span>
      <h1 className={display ? 'display-title' : 'text-title'}>{title}</h1>
      {tagline ? <p className="text-body text-muted-foreground">{tagline}</p> : null}
    </div>
  )
}
