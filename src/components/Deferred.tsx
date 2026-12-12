import { useEffect, type ComponentType } from 'react'
import { useDeferredModule } from '@/lib/useDeferred'

/**
 * Renders a component whose code loads after the first paint (SPEC §10.2), and nothing until it has. A load that fails
 * leaves nothing in its place; it never reaches an error boundary, so a missing chunk cannot replace the app shell.
 * `load` is a stable function (a module-level `once(() => import(...))`).
 */
export function Deferred({ load }: { load: () => Promise<{ default: ComponentType }> }) {
  const { module, request } = useDeferredModule(load)
  useEffect(request, [request])
  const View = module?.default
  return View ? <View /> : null
}
