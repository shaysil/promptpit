// How a thread's cached messages (`keys.messages(id)`, a `MessagesCache`) take a fresh newest page. Pure.
import { mergeMessages, type MessagesCache } from '../realtime'

/**
 * The newest page read again. When it overlaps what is cached, the older messages already loaded stay (the person may have
 * scrolled back; polling must not drop them) and the page's copies replace theirs. When it does not overlap, a gap would
 * separate the cache from the page, so the page alone is the cache.
 */
export function mergeNewest(cache: MessagesCache | undefined, fresh: MessagesCache): MessagesCache {
  const first = fresh.items[0]
  const newest = cache?.items.at(-1)
  if (!cache || !first || !newest || newest.id < first.id || !fresh.hasMore) return fresh
  const older = cache.items.filter((m) => m.id < first.id)
  return { items: [...older, ...fresh.items], hasMore: older.length > 0 ? cache.hasMore : fresh.hasMore }
}

/** A page of older messages read for the thread: ahead of what is cached, and `hasMore` is the page's. */
export function prependOlder(cache: MessagesCache, older: MessagesCache): MessagesCache {
  return { items: mergeMessages(cache.items, older.items), hasMore: older.hasMore }
}
