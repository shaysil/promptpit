// Handle generation for new accounts (PLAN M2.4, SPEC §6.2). Every result satisfies handleSchema.
import { LIMITS, RESERVED_HANDLES } from '../domain/limits.ts'

const isReserved = (h: string): boolean => (RESERVED_HANDLES as readonly string[]).includes(h)

/** ASCII-folded, lowercased, runs of other characters become '-', trimmed of '-', cut to the maximum. */
function slug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LIMITS.handleMax)
    .replace(/-+$/, '')
}

const usable = (h: string): boolean => h.length >= LIMITS.handleMin && !isReserved(h)

/**
 * A handle from the display name; if that is too short, reserved or empty (a Hebrew-only name has no
 * ASCII letters), from the email's local part; and 'member' if that fails too.
 */
export function handleFromName(name: string, email: string): string {
  const fromName = slug(name)
  if (usable(fromName)) return fromName
  const at = email.indexOf('@')
  const fromEmail = slug(at === -1 ? email : email.slice(0, at))
  return usable(fromEmail) ? fromEmail : 'member'
}

/** Attempt 1 is `base`; attempt n is `${base}-${n}`, with `base` cut so the whole stays within the maximum. */
export function nextHandleCandidate(base: string, attempt: number): string {
  const n = Math.floor(attempt)
  if (!(n > 1)) return base
  const suffix = `-${n}`
  return `${base.slice(0, LIMITS.handleMax - suffix.length).replace(/-+$/, '')}${suffix}`
}
