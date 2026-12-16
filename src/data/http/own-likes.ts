// Which posts this tab is reacting to (UX.4). The person's own `post.counts` event is ignored while this tab has the change in
// hand (a request is open, or one ended a moment ago: the event may come before or after the answer), so the answer is not
// overwritten; with no such change the event comes from another tab or device of the person, and it is applied.
import type { QueryClient } from '@tanstack/react-query'

/** How long after a change of this tab its own event is still taken for the echo of it. */
export const OWN_ECHO_MS = 5_000

interface State {
  open: Set<string>
  endedAt: Map<string, number>
}
const states = new WeakMap<QueryClient, State>()
const stateOf = (queryClient: QueryClient): State => {
  let state = states.get(queryClient)
  if (!state) states.set(queryClient, (state = { open: new Set(), endedAt: new Map() }))
  return state
}

export const ownLikes = {
  begin: (queryClient: QueryClient, postId: string) => void stateOf(queryClient).open.add(postId),
  end(queryClient: QueryClient, postId: string) {
    const state = stateOf(queryClient)
    state.open.delete(postId)
    state.endedAt.set(postId, Date.now())
  },
  /** True while this tab has a change of the post in hand, or ended one less than `OWN_ECHO_MS` ago. */
  active(queryClient: QueryClient, postId: string): boolean {
    const state = stateOf(queryClient)
    if (state.open.has(postId)) return true
    const ended = state.endedAt.get(postId)
    if (ended === undefined) return false
    if (Date.now() - ended < OWN_ECHO_MS) return true
    state.endedAt.delete(postId)
    return false
  },
}
