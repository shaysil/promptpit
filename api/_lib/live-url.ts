// Finding a repo's live site (SPEC §6.5.2), in the owner's order: the GitHub Pages site (confirmed by a safe GET that
// follows redirects, so a custom domain gives its final URL), then the repo's homepage field. The author's typed URL
// (third) is kept by the caller. Only https results count: the live-app viewer frames https only. Server-only.
import { httpsUrl } from '../../shared/domain/schemas.ts'
import { safeFetch } from './safe-fetch.ts'

export type LiveUrl = { url: string; source: 'pages' | 'homepage' }

/** `https://<owner>.github.io/` for the repo `<owner>.github.io`, else `https://<owner>.github.io/<name>/`. */
export function defaultPagesUrl(owner: string, name: string): string {
  const host = `${owner.toLowerCase()}.github.io`
  return name.toLowerCase() === host ? `https://${host}/` : `https://${host}/${name}/`
}

const isHttps = (url: string) => httpsUrl.safeParse(url).success

export async function resolveLiveUrl(
  info: { owner: string; name: string; hasPages: boolean; homepage: string | null },
  confirm: (url: string) => Promise<string | null>,
): Promise<LiveUrl | null> {
  if (info.hasPages) {
    const final = await confirm(defaultPagesUrl(info.owner, info.name))
    if (final && isHttps(final)) return { url: final, source: 'pages' }
  }
  if (info.homepage && isHttps(info.homepage)) return { url: info.homepage, source: 'homepage' }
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
