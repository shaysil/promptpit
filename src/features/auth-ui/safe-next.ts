/**
 * Where to go after signing in. Only a same-origin path starting with exactly one "/" passes: "//host" and "/\host"
 * are other origins to a browser, and its URL parser drops tabs and newlines, so control characters are refused too.
 */
export function safeNext(next: string | null): string {
  if (!next || next[0] !== '/' || next[1] === '/') return '/'
  // oxlint-disable-next-line no-control-regex
  return /[\\\u0000-\u001f]/.test(next) ? '/' : next
}

/** `path` carrying `?next=`; the feed is the default destination, so it is left out. */
export function withNext(path: string, next: string): string {
  return next === '/' ? path : `${path}?next=${encodeURIComponent(next)}`
}
