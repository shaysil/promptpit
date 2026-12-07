import type { Tint } from '@shared/rules/avatar.ts'

/** Background class per tint (SPEC §7.1), written out in full so Tailwind generates them. Text on a tint is `text-on-tint`. */
export const TINT_BG: Record<Tint, string> = {
  butter: 'bg-tint-butter',
  sky: 'bg-tint-sky',
  mint: 'bg-tint-mint',
  blush: 'bg-tint-blush',
}
