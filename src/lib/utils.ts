import { createCn } from "cn/engine"
import tables from "./cn-tables.ts"

export { RADII, SHADOWS, TYPE_ROLES } from "./cn-theme.ts"

/**
 * The only `cn` the app may use: import it from `@/lib/utils`, never from "cn" (src/architecture.test.ts).
 * It knows the custom type roles, radii and shadow (src/lib/cn-theme.ts), so they conflict with their own kind and not with
 * colours. It runs on merge tables compiled ahead of time for the classes this app uses (`npm run cn:build` writes
 * src/lib/cn-tables.ts; scripts/cn-build.test.ts fails when they are out of date). That keeps the table compiler of
 * "cn/config" (about 17 KB gzip) out of the browser bundle (SPEC §10.2).
 */
export const cn = createCn(tables)
