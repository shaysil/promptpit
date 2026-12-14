import { useEffect, useState } from 'react'
import { WifiOffIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useConnectionState, type ConnectionState } from '@/data'

/** The first 2 s of "Connecting…" are hidden (RC-spec §8): a socket that opens at once never flashes a status. */
export const CONNECTING_DELAY_MS = 2000

/**
 * The slim status line at the top of a thread (RC-spec §8): nothing while the socket is open (or the person is signed out),
 * "Connecting…" once the first connect has taken 2 s, and "Reconnecting…" the moment it drops. It never moves the messages
 * below it more than its own height, and a polite status region speaks the change.
 */
export function ConnectionLineView({ state }: { state: ConnectionState }) {
  const { t } = useTranslation()
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (state !== 'connecting') {
      setLate(false)
      return
    }
    const timer = setTimeout(() => setLate(true), CONNECTING_DELAY_MS)
    return () => clearTimeout(timer)
  }, [state])
  const shown = state === 'reconnecting' ? 'reconnecting' : state === 'connecting' && late ? 'connecting' : null
  if (!shown) return null
  return (
    <p
      role="status"
      data-slot="connection-line"
      className="m-0 flex items-center justify-center gap-1.5 border-b border-line bg-surface px-4 py-1 text-small text-muted"
    >
      <WifiOffIcon aria-hidden className="size-3.5" />
      {t(`chat.connection.${shown}`)}
    </p>
  )
}

/** The line for this tab's socket. */
export function ConnectionLine() {
  return <ConnectionLineView state={useConnectionState()} />
}
