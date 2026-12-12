// Writes the media test fixtures to shared/rules/__fixtures__/media/ from the byte builders next to them:
//   node scripts/write-media-fixtures.ts
// `scripts/media-fixtures.test.ts` fails when a committed file differs from what the builders produce.
import { mkdirSync, writeFileSync } from 'node:fs'
import { FIXTURES } from '../shared/rules/__fixtures__/media/build.ts'

const dir = new URL('../shared/rules/__fixtures__/media/', import.meta.url)
mkdirSync(dir, { recursive: true })
for (const [name, bytes] of Object.entries(FIXTURES)) writeFileSync(new URL(name, dir), bytes)
console.log(`wrote ${Object.keys(FIXTURES).length} fixtures to shared/rules/__fixtures__/media/`)
