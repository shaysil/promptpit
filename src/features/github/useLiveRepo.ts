// A post's repo as GitHub has it now (PLAN M6.5, SPEC §6.5.2, §6.5.3): the stored reference merged with the GitHub
// route's answer, and the background refresh of a stored snapshot that is missing or older than 10 minutes.
import { useEffect, useRef } from 'react'
import type { RepoInfo } from '@shared/api.ts'
import type { RepoRef } from '@shared/domain/types.ts'
import { useData, useOnline, useRepoInfo } from '@/data'

/** A stored snapshot older than this is refreshed when the repo is viewed (the server's GitHub cache time). */
export const REFRESH_AFTER_MS = 10 * 60_000

export type RepoPreviewStatus = 'loading' | 'error' | 'rate-limited' | 'offline'
/** A small line under a stored snapshot shown because GitHub could not be asked right now. */
export type RepoPreviewNote = 'offline' | 'rate-limited' | 'unavailable'

/** True when the stored snapshot is missing (no `fetchedAt`) or was fetched `REFRESH_AFTER_MS` or more before `now`. */
export function isStale(fetchedAt: string | undefined, now: number): boolean {
  const at = fetchedAt ? Date.parse(fetchedAt) : Number.NaN
  return !(now - at < REFRESH_AFTER_MS)
}

/** The reference with GitHub's facts: its live site first, else an author's; the snapshot as of the answer. */
function merge(repo: RepoRef, info: RepoInfo, fetchedAt: number): RepoRef {
  const live = info.live
    ? { liveUrl: info.live.url, liveUrlSource: info.live.source }
    : repo.liveUrlSource === 'author' && repo.liveUrl
      ? { liveUrl: repo.liveUrl, liveUrlSource: 'author' as const }
      : {}
  return {
    owner: repo.owner,
    name: repo.name,
    url: repo.url,
    ...live,
    snapshot: {
      ...(info.description ? { description: info.description } : {}),
      ...(info.language ? { language: info.language } : {}),
      stars: info.stars,
      pushedAt: info.pushedAt,
      defaultBranch: info.defaultBranch,
      fetchedAt: new Date(fetchedAt).toISOString(),
    },
  }
}

/**
 * The repo to show and the preview's state. While GitHub is asked, a stored snapshot is shown as it is (cards render at
 * once, §6.5.2); with none the state is `loading`. When GitHub cannot be asked now (offline, rate-limited, a network or
 * upstream failure) a stored snapshot stays, with a `note`; with none the state is `offline`, `rate-limited` or `error`.
 * A repo GitHub says is gone is `error` either way. With a `postId`, fresh data refreshes a stale stored snapshot once
 * (`posts.refreshRepoRef`; the server fetches the facts itself).
 */
export function useLiveRepo(
  repo: RepoRef,
  postId?: string,
): { repo: RepoRef; status: RepoPreviewStatus | undefined; note?: RepoPreviewNote } {
  const info = useRepoInfo(repo.owner, repo.name)
  const online = useOnline()
  const data = useData()
  const refreshed = useRef<string | null>(null)
  const fetchedAt = repo.snapshot?.fetchedAt

  useEffect(() => {
    if (!postId || !info.data || refreshed.current === postId) return
    if (!isStale(fetchedAt, Date.now())) return
    refreshed.current = postId
    // In the background: a failure leaves the stored snapshot, and the card shows GitHub's answer either way.
    data.posts.refreshRepoRef(postId, { owner: repo.owner, name: repo.name, url: repo.url }).catch(() => {})
  }, [postId, info.data, fetchedAt, data, repo.owner, repo.name, repo.url])

  if (info.data) return { repo: merge(repo, info.data, info.dataUpdatedAt), status: undefined }
  const code = info.error?.code
  if (code === 'not_found') return { repo, status: 'error' }
  // A query that cannot run offline waits ("paused") with no error.
  const note: RepoPreviewNote | undefined =
    info.fetchStatus === 'paused' || (!online && !info.error) ? 'offline' : code === 'rate_limited' ? 'rate-limited' : code ? 'unavailable' : undefined
  if (repo.snapshot) return note ? { repo, status: undefined, note } : { repo, status: undefined }
  if (note === 'offline') return { repo, status: 'offline' }
  if (note) return { repo, status: note === 'rate-limited' ? 'rate-limited' : 'error' }
  return { repo, status: 'loading' }
}
