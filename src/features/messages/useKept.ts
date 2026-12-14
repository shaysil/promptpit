import { useState } from 'react'

/**
 * The latest `value` that was not `undefined`, kept while `keep` is true. The data hooks give no data while the device is
 * offline; a form or an open screen uses this to stay as the person last saw it, so what they typed is not thrown away.
 */
export function useKept<T>(value: T | undefined, keep: boolean): T | undefined {
  const [kept, setKept] = useState<T | undefined>(value)
  if (value !== undefined && value !== kept) setKept(value)
  return value ?? (keep ? kept : undefined)
}
