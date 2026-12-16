// How the router and the overlay registry load the composer and the edit dialog: the Code and listing strings first
// (`market.en.json` / `market.he.json`, src/i18n/market.ts), so the first render never shows a raw key. This module is
// itself lazy, so none of the loader is in the entry chunk, which has no room for it (SPEC §10.2).
import { ensureMarketStrings } from '@/i18n/market'

export async function loadComposerDialog() {
  const [module] = await Promise.all([import('./ComposerDialog'), ensureMarketStrings()])
  return { default: module.ComposerDialog }
}

export async function loadComposerPage() {
  const [module] = await Promise.all([import('./ComposerPage'), ensureMarketStrings()])
  return module
}

export async function loadEditPostDialog() {
  const [module] = await Promise.all([import('@/features/post-card/EditPostDialog'), ensureMarketStrings()])
  return { default: module.EditPostDialog }
}
