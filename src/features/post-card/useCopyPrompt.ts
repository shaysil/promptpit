import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'

/** How long Copy reads "Copied" (SPEC §6.4.3, §7.5). */
export const COPIED_MS = 2000

/**
 * Copy the whole prompt: `copied` is true for 2 s after a write that worked. A click while the write is still on its
 * way does nothing; a refusal (or no clipboard in an insecure context) toasts and never claims "Copied"; a write that
 * finishes after the post left the screen sets nothing.
 */
export function useCopyPrompt(prompt: string): { copied: boolean; copy: () => void } {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(true)
  const busy = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])

  async function write() {
    if (busy.current) return
    busy.current = true
    let ok = true
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      ok = false
    } finally {
      busy.current = false
    }
    if (!mounted.current) return
    if (!ok) {
      toast.error(t('postCard.prompt.copyFailed'))
      return
    }
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), COPIED_MS)
  }

  return { copied, copy: () => void write() }
}
