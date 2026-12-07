import { createCn } from "cn/config"

// The Community look scale (SPEC §7.2, §7.3) lives in src/design/tokens.css as Tailwind theme names. Unknown to the
// merger, `text-meta` would be read as a colour (and dropped next to `text-muted`), and `rounded-pill` or
// `shadow-dialog` or `shadow-card` would never replace a stock radius or shadow. Keep these lists in step with tokens.css
// (src/lib/utils.test.ts checks them against it).
export const TYPE_ROLES = [
  "wordmark",
  "page-title",
  "profile-name",
  "screen-title",
  "name",
  "button",
  "small",
  "meta",
  "tab-label",
  "code",
  "body",
]
export const RADII = ["pill", "bubble", "card", "panel", "tile", "input", "cover", "tail"]
export const SHADOWS = ["dialog", "card", "tabbar"]

/**
 * The only `cn` the app may use: import it from `@/lib/utils`, never from "cn" (src/architecture.test.ts).
 * It knows the custom type roles, radii and shadow, so they conflict with their own kind and not with colours.
 */
export const cn = createCn({
  extend: {
    theme: {
      text: TYPE_ROLES,
      radius: RADII,
      shadow: SHADOWS,
    },
  },
})
