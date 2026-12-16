// The Community look scale (SPEC §7.2, §7.3) lives in src/design/tokens.css as Tailwind theme names. Unknown to the
// merger, `text-meta` would be read as a colour (and dropped next to `text-muted`), and `rounded-pill` or
// `shadow-dialog` or `shadow-card` would never replace a stock radius or shadow. Keep these lists in step with tokens.css
// (src/lib/utils.test.ts checks them against it). This file has no imports: `scripts/cn-build.mjs` loads it to compile
// the merge tables (src/lib/cn-tables.ts), and those tables are what utils.ts uses.
export const TYPE_ROLES = ['title', 'heading', 'body', 'name', 'label', 'meta', 'small', 'tab', 'code']
export const RADII = ['pill', 'card', 'panel']
export const SHADOWS = ['dialog', 'card', 'tabbar']

/** The `cn` config extension, as `cn build` and `createCn` read it. */
export const CN_EXTENSION = {
  extend: {
    theme: {
      text: TYPE_ROLES,
      radius: RADII,
      shadow: SHADOWS,
    },
  },
}
