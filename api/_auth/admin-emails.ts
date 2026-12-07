// Which sign-ins are admins (SPEC §6.12): the ADMIN_EMAILS list is the only source of the role. Server-only.

/** True when `email` is in `adminEmails`, ignoring case and surrounding spaces on both sides. */
export function isAdminEmail(email: string, adminEmails: readonly string[]): boolean {
  const wanted = email.trim().toLowerCase()
  if (wanted === '') return false
  return adminEmails.some((entry) => entry.trim().toLowerCase() === wanted)
}
