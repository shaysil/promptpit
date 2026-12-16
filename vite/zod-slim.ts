// Drops zod's JSON Schema generation and the schema introspection getters from the browser build (SPEC §10.2). zod classic wires `toJSONSchema`, the Standard Schema
// `jsonSchema` methods and a `processJSONSchema` closure into every schema class, so a bundler cannot drop the generator even
// though this app never calls it (about 4 KB gzip in the feed route). The plugin removes those wirings from
// `zod/v4/classic/schemas.js` while the build reads it, and the generator then falls out by tree shaking. Parsing, the checks
// and the error messages are not touched. `api/` and the tests run the unpatched zod: only `vite build` applies this.
// The same goes for the read-only getters `minLength`, `maxLength`, `format`, `minValue`, `maxValue`, `isInt`, `minDate` and `maxDate`: they
// read a schema's checks through the same JSON Schema module, and nothing here asks a schema for them (about 0.5 KB gzip).
// These getters are not in the browser build: reading one in src/ or shared/ finds it missing (src/architecture.test.ts flags it).
// `slimZod` throws when zod's file no longer looks as expected (a zod upgrade), so the saving cannot vanish unseen.
import type { Plugin } from 'vite'

const FILE = /[\\/]node_modules[\\/]zod[\\/]v4[\\/]classic[\\/]schemas\.js$/

const STEPS: { name: string; pattern: RegExp; replacement: string }[] = [
  { name: 'processJSONSchema lines', pattern: /^[ \t]*inst\._zod\.processJSONSchema = [^\n]*\n/gm, replacement: '' },
  { name: 'toJSONSchema method', pattern: /^[ \t]*toJSONSchema\(params\) \{\n[^\n]*\n[ \t]*\},\n/m, replacement: '' },
  {
    name: 'standard jsonSchema',
    pattern: /^[ \t]*jsonSchema: \{\n[^\n]*createStandardJSONSchemaMethod[^\n]*\n[^\n]*createStandardJSONSchemaMethod[^\n]*\n[ \t]*\},\n/m,
    replacement: '',
  },
  {
    name: 'introspection getters',
    pattern:
      /^ {4}(?:format|minLength|maxLength|minValue|maxValue|isInt|minDate|maxDate): \(inst\) => (?:processors\.aggregateChecks\(inst\)[^\n]*\n|\{\n(?: {8}[^\n]*\n)*? {4}\},\n)/gm,
    replacement: '',
  },
  {
    name: 'to-json-schema import',
    pattern: /^import \{ createStandardJSONSchemaMethod, createToJSONSchemaMethod \} from "\.\.\/core\/to-json-schema\.js";\n/m,
    replacement: '',
  },
]

const LEFTOVERS = ['processJSONSchema', 'toJSONSchema', 'createStandardJSONSchemaMethod', 'createToJSONSchemaMethod', 'aggregateChecks']

/** The source of zod's classic schemas without the JSON Schema wiring; throws when a step finds nothing to remove. */
export function slimZod(source: string): string {
  let out = source
  for (const { name, pattern, replacement } of STEPS) {
    const next = out.replace(pattern, replacement)
    if (next === out) throw new Error(`zod-slim: cannot find the ${name} in zod/v4/classic/schemas.js (did zod change?)`)
    out = next
  }
  // Whatever still names the generator would keep it in the bundle: fail the build instead of shipping the weight.
  for (const word of LEFTOVERS) {
    if (out.includes(word)) throw new Error(`zod-slim: "${word}" is still in zod/v4/classic/schemas.js after slimming (did zod change?)`)
  }
  return out
}

export function zodSlimPlugin(): Plugin {
  return {
    name: 'promptpit:zod-slim',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      return FILE.test(id.split('?')[0]!) ? { code: slimZod(code), map: null } : null
    },
  }
}
