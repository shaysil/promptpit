// How a thread's cached messages (`keys.messages(id)`, a `MessagesCache`) take a fresh newest page. Pure.
import { mergeMessages, type MessagesCache } from '../realtime-cache'

/**
 * The newest page read again, put with what the cache holds NOW (read after the request, so a message that a live event, a send
 * or a `loadOlder` page added while it was out is still there). The page's copies replace theirs. Cached messages newer than the
 * page stay in every case. The older ones already loaded (the person may have scrolled back; polling must not drop them) stay
 * only when the cache and the page share a message: otherwise a gap would separate them, and the page is the thread.
 */
export function mergeNewest(cache: MessagesCache | undefined, fresh: MessagesCache): MessagesCache {
  if (!cache) return fresh
  const first = fresh.items[0]
  const last = fresh.items.at(-1)
  if (!first || !last) return { items: cache.items, hasMore: false }
  const newer = cache.items.filter((m) => m.id > last.id)
  const shared = cache.items.some((m) => m.id >= first.id && m.id <= last.id)
  if (!fresh.hasMore || !shared) return { items: [...fresh.items, ...newer], hasMore: fresh.hasMore }
  const older = cache.items.filter((m) => m.id < first.id)
  return { items: [...older, ...fresh.items, ...newer], hasMore: older.length > 0 ? cache.hasMore : fresh.hasMore }
}

/** A page of older messages read for the thread: ahead of what is cached, and `hasMore` is the page's. */
export function prependOlder(cache: MessagesCache, older: MessagesCache): MessagesCache {
  return { items: mergeMessages(cache.items, older.items), hasMore: older.hasMore }
}
