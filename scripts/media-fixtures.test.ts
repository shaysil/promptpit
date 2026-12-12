import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FIXTURES } from '../shared/rules/__fixtures__/media/build.ts'
import { MEDIA_LIMITS, sniffImage } from '../shared/rules/media.ts'

const dir = new URL('../shared/rules/__fixtures__/media/', import.meta.url)

describe('media fixture files (shared/rules/__fixtures__/media)', () => {
  it('match the byte builders and stay within 2 KB (run: node scripts/write-media-fixtures.ts)', () => {
    const onDisk = readdirSync(dir).filter((f) => f !== 'README.md' && f !== 'build.ts')
    expect(onDisk.sort()).toEqual(Object.keys(FIXTURES).sort())
    for (const [name, bytes] of Object.entries(FIXTURES)) {
      const file = readFileSync(new URL(name, dir))
      expect(file.length, name).toBeLessThanOrEqual(2048)
      expect(Uint8Array.from(file), name).toEqual(bytes)
    }
  })

  it('are sniffed from their first bytes as files', () => {
    const head = (name: string) => Uint8Array.from(readFileSync(new URL(name, dir)).subarray(0, MEDIA_LIMITS.headBytes))
    expect(sniffImage(head('webp-vp8l.webp'))).toEqual({ format: 'webp', width: 31, height: 21, animated: false })
    expect(sniffImage(head('animated.gif'))).toEqual({ format: 'gif', width: 40, height: 30, animated: true })
    expect(sniffImage(head('page.html'))).toBeNull()
  })
})
