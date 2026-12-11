// processReadmeHtml (PLAN M6.4, SPEC §6.5.4): GitHub's rendered README, with relative links and images made absolute and
// then sanitized with rehype-sanitize's default (GitHub-like) schema.
import { describe, expect, it } from 'vitest'
import { processReadmeHtml } from './readme-html.ts'

const ctx = { owner: 'maya', repo: 'prompt-gallery', ref: 'main' }
const RAW = 'https://raw.githubusercontent.com/maya/prompt-gallery/main'
const BLOB = 'https://github.com/maya/prompt-gallery/blob/main'

describe('processReadmeHtml', () => {
  it('makes a relative image src an absolute raw URL', async () => {
    const html = await processReadmeHtml('<p><img src="media/logo.svg" alt="Logo"></p>', ctx)
    expect(html).toContain(`src="${RAW}/media/logo.svg"`)
    expect(html).toContain('alt="Logo"')
  })

  it('makes a relative link an absolute blob URL, keeps #anchors and absolute links', async () => {
    const html = await processReadmeHtml(
      '<p><a href="docs/setup.md">Setup</a> <a href="#install">Install</a> <a href="https://vite.dev/guide">Vite</a></p>',
      ctx,
    )
    expect(html).toContain(`href="${BLOB}/docs/setup.md"`)
    expect(html).toContain('href="#install"')
    expect(html).toContain('href="https://vite.dev/guide"')
  })

  it('resolves ./, ../ and root-relative paths against the README folder, never above the repo root', async () => {
    const html = await processReadmeHtml(
      '<img src="./a.png"><img src="../b.png"><img src="/c.png"><img src="../../../../d.png"><a href="e.md?plain=1#L2">e</a>',
      { ...ctx, path: 'docs/guide/README.md' },
    )
    expect(html).toContain(`src="${RAW}/docs/guide/a.png"`)
    expect(html).toContain(`src="${RAW}/docs/b.png"`)
    expect(html).toContain(`src="${RAW}/c.png"`)
    expect(html).toContain(`src="${RAW}/d.png"`)
    expect(html).toContain(`href="${BLOB}/docs/guide/e.md?plain=1#L2"`)
  })

  it('makes a protocol-relative URL https, and rewrites srcset in <picture>', async () => {
    const html = await processReadmeHtml(
      '<picture><source media="(prefers-color-scheme: dark)" srcset="media/dark.png 1x, media/dark@2x.png 2x"><img src="//cdn.example/x.png"></picture>',
      ctx,
    )
    expect(html).toContain(`srcset="${RAW}/media/dark.png 1x, ${RAW}/media/dark@2x.png 2x"`)
    expect(html).toContain('src="https://cdn.example/x.png"')
  })

  it('encodes the ref and keeps an already encoded path as it is', async () => {
    const html = await processReadmeHtml('<img src="my%20shot.png"><img src="a b.png">', { ...ctx, ref: 'feature/x' })
    expect(html).toContain('src="https://raw.githubusercontent.com/maya/prompt-gallery/feature/x/my%20shot.png"')
    expect(html).toContain('src="https://raw.githubusercontent.com/maya/prompt-gallery/feature/x/a%20b.png"')
  })

  it('strips <script>, event handlers, javascript: links and data: images', async () => {
    const html = await processReadmeHtml(
      [
        '<script>alert(1)</script>',
        '<img src="x.png" onerror="alert(2)">',
        '<a href="javascript:alert(3)">j</a>',
        '<a href="\tjavascript:alert(4)">t</a>',
        '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">',
        '<iframe src="https://evil.example"></iframe>',
        '<p style="position:fixed" onclick="alert(5)">ok</p>',
      ].join(''),
      ctx,
    )
    expect(html).not.toMatch(/<script|onerror|onclick|javascript:|data:image|<iframe|style=/i)
    expect(html).not.toContain('alert(')
    expect(html).toContain(`src="${RAW}/x.png"`)
    expect(html).toContain('<p>ok</p>')
  })

  it('gives GitHub user-content ids one prefix, not two', async () => {
    const html = await processReadmeHtml('<h2><a id="user-content-install" href="#install">Install</a></h2><p id="note">n</p>', ctx)
    expect(html).toContain('id="user-content-install"')
    expect(html).not.toContain('user-content-user-content-')
    expect(html).toContain('id="user-content-note"')
  })
})
