import { MB } from '@shared/rules/media.ts'

const GB = 1024 * MB

/**
 * A stored size for the UI (IM-spec §3): "12.4 MB", "40 MB", "4 GB", "300 KB". One decimal at most, in the language's
 * digits and separator. MB is 1 048 576 bytes everywhere (`MB` in the media rules).
 */
export function formatBytes(bytes: number, locale: string): string {
  const number = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
  if (bytes >= GB) return `${number(bytes / GB)} GB`
  if (bytes >= 0.05 * MB) return `${number(bytes / MB)} MB`
  if (bytes >= 1024) return `${number(Math.round(bytes / 1024))} KB`
  return `0 MB`
}
