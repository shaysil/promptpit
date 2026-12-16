import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { parseAst } from 'vite'
import { describe, expect, it } from 'vitest'
import { slimZod, zodSlimPlugin } from './zod-slim.ts'

const require = createRequire(import.meta.url)
const schemasPath = path.join(path.dirname(require.resolve('zod/package.json')), 'v4', 'classic', 'schemas.js')
const source = readFileSync(schemasPath, 'utf8')

describe('slimZod', () => {
  it('removes the JSON Schema wiring of the installed zod and keeps the checks it still needs', () => {
    const slim = slimZod(source)
    expect(source).toContain('processJSONSchema')
    expect(slim).not.toContain('processJSONSchema')
    expect(slim).not.toContain('toJSONSchema')
    expect(slim).not.toContain('createStandardJSONSchemaMethod')
    expect(slim).not.toContain('createToJSONSchemaMethod')
    // `minLength`, `maxValue` and friends read the checks through this helper; nothing here asks a schema for them.
    expect(source).toContain('processors.aggregateChecks(inst)')
    expect(slim).not.toContain('aggregateChecks')
    // The checks, the methods beside the getters and the parsing stay.
    expect(slim).toContain('regex(...args)')
    expect(slim).toContain('gte(value, params)')
    expect(slim).toContain('core.$ZodNumber.init(inst, def)')
  })

  it('leaves a module that still parses (a broken brace would fail the build, not only the bundle size)', () => {
    expect(() => parseAst(source)).not.toThrow()
    expect(() => parseAst(slimZod(source))).not.toThrow()
  })

  it('throws when zod looks different (a zod upgrade), so the saving cannot vanish unseen', () => {
    expect(() => slimZod('export const nothing = 1\n')).toThrow(/zod-slim: cannot find/)
  })
})

describe('slimZod leftovers', () => {
  it('throws when the slimmed source still names the generator, so the build fails', () => {
    expect(() => slimZod(`${source}\nexport const more = (x) => x.toJSONSchema()\n`)).toThrow(/"toJSONSchema" is still in/)
    expect(() => slimZod(`${source}\nexport const more = (inst) => processJSONSchema(inst)\n`)).toThrow(/"processJSONSchema" is still in/)
  })
})

describe('zodSlimPlugin', () => {
  const plugin = zodSlimPlugin()
  const transform = plugin.transform as (code: string, id: string) => { code: string } | null

  it('applies only to the classic schemas of zod, and only in the build', () => {
    expect(plugin.apply).toBe('build')
    expect(transform(source, schemasPath)?.code).not.toContain('processJSONSchema')
    expect(transform(source, schemasPath.replace(/\//g, '\\') + '?v=1')?.code).toBeDefined()
    expect(transform('x', '/node_modules/zod/v4/core/schemas.js')).toBeNull()
    expect(transform('x', '/src/app.ts')).toBeNull()
  })
})
