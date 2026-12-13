import type { Auth } from '../../_auth/auth.ts'
import type { LinkPreviewResponse } from '../../../shared/api.ts'
import type { Db } from '../../_db/client.ts'
import type { Hub } from '../../_realtime/hub.ts'
import type { Publisher } from '../../_realtime/publisher.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import type { ServerEnv } from '../../_lib/env.ts'

/**
 * What route modules need, as thunks so that importing a module opens no pool and reads no secret (`getDb()` throws
 * under Vitest). Production passes `getDb` and `getAuth`; tests pass the handle from `createTestDb()` and `createAuth`.
 */
export interface RouteDeps {
  db: () => Db
  auth: () => Auth
  now?: () => Date
  /** The server configuration; `serverEnv()` when absent. The dev routes and `GET /me` read `devTools` from it. */
  env?: () => ServerEnv
  /** `GITHUB_TOKEN` for the GitHub routes (PLAN M6.3); production reads it from `serverEnv()`. */
  githubToken?: () => string | undefined
  /** Answer GitHub from the recorded fixtures (`PP_GITHUB_FIXTURES`, M6.5); production reads it from `serverEnv()`. */
  githubFixtures?: () => boolean
  /** Reads a page's preview in place of the network (tests, PLAN M7.2); production fetches the page. Receives the pasted address. */
  /**
   * Where image bytes live (IM-spec Constraints). A thunk like the others: production never builds the S3 store at boot, and
   * with no S3 configuration an upload answers `uploads_paused` (`routes/media.ts`); route tests pass a `MemoryBlobStore`.
   * When absent, the store is built from the server environment on first use.
   */
  blobs?: () => BlobStore
  /**
   * The live hub (RC-spec "Hub"): repositories publish through it AFTER their transaction commits. A thunk like the others; when
   * absent there is no hub and publishing does nothing (`publisherOf`, `api/_realtime/publisher.ts`). The chat routes also read
   * `onlineFriends` (presence) from it; tests pass a real hub, or a recording publisher with those two reads added. `isOnline`
   * (RC.7: who to announce as online after a friendship or the online setting changes) is optional: without it nothing is announced.
   */
  hub?: () => Publisher & Pick<Hub, 'onlineFriends' | 'isMember'> & Partial<Pick<Hub, 'isOnline'>>
  linkPreview?: (url: string) => Promise<LinkPreviewResponse>
}
