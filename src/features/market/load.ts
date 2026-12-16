// How the post menu, the router and the post page load the listing screens: the market strings first (`market.en.json` /
// `market.he.json`, src/i18n/market.ts), so the first render never shows a raw key. This module is itself lazy, so none of it
// is in the entry chunk, which has no room for it (SPEC §10.2).
import { ensureMarketStrings } from '@/i18n/market'

export async function loadListingDialog() {
  const [module] = await Promise.all([import('./ListingDialog'), ensureMarketStrings()])
  return { default: module.ListingDialog }
}

export async function loadMarketPanel() {
  const [module] = await Promise.all([import('./MarketPanel'), ensureMarketStrings()])
  return { default: module.MarketPanel }
}

export async function loadListingNotes() {
  const [module] = await Promise.all([import('./ListingNotes'), ensureMarketStrings()])
  return { default: module.ListingNotes }
}

export async function loadMarketTabs() {
  const [module] = await Promise.all([import('./MarketTabs'), ensureMarketStrings()])
  return { default: module.MarketTabs }
}
