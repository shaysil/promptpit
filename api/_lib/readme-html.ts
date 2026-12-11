// GitHub's rendered README made safe to show (SPEC §6.5.4): relative links and images become absolute GitHub URLs, then
// rehype-sanitize's default schema (GitHub's own rules) drops scripts, event handlers, styles, frames and unsafe
// protocols. Server-only: the client renders the result as it is.
import rehypeParse from 'rehype-parse'
import rehypeSanitize from 'rehype-sanitize'
import rehypeStringify from 'rehype-stringify'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'

export interface ReadmeContext {
  owner: string
  repo: string
  ref: string
  /** The README's path in the repo (`docs/README.md`); relative URLs resolve from its folder. Default: the root. */
  path?: string
}

/** Resolves relative paths in a sandbox origin: `..` never climbs above its root. */
const SANDBOX = 'https://readme.invalid'
const CLOBBER_PREFIX = 'user-content-'

const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/')

/** `value` made absolute under `base`, or `value` unchanged when it is an anchor or already absolute. */
function absolutize(value: string, base: string, dir: string): string {
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.startsWith('#')) return value
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  let resolved: URL
  try {
    resolved = new URL(trimmed, `${SANDBOX}/${dir}`)
  } catch {
    return value
  }
  // Another origin means the value had its own scheme (https:, mailto:, javascript:): the sanitizer decides on it.
  if (resolved.origin !== SANDBOX) return value
  return `${base}${resolved.pathname}${resolved.search}${resolved.hash}`
}

/** The README HTML with absolute URLs, sanitized. */
export async function processReadmeHtml(html: string, ctx: ReadmeContext): Promise<string> {
  const repo = `${encodeURIComponent(ctx.owner)}/${encodeURIComponent(ctx.repo)}`
  const ref = encodePath(ctx.ref)
  const raw = `https://raw.githubusercontent.com/${repo}/${ref}`
  const blob = `https://github.com/${repo}/blob/${ref}`
  const slash = ctx.path?.lastIndexOf('/') ?? -1
  const dir = slash >= 0 ? encodePath(ctx.path!.slice(0, slash + 1)) : ''

  const tree = unified().use(rehypeParse, { fragment: true }).parse(html)
  visit(tree, 'element', (node) => {
    const props = node.properties
    if (typeof props.src === 'string') props.src = absolutize(props.src, raw, dir)
    if (typeof props.href === 'string') props.href = absolutize(props.href, blob, dir)
    if (props.srcSet !== undefined && props.srcSet !== null) {
      const candidates = Array.isArray(props.srcSet) ? props.srcSet.map(String) : String(props.srcSet).split(',')
      props.srcSet = candidates
        .map((candidate) => {
          const [url = '', ...descriptor] = candidate.trim().split(/\s+/)
          return [absolutize(url, raw, dir), ...descriptor].join(' ')
        })
        .join(', ')
    }
    // GitHub already prefixes ids; the sanitizer adds the prefix again, so it is removed here once.
    for (const key of ['id', 'name'] as const) {
      const value = props[key]
      if (typeof value === 'string' && value.startsWith(CLOBBER_PREFIX)) props[key] = value.slice(CLOBBER_PREFIX.length)
    }
  })
  const output = unified().use(rehypeSanitize).use(rehypeStringify)
  return output.stringify(await output.run(tree))
}
