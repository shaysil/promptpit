// The people behind mentions, in the code the feed route loads at once (SPEC §10.2): `MentionText` and the length counters need only the
// current handles. The input's logic (the picker, the keys, the ranges) is in useMentionState.tsx, which only the composers load.
import { useCallback, useMemo } from 'react'
import type { HandleOf } from '@shared/rules/mentions.ts'
import { useCurrentUser, useFriends, useUsers } from '@/data'

/** The cohort and the current handles. `ready` is false until the list has arrived (or while it cannot be read). */
function usePeople() {
  const users = useUsers().data
  const byId = useMemo(() => new Map((users ?? []).map((user) => [user.id, user])), [users])
  const handleOf = useCallback<HandleOf>((id) => byId.get(id)?.handle, [byId])
  return { users, ready: users !== undefined, handleOf }
}

/** Who can be mentioned and who is a friend. */
export function useMentionDirectory() {
  const people = usePeople()
  const me = useCurrentUser()
  const friends = useFriends(me?.id ?? '').data
  const friendIds = useMemo(() => new Set((friends ?? []).map((friend) => friend.id)), [friends])
  return { ...people, friendIds }
}

/** The current handles, for showing a stored text to a reader (`MentionText`): `ready` is false until the cohort has arrived. */
export function useMentionNames(): { ready: boolean; handleOf: HandleOf } {
  const { ready, handleOf } = usePeople()
  return { ready, handleOf }
}

// While the people are not known the shortest handle is assumed, so a length is never counted too high.
const SHORTEST: HandleOf = () => 'xyz'

/** The current handle of a person, for lengths and counters (`displayLength(value, useHandleOf())`). */
export function useHandleOf(): HandleOf {
  const { ready, handleOf } = usePeople()
  return ready ? handleOf : SHORTEST
}
