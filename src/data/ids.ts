import { monotonicFactory } from 'ulidx'

const ulid = monotonicFactory()

/** A new ULID. Monotonic: ids created in order sort in order, even within the same millisecond. */
export function newId(): string {
  return ulid()
}
