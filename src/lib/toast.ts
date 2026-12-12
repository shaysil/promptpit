// The app's `toast` (SPEC §10.2). Sonner, the toast library and its Toaster, loads on the first toast, or when the page is
// idle, and not with the feed. The calls keep sonner's shape: `toast(message, options)` and its `success`, `error` and
// `dismiss`. Each returns the id at once; before sonner has loaded, the call waits for it and keeps that order.
import type { ExternalToast } from 'sonner'
import { once } from './deferred'

type Sonner = typeof import('sonner')
type Kind = 'message' | 'success' | 'error'

const load = once(() => import('sonner'))
let sonner: Sonner | undefined
let wanted = false
let counter = 0
const listeners = new Set<() => void>()

/** Loads sonner, and keeps it for the calls that come after. */
export function loadToasts(): Promise<Sonner> {
  return load().then((module) => (sonner = module))
}

/** True from the first toast on: the Toaster (ToasterHost) mounts then. */
export const toastsWanted = (): boolean => wanted

/** Calls `listener` each time a toast is asked for (the host mounts the Toaster, and asks again after a failed load). Returns the stop function. */
export function onToastsWanted(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

function want(): void {
  wanted = true
  listeners.forEach((listener) => listener())
}

function run(kind: Kind, module: Sonner, message: string, data?: ExternalToast): string | number {
  // `data` only when there is one, so the call is the same as a direct one.
  const call = kind === 'message' ? module.toast : module.toast[kind]
  return data === undefined ? call(message) : call(message, data)
}

/** Calls made before sonner arrived, in order. A failed load keeps them; the next load that works shows them. */
const queued: ((module: Sonner) => void)[] = []
const QUEUE_MAX = 20

function flush(module: Sonner): void {
  for (const call of queued.splice(0)) call(module)
}

function later(call: (module: Sonner) => void): void {
  queued.push(call)
  if (queued.length > QUEUE_MAX) queued.shift()
  loadToasts().then(flush, () => undefined)
}

function show(kind: Kind, message: string, data?: ExternalToast): string | number {
  want()
  if (sonner) return run(kind, sonner, message, data)
  const id = data?.id ?? `pp-toast-${++counter}`
  later((module) => void run(kind, module, message, { ...data, id }))
  return id
}

export const toast = Object.assign((message: string, data?: ExternalToast) => show('message', message, data), {
  success: (message: string, data?: ExternalToast) => show('success', message, data),
  error: (message: string, data?: ExternalToast) => show('error', message, data),
  dismiss: (id?: string | number): void => {
    if (sonner) void sonner.toast.dismiss(id)
    else later((module) => void module.toast.dismiss(id))
  },
})
