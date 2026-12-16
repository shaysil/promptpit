// The address of a Code post's source without its scheme (MK-spec §1).
const HOSTS = new Set(['github.com', 'www.github.com', 'gist.github.com'])

/** `owner/repo/blob/main/a.ts`, or `gist.github.com/user/id`: the address without the scheme and, on github.com, the host. */
export function sourcePath(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || !HOSTS.has(parsed.hostname)) return null
  let path = parsed.pathname.replace(/^\/+|\/+$/g, '')
  // Shown readable (`%20`, Hebrew); an address that does not decode stays as it is.
  try {
    path = decodeURI(path)
  } catch {
    // keep the encoded path
  }
  return parsed.hostname === 'gist.github.com' ? `gist.github.com/${path}`.replace(/\/$/, '') : path || 'github.com'
}
