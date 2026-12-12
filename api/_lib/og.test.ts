// extractPreview (PLAN M7.1, SPEC §6.6, §8.4): the LinkPreview of a fetched page's <head>. Pure parsing, no network.
import { describe, expect, it } from 'vitest'
import { LinkPreviewSchema } from '../../shared/api.ts'
import { extractPreview } from './og.ts'

const page = (head: string) => `<!doctype html><html><head>${head}</head><body></body></html>`

describe('extractPreview', () => {
  it('parses the og tags, with an ISO fetchedAt, into a valid LinkPreview', async () => {
    const preview = await extractPreview(
      page(`
        <title>Fallback title</title>
        <meta property="og:title" content="Prompt patterns">
        <meta property="og:description" content="Ten prompts that work.">
        <meta property="og:image" content="https://cdn.site.test/cover.png">
        <meta property="og:site_name" content="Site">
        <link rel="icon" href="https://site.test/icon.png">`),
      'https://site.test/post',
    )
    expect(preview).toEqual({
      url: 'https://site.test/post',
      title: 'Prompt patterns',
      description: 'Ten prompts that work.',
      image: 'https://cdn.site.test/cover.png',
      siteName: 'Site',
      favicon: 'https://site.test/icon.png',
      fetchedAt: expect.any(String),
    })
    expect(new Date(preview.fetchedAt).toISOString()).toBe(preview.fetchedAt)
    expect(LinkPreviewSchema.safeParse(preview).success).toBe(true)
  })

  it('makes a relative og:image and favicon absolute against the final URL', async () => {
    const preview = await extractPreview(
      page('<meta property="og:image" content="../img/cover.jpg"><link rel="shortcut icon" href="/static/fav.ico">'),
      'https://site.test/blog/post/',
    )
    expect(preview.image).toBe('https://site.test/blog/img/cover.jpg')
    expect(preview.favicon).toBe('https://site.test/static/fav.ico')
  })

  it('makes a protocol-relative image absolute with the page scheme', async () => {
    const preview = await extractPreview(page('<meta property="og:image" content="//cdn.site.test/a.png">'), 'https://site.test/')
    expect(preview.image).toBe('https://cdn.site.test/a.png')
  })

  it('keeps only https images and icons: the app loads no others', async () => {
    const insecure = await extractPreview(
      page('<title>T</title><meta property="og:image" content="//cdn.site.test/a.png"><link rel="icon" href="/i.png">'),
      'http://site.test/',
    )
    expect(insecure).toMatchObject({ title: 'T', url: 'http://site.test/' })
    expect(insecure.image).toBeUndefined()
    expect(insecure.favicon).toBeUndefined()
    const mixed = await extractPreview(
      page('<meta property="og:image" content="http://cdn.site.test/a.png"><meta name="twitter:image" content="https://cdn.site.test/b.png">'),
      'https://site.test/',
    )
    expect(mixed.image).toBe('https://cdn.site.test/b.png')
  })

  it('defaults the favicon to /favicon.ico on the final origin', async () => {
    const preview = await extractPreview(page('<title>T</title>'), 'https://site.test/deep/page?q=1')
    expect(preview.favicon).toBe('https://site.test/favicon.ico')
  })

  it('takes the title from og:title, then twitter:title, then <title>', async () => {
    const both = page('<title>Doc</title><meta name="twitter:title" content="Tw"><meta property="og:title" content="Og">')
    expect((await extractPreview(both, 'https://site.test/')).title).toBe('Og')
    const twitter = page('<title>Doc</title><meta name="twitter:title" content="Tw">')
    expect((await extractPreview(twitter, 'https://site.test/')).title).toBe('Tw')
    expect((await extractPreview(page('<title>Doc</title>'), 'https://site.test/')).title).toBe('Doc')
  })

  it('takes the description from og:description, then twitter:description, then the meta description', async () => {
    const all = page(
      '<meta name="description" content="Meta"><meta name="twitter:description" content="Tw"><meta property="og:description" content="Og">',
    )
    expect((await extractPreview(all, 'https://site.test/')).description).toBe('Og')
    const twitter = page('<meta name="description" content="Meta"><meta name="twitter:description" content="Tw">')
    expect((await extractPreview(twitter, 'https://site.test/')).description).toBe('Tw')
    expect((await extractPreview(page('<meta name="description" content="Meta">'), 'https://site.test/')).description).toBe('Meta')
  })

  it('falls back to twitter:image when there is no og:image', async () => {
    const preview = await extractPreview(page('<meta name="twitter:image" content="/tw.png">'), 'https://site.test/a')
    expect(preview.image).toBe('https://site.test/tw.png')
  })

  it('drops images and favicons that are not http(s), and strips credentials from every URL', async () => {
    const scripted = await extractPreview(
      page('<meta property="og:image" content="javascript:alert(1)"><link rel="icon" href="data:image/png;base64,AAAA">'),
      'https://site.test/',
    )
    expect(scripted.image).toBeUndefined()
    expect(scripted.favicon).toBeUndefined()

    const withUser = await extractPreview(
      page('<meta property="og:image" content="https://u:p@cdn.site.test/a.png">'),
      'https://me:secret@site.test/page',
    )
    expect(withUser.url).toBe('https://site.test/page')
    expect(withUser.image).toBe('https://cdn.site.test/a.png')
    expect(withUser.favicon).toBe('https://site.test/favicon.ico')
    expect(LinkPreviewSchema.safeParse(withUser).success).toBe(true)
  })

  it('decodes entities, removes markup, collapses whitespace and trims', async () => {
    const preview = await extractPreview(
      page(`<title>
          A   &amp; B
        </title><meta property="og:description" content="&lt;b&gt;Bold&lt;/b&gt;   text&#10;here"><meta property="og:site_name" content="  ">`),
      'https://site.test/',
    )
    expect(preview.title).toBe('A & B')
    expect(preview.description).toBe('Bold text here')
    expect(preview.siteName).toBeUndefined()
  })

  it('removes bidi overrides and isolates, which could make a title render reversed', async () => {
    const preview = await extractPreview(page('<title>‮gnp.exe‬ and ⁧x⁩﻿</title>'), 'https://site.test/')
    expect(preview.title).toBe('gnp.exe and x')
  })

  it('limits the length of each text, in code points', async () => {
    const preview = await extractPreview(
      page(
        `<meta property="og:title" content="${'😀'.repeat(400)}"><meta property="og:description" content="${'d'.repeat(2000)}"><meta property="og:site_name" content="${'s'.repeat(300)}">`,
      ),
      'https://site.test/',
    )
    expect(Array.from(preview.title ?? '')).toHaveLength(300)
    expect(preview.description).toHaveLength(500)
    expect(preview.siteName).toHaveLength(100)
  })

  it('drops an image URL longer than 2048 characters', async () => {
    const preview = await extractPreview(page(`<meta property="og:image" content="/${'a'.repeat(2100)}.png">`), 'https://site.test/')
    expect(preview.image).toBeUndefined()
  })

  it('never runs scripts: a title set by script is not seen', async () => {
    const preview = await extractPreview(page('<script>document.title = "Injected"</script>'), 'https://site.test/')
    expect(preview.title).toBeUndefined()
  })

  it('returns only the url, favicon and fetchedAt for an empty or unparsable document', async () => {
    for (const html of ['', 'just text', '<<<>>>']) {
      const preview = await extractPreview(html, 'https://site.test/')
      expect(preview).toEqual({ url: 'https://site.test/', favicon: 'https://site.test/favicon.ico', fetchedAt: expect.any(String) })
    }
  })

  it('reports the given url, while relative URLs resolve against the final one', async () => {
    const preview = await extractPreview(page('<meta property="og:image" content="cover.png">'), 'https://cdn.test/a/b', 'https://short.test/x')
    expect(preview.url).toBe('https://short.test/x')
    expect(preview.image).toBe('https://cdn.test/a/cover.png')
    expect(preview.favicon).toBe('https://cdn.test/favicon.ico')
  })

  it('finds the icon from rel=icon or "shortcut icon", and falls back to apple-touch-icon', async () => {
    const icon = page('<link rel="apple-touch-icon" href="/apple.png"><link rel="ICON" href="/icon.svg">')
    expect((await extractPreview(icon, 'https://site.test/')).favicon).toBe('https://site.test/icon.svg')
    const shortcut = page('<link rel="shortcut icon" href="/s.ico">')
    expect((await extractPreview(shortcut, 'https://site.test/')).favicon).toBe('https://site.test/s.ico')
    const apple = page('<link rel="apple-touch-icon" href="/apple.png"><link rel="stylesheet" href="/x.css">')
    expect((await extractPreview(apple, 'https://site.test/')).favicon).toBe('https://site.test/apple.png')
  })

  it('reads og:image:secure_url and the first og:image of several', async () => {
    const two = page('<meta property="og:image" content="/one.png"><meta property="og:image" content="/two.png">')
    expect((await extractPreview(two, 'https://site.test/')).image).toBe('https://site.test/one.png')
    const secure = page('<meta property="og:image:secure_url" content="https://cdn.test/s.png">')
    expect((await extractPreview(secure, 'https://site.test/')).image).toBe('https://cdn.test/s.png')
  })

  it('stays fast on hostile text: 1 MB of "<" in the title and description', async () => {
    const lots = '<'.repeat(1_000_000)
    const started = performance.now()
    const preview = await extractPreview(
      `<html><head><meta property="og:description" content="${lots}"><meta name="twitter:title" content="${'<a'.repeat(500_000)}"><title>${lots}</title></head></html>`,
      'https://site.test/',
    )
    expect(performance.now() - started).toBeLessThan(1000)
    expect(preview.description).toBeUndefined()
    expect(preview.title).toBe('a'.repeat(300))
  })
})
