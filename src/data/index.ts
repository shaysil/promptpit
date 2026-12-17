// The public surface of the data layer for the UI (SPEC §8.3).
export { DataError, type DataErrorCode, type DataErrorReason } from './errors'
export { ApiClientError } from './api-client'
export { LIMITS, RESERVED_HANDLES, charCount } from './limits'
export { newId } from './ids'
export { DataProvider, useData } from './provider'
// Components never touch the socket: `useConnectionState` and `useLive` (hooks.ts) are their whole view of it.
export type { ConnectionState } from './realtime'
export { createHttpDataLayer } from './http/layer'
export * from './hooks'
export { lastSignedInId, wasSignedIn } from './session-hint'
export { idleSignedOut } from './idle'
export type {
  ConversationPageWire,
  ConversationRowWire,
  ConversationWire,
  MemberWire,
  MessagePageWire,
  MessageWire,
  PrivacyPrefs,
  SharedPostWire,
} from '@shared/chat-api.ts'
export type {
  ListingWire,
  MarketCardWire,
  MarketPageWire,
  MarketQuery,
  MarketSort,
  MarketTab,
  RatingResult,
  RatingsPageWire,
  RatingWire,
  SaveResult,
  TagSuggestion,
} from '@shared/market-api.ts'
export type { AccountSummary, IncomingRequest, LikeResult, LikerWire, LikersWire, NotificationWire, PostCounts, SessionInfo } from '@shared/data-api.ts'
export { PASSWORD_MAX } from '@shared/data-api.ts'
export type { SocialProvider } from '@shared/domain/social.ts'
export * from './schemas'
export type * from './repos'
export type * from './types'
export type { UiPrefs, ThemePref } from './ui-prefs'
