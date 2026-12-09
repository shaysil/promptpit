// What a GitHub or Google profile may put into an account (PLAN MS.1, SPEC §6.2). Server-only.
import { LIMITS } from '../../shared/domain/limits.ts'

const clip = (value: string): string => [...value.trim()].slice(0, LIMITS.displayName).join('').trim()

/**
 * The display-name rule (trimmed, at most 60 code points, never empty) applied to a provider's name, which is cut
 * rather than refused. With no name, the part of the email before the `@`.
 */
export function providerDisplayName(name: string, email: string): string {
  return clip(name) || clip(email.slice(0, email.lastIndexOf('@')))
}
