/**
 * Deferred code (SPEC §10.2). Parts that a person may never touch, such as a menu or a dialog, load by dynamic `import()`
 * and stay out of the first load of the feed. `once` makes one loader that imports a module a single time.
 */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | undefined
  return () =>
    (promise ??= load().catch((error: unknown) => {
      // A chunk that failed to load (weak network, an old file name after a deploy) is tried again by the next call.
      promise = undefined
      throw error
    }))
}

/** Starts a load nobody waits for. A failure is dropped here; the call that needs the code asks again. */
export function prefetch(load: () => Promise<unknown>): void {
  load().catch(() => undefined)
}

/** Runs `task` when the browser is idle after the page has loaded (a timer where `requestIdleCallback` does not exist). */
export function whenIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(task, { timeout: 4000 })
    return () => window.cancelIdleCallback(id)
  }
  const id = window.setTimeout(task, 1500)
  return () => window.clearTimeout(id)
}
