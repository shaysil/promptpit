// Two sample sites for the link preview (SPEC §6.6), so a link card has real-looking content with nothing fetched. The
// local e2e server (`PP_GITHUB_FIXTURES=1`, api/_lib/github-fixtures.ts) and the unit tests' route mocks (src/mocks/handlers.ts)
// both answer from this table. Any other address gets a preview made from its host name.
import type { LinkPreview } from './domain/types.ts'

type SampleSite = Omit<LinkPreview, 'url' | 'fetchedAt'>

/** By host name. One English site with an image, one Hebrew site without (the card's text direction follows its text). */
export const SAMPLE_SITES: Readonly<Record<string, SampleSite>> = {
  'articles.example.com': {
    title: 'Ten prompt patterns that work',
    description: 'A short guide to prompts that give the same good answer twice.',
    image: 'https://articles.example.com/cover.png',
    siteName: 'Example Articles',
    favicon: 'https://articles.example.com/favicon.ico',
  },
  'maamar.example.com': {
    title: 'עשרה דפוסי פרומפט שעובדים',
    description: 'מדריך קצר לפרומפטים שנותנים את אותה תשובה טובה פעמיים.',
    siteName: 'מאמרים לדוגמה',
    favicon: 'https://maamar.example.com/favicon.ico',
  },
}

/** The preview of `url` from the sample sites, else from its host name alone. */
export function samplePreview(url: string, now: Date = new Date()): LinkPreview {
  const { hostname } = new URL(url)
  const site = SAMPLE_SITES[hostname] ?? { title: hostname, siteName: hostname }
  return { url, ...site, fetchedAt: now.toISOString() }
}
