// Dev-gallery reference for Pit, the mascot (SPEC §7.6, docs/design/SIGN-IN.md §5): light and dark, LTR and RTL, with
// and without the badges. Pit never mirrors, so the RTL frames show the same drawing. Literal English demo labels are
// allowed here (SPEC §9 exception for src/app/dev).
import { Mascot } from '@/design/Mascot'
import { cn } from '@/lib/utils'

const VARIANTS = [
  { size: 300, extras: true, label: '300 px with badges' },
  { size: 300, extras: false, label: '300 px without badges' },
  { size: 200, extras: true, label: '200 px (smallest with badges)' },
  { size: 150, extras: true, label: '150 px (badges ignored)' },
] as const

/** Pit in the four theme x direction frames, at four sizes. */
export function PitReference() {
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-8">
      {(['light', 'dark'] as const).flatMap((theme) =>
        (['ltr', 'rtl'] as const).map((dir) => (
          <figure key={`${theme}-${dir}`} className="m-0 flex max-w-full flex-col gap-2">
            <figcaption className="text-meta text-muted">
              {theme === 'dark' ? 'Dark' : 'Light'}, {dir.toUpperCase()}
            </figcaption>
            <div
              dir={dir}
              lang={dir === 'rtl' ? 'he' : 'en'}
              data-frame={`${theme}-${dir}`}
              // `light` re-scopes the tokens, so a light frame stays light on a page whose <html> is dark.
              className={cn(
                'flex max-w-full flex-wrap items-end gap-6 rounded-card border border-line bg-brand-soft p-4 text-ink',
                theme === 'dark' ? 'dark' : 'light',
              )}
            >
              {VARIANTS.map((variant) => (
                <div key={variant.label} className="flex flex-col gap-2">
                  <Mascot size={variant.size} extras={variant.extras} />
                  <span className="text-small text-muted">{variant.label}</span>
                </div>
              ))}
            </div>
          </figure>
        )),
      )}
    </div>
  )
}
