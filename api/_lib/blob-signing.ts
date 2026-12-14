// What every BlobStore shares and needs no database or SDK for: the state tag and the signing week (IM.7). Server-only.
// Kept out of blob-store.ts so that the stores import it without a cycle through `createBlobStore`.
export type BlobState = 'attached' | 'unattached'

const HOUR_SEC = 3600
const WEEK_SEC = 7 * 24 * HOUR_SEC
const DAY_MS = 24 * HOUR_SEC * 1000

/**
 * The signing date and lifetime of a signed GET URL. Signing with a fixed date makes the same image give the same URL
 * all week, so the browser cache works (free-tier rule). The date is 00:00 UTC on Monday of the current week and the URL
 * lasts 604,800 s (the SigV4 maximum), so it ends exactly when the week ends. With less than an hour of the week left
 * the date is `now` floored to the hour instead (never later than `now`), so a URL never has less than an hour to live.
 */
export function signingWindow(now: Date): { signingDate: Date; expiresIn: number } {
  const t = now.getTime()
  const day = Math.floor(t / DAY_MS) * DAY_MS
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7 // Monday = 0
  const monday = day - sinceMonday * DAY_MS
  const remainingSec = (monday + WEEK_SEC * 1000 - t) / 1000
  if (remainingSec >= HOUR_SEC) return { signingDate: new Date(monday), expiresIn: WEEK_SEC }
  return { signingDate: new Date(Math.floor(t / (HOUR_SEC * 1000)) * HOUR_SEC * 1000), expiresIn: WEEK_SEC }
}
