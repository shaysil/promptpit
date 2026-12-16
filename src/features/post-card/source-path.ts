// The address of a Code post's source without its scheme (MK-spec §1).
/** `owner/repo/blob/main/a.ts`, or `gist.github.com/user/id`: the address without the scheme and, on github.com, the host. */
export function sourcePath(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  const path = parsed.pathname.replace(/^\/+|\/+$/g, '')
  return parsed.hostname === 'gist.github.com' ? `gist.github.com/${path}`.replace(/\/$/, '') : path || parsed.hostname
}
