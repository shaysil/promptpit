// Dev-gallery reference for Pit, the mascot (SPEC §7.6, docs/design/SIGN-IN.md §5, docs/design/MASCOT.md §2): light and
// dark, LTR and RTL, wave-card at four sizes with and without its badges, then each expression (`walk` is the one that moves, and
// stands still under prefers-reduced-motion). Pit never mirrors, so the RTL frames show the same drawing. Literal English demo labels are allowed here (SPEC §9 exception for src/app/dev).
import { Mascot, PIT_EXPRESSIONS } from '@/design/Mascot'
import { cn } from '@/lib/utils'

const VARIANTS = [
  { size: 300, extras: true, label: '300 px with badges' },
  { size: 300, extras: false, label: '300 px without badges' },
  { size: 200, extras: true, label: '200 px (smallest with badges)' },
  { size: 150, extras: true, label: '150 px (badges ignored)' },
] as const

/** Pit in the four theme x direction frames: four sizes of wave-card, then every expression. */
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
                'flex max-w-full flex-col gap-8 rounded-card border border-line bg-brand-soft p-4 text-ink',
                theme === 'dark' ? 'dark' : 'light',
              )}
            >
              <div data-row="sizes" className="flex max-w-full flex-wrap items-end gap-6">
                {VARIANTS.map((variant) => (
                  <div key={variant.label} className="flex flex-col gap-2">
                    <Mascot size={variant.size} extras={variant.extras} />
                    <span className="text-small text-muted">{variant.label}</span>
                  </div>
                ))}
              </div>
              <div data-row="expressions" className="flex max-w-full flex-wrap items-end gap-6">
                {PIT_EXPRESSIONS.map((expression) => (
                  <div key={expression} className="flex flex-col gap-2">
                    <Mascot expression={expression} size={170} />
                    <span className="text-small text-muted">{expression}</span>
                  </div>
                ))}
              </div>
            </div>
          </figure>
        )),
      )}
    </div>
  )
}
