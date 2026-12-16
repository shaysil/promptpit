// The proxy-route hooks the lazy GitHub viewers, the composer and the live-app viewer use (PLAN M6.5, SPEC §6.5). Imported directly by those
// chunks, never through the `@/data` barrel, so the feed entry does not carry them (SPEC §10.2). `useRepoInfo`, the feed's repo card, stays
// in ./hooks.ts.
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import {
  EmbedCheckSchema,
  LinkPreviewSchema,
  ReadmeSchema,
  RepoFileSchema,
  RepoTreeSchema,
  type EmbedCheck,
  type LinkPreviewResponse,
  type Readme,
  type RepoFile,
  type RepoTree,
} from '@shared/api.ts'
import { DATA_ROUTES } from '@shared/data-api.ts'
import { getJson, type ApiClientError } from './api-client'
import { keys } from './http/keys'
import { MINUTE, PROXY } from './proxy'

/** The recursive tree at `ref`, or one level of `path` (§6.5.4). */
export function useRepoTree(owner: string, repo: string, ref: string, path?: string): UseQueryResult<RepoTree, ApiClientError> {
  return useQuery<RepoTree, ApiClientError>({
    ...PROXY,
    queryKey: keys.githubTree(owner, repo, ref, path),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.githubTree(owner, repo, ref, path), RepoTreeSchema, { signal }),
    staleTime: 60 * MINUTE,
    enabled: owner !== '' && repo !== '' && ref !== '',
  })
}

/** One file; nothing is read until there is a `path`. */
export function useRepoFile(owner: string, repo: string, ref: string, path: string | undefined): UseQueryResult<RepoFile, ApiClientError> {
  return useQuery<RepoFile, ApiClientError>({
    ...PROXY,
    queryKey: keys.githubFile(owner, repo, ref, path ?? ''),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.githubFile(owner, repo, ref, path!), RepoFileSchema, { signal }),
    staleTime: 60 * MINUTE,
    enabled: owner !== '' && repo !== '' && ref !== '' && path !== undefined && path !== '',
  })
}

/** The rendered README; `html: null` when the repo has none. */
export function useReadme(owner: string, repo: string): UseQueryResult<Readme, ApiClientError> {
  return useQuery<Readme, ApiClientError>({
    ...PROXY,
    queryKey: keys.githubReadme(owner, repo),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.githubReadme(owner, repo), ReadmeSchema, { signal }),
    staleTime: 10 * MINUTE,
    enabled: owner !== '' && repo !== '',
  })
}

/** May the live-app viewer frame `url` (§6.5.5)? Nothing is sent until there is a URL. */
export function useEmbedCheck(url: string | undefined): UseQueryResult<EmbedCheck, ApiClientError> {
  return useQuery<EmbedCheck, ApiClientError>({
    ...PROXY,
    queryKey: keys.embedCheck(url ?? ''),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.embedCheck(url!), EmbedCheckSchema, { signal }),
    staleTime: 60 * MINUTE,
    enabled: url !== undefined && url !== '',
  })
}

/**
 * The preview card of a link that is not a repository or a video (SPEC §6.6), read from the page by the server. Used by
 * the composer; feeds render the stored snapshot and never call this. Nothing is sent until there is a URL. A day is the
 * server's cache time.
 */
export function useLinkPreview(url: string | undefined): UseQueryResult<LinkPreviewResponse, ApiClientError> {
  return useQuery<LinkPreviewResponse, ApiClientError>({
    ...PROXY,
    queryKey: keys.linkPreview(url ?? ''),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.linkPreview(url!), LinkPreviewSchema, { signal }),
    staleTime: 60 * MINUTE,
    enabled: url !== undefined && url !== '',
  })
}
