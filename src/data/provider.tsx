import { useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { createHttpDataLayer } from './http/layer'
import type { DataLayer } from './repos'

const DataContext = createContext<DataLayer | null>(null)

/**
 * The one place that chooses the data-layer implementation (SPEC §8.3). Without a `layer` prop it creates the HTTP
 * layer once, on the surrounding QueryClient; tests pass their own. Creating the layer sends nothing.
 */
export function DataProvider({ layer, children }: { layer?: DataLayer; children: ReactNode }) {
  const queryClient = useQueryClient()
  const [fallback] = useState(() => layer ?? createHttpDataLayer({ queryClient }))
  return <DataContext.Provider value={layer ?? fallback}>{children}</DataContext.Provider>
}

export function useData(): DataLayer {
  const layer = useContext(DataContext)
  if (!layer) throw new Error('useData must be used inside <DataProvider>')
  return layer
}
