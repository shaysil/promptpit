// Finding a repo's live site (SPEC §6.5.2), in the owner's order: the GitHub Pages site (confirmed by a safe GET that
// follows redirects, so a custom domain gives its final URL), then the repo's homepage field. The author's typed URL
// (third) is kept by the caller. Only https results count: the live-app viewer frames https only, so an http homepage
// is taken as its https address (most such sites serve https; the embed check and Open in a new tab cover one that does
// not). Server-only.
import { httpsUrl } from '../../shared/domain/schemas.ts'
import { safeFetch } from './safe-fetch.ts'

export type LiveUrl = { url: string; source: 'pages' | 'homepage' }

/** `https://<owner>.github.io/` for the repo `<owner>.github.io`, else `https://<owner>.github.io/<name>/`. */
export function defaultPagesUrl(owner: string, name: string): string {
  const host = `${owner.toLowerCase()}.github.io`
  return name.toLowerCase() === host ? `https://${host}/` : `https://${host}/${name}/`
}

const isHttps = (url: string) => httpsUrl.safeParse(url).success

/**
 * The homepage as an https address: an http one gets https (same host, path and query, no credentials), unconfirmed
 * (SPEC §6.5.2 confirms only Pages). Anything else that is not https gives null.
 */
export function httpsHomepage(homepage: string): string | null {
  const value = homepage.trim()
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol === 'http:') {
    if (url.username || url.password) {
      url.username = ''
      url.password = ''
      return httpsHomepage(`https:${url.href.slice('http:'.length)}`)
    }
    // Kept as written (no added trailing slash), so `http://vite.dev` gives `https://vite.dev`.
    const upgraded = `https:${value.slice('http:'.length)}`
    return isHttps(upgraded) ? upgraded : null
  }
  return isHttps(value) ? value : null
}

export async function resolveLiveUrl(
  info: { owner: string; name: string; hasPages: boolean; homepage: string | null },
  confirm: (url: string) => Promise<string | null>,
): Promise<LiveUrl | null> {
  if (info.hasPages) {
    const final = await confirm(defaultPagesUrl(info.owner, info.name))
    if (final && isHttps(final)) return { url: final, source: 'pages' }
  }
  const homepage = info.homepage ? httpsHomepage(info.homepage) : null
  if (homepage) return { url: homepage, source: 'homepage' }
  return null
}

/** The production `confirm`: the final URL of a safe GET (head only) when its status is below 400, else null. */
export async function confirmLiveUrl(url: string): Promise<string | null> {
  try {
    const response = await safeFetch(url, { maxBytes: 0 })
    return response.status < 400 ? response.finalUrl : null
  } catch {
    return null
  }
}
