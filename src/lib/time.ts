import type { TFunction } from 'i18next'

function minutesSince(iso: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000))
}

/** The short time of cards and rows: "now", "5 min", "2 h", "3 d" (to 6), "5 w" (to 51), then a short date. */
export function shortAgo(iso: string, t: TFunction, lang: string, now: Date = new Date()): string {
  const minutes = minutesSince(iso, now)
  if (minutes < 1) return t('time.now')
  if (minutes < 60) return t('time.minutes', { n: minutes })
  if (minutes < 24 * 60) return t('time.hours', { n: Math.floor(minutes / 60) })
  const days = Math.floor(minutes / (24 * 60))
  if (days < 7) return t('time.days', { n: days })
  const weeks = Math.floor(days / 7)
  if (weeks < 52) return t('time.weeks', { n: weeks })
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso))
}

/** The post card header's time (NETWORK §4): "5 h ago" from the short units; "now" and a date stand on their own. */
export function shortAgoPhrase(iso: string, t: TFunction, lang: string, now: Date = new Date()): string {
  const minutes = minutesSince(iso, now)
  const short = shortAgo(iso, t, lang, now)
  return minutes < 1 || minutes >= 52 * 7 * 24 * 60 ? short : t('time.ago', { time: short })
}

/** The relative time in words ("yesterday", "3 hours ago"), in the given language. */
export function longAgo(iso: string, lang: string, now: Date = new Date()): string {
  const minutes = minutesSince(iso, now)
  const days = Math.floor(minutes / (24 * 60))
  const [value, unit]: [number, Intl.RelativeTimeFormatUnit] =
    minutes < 60
      ? [minutes, 'minute']
      : days < 1
        ? [Math.floor(minutes / 60), 'hour']
        : days < 30
          ? [days, 'day']
          : days < 365
            ? [Math.floor(days / 30), 'month']
            : [Math.floor(days / 365), 'year']
  return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-value, unit)
}
