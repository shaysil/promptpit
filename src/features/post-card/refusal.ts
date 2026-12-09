import type { DataErrorCode } from '@/data'

/** What to say when the server refuses an edit or delete for good (retrying cannot help); undefined otherwise. */
export function refusalKey(code: DataErrorCode): 'post.cantChange' | 'post.notFound' | undefined {
  if (code === 'forbidden') return 'post.cantChange'
  return code === 'not_found' ? 'post.notFound' : undefined
}
