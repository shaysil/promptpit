import { createContext, useContext, useState, type ReactNode } from 'react'
import { createDexieDataLayer } from './dexie/layer'
import type { DataLayer } from './repos'

const DataContext = createContext<DataLayer | null>(null)

/**
 * The one place that chooses the data-layer implementation (SPEC §8.3). Without a `layer` prop it
 * creates the Dexie layer once; tests pass their own. Creating the layer opens nothing.
 */
export function DataProvider({ layer, children }: { layer?: DataLayer; children: ReactNode }) {
  const [fallback] = useState(() => layer ?? createDexieDataLayer())
  return <DataContext.Provider value={layer ?? fallback}>{children}</DataContext.Provider>
}

export function useData(): DataLayer {
  const layer = useContext(DataContext)
  if (!layer) throw new Error('useData must be used inside <DataProvider>')
  return layer
}
