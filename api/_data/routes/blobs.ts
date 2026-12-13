// The blob store of a route set (PLAN IM.9, IM.10). Server-only.
import { createBlobStore, type BlobStore } from '../../_lib/blob-store.ts'
import { ConfigError, serverEnv } from '../../_lib/env.ts'
import type { RouteDeps } from './deps.ts'

const built = new WeakMap<RouteDeps, { store: BlobStore | undefined }>()

/**
 * The store of this server: the injected one (tests) or the one the environment names, built once per `deps` (the media,
 * post and profile routes share it). With no storage configured the answer is `undefined`: uploads then answer
 * `uploads_paused`, reads `not_found`, and posts and profiles with no images never need it.
 */
export function blobStoreOf(deps: RouteDeps): () => BlobStore | undefined {
  return () => {
    if (deps.blobs) return deps.blobs()
    let entry = built.get(deps)
    if (!entry) {
      try {
        entry = { store: createBlobStore(deps.env?.() ?? serverEnv()) }
      } catch (error) {
        if (!(error instanceof ConfigError)) throw error
        entry = { store: undefined } // the environment does not change while the process runs: ask once
      }
      built.set(deps, entry)
    }
    return entry.store
  }
}
