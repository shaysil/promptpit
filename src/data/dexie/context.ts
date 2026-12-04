import { PromptPitDB } from './db'

/** Everything a repository implementation needs. `now` and `rng` are injected so rules are testable. */
export interface DataContext {
  db: PromptPitDB
  now: () => Date
  rng: () => number
}

export interface DataContextOptions {
  db?: PromptPitDB
  now?: () => Date
  rng?: () => number
}

export function createDataContext(opts: DataContextOptions = {}): DataContext {
  return {
    db: opts.db ?? new PromptPitDB(), // Dexie opens lazily, so constructing is free and never throws.
    now: opts.now ?? (() => new Date()),
    rng: opts.rng ?? Math.random,
  }
}
