// Finding a repo's live site (PLAN M6.3, SPEC §6.5.2): Pages first (confirmed, final URL), then the homepage field.
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { describe, expect, it, vi } from 'vitest'
import { server as msw } from '../_test/setup.ts'
import { confirmLiveUrl, defaultPagesUrl, resolveLiveUrl } from './live-url.ts'

describe('defaultPagesUrl', () => {
  it('is the user or organization site for a repo named <owner>.github.io, in any letter case', () => {
    expect(defaultPagesUrl('maya', 'maya.github.io')).toBe('https://maya.github.io/')
    expect(defaultPagesUrl('Maya', 'MAYA.github.io')).toBe('https://maya.github.io/')
  })

  it('is the project path otherwise, with the owner in lower case', () => {
    expect(defaultPagesUrl('Maya', 'Prompt-Gallery')).toBe('https://maya.github.io/Prompt-Gallery/')
    expect(defaultPagesUrl('maya', 'other.github.io')).toBe('https://maya.github.io/other.github.io/')
  })
})

describe('resolveLiveUrl', () => {
  const base = { owner: 'maya', name: 'prompt-gallery', hasPages: false, homepage: null }

  it('uses the confirmed (final) Pages URL first, even with a homepage', async () => {
    const confirm = vi.fn(async () => 'https://gallery.example/')
    expect(await resolveLiveUrl({ ...base, hasPages: true, homepage: 'https://x.vercel.app' }, confirm)).toEqual({
      url: 'https://gallery.example/',
      source: 'pages',
    })
    expect(confirm).toHaveBeenCalledWith('https://maya.github.io/prompt-gallery/')
  })

  it('falls back to the homepage when Pages does not confirm, or confirms to a non-https page', async () => {
    for (const answer of [null, 'http://gallery.example/']) {
      expect(await resolveLiveUrl({ ...base, hasPages: true, homepage: 'https://x.vercel.app' }, async () => answer)).toEqual({
        url: 'https://x.vercel.app',
        source: 'homepage',
      })
    }
  })

  it('uses an https homepage without a confirming request when there is no Pages site', async () => {
    const confirm = vi.fn(async () => null)
    expect(await resolveLiveUrl({ ...base, homepage: 'https://x.vercel.app' }, confirm)).toEqual({ url: 'https://x.vercel.app', source: 'homepage' })
    expect(confirm).not.toHaveBeenCalled()
  })

  it('is null with neither', async () => {
    expect(await resolveLiveUrl(base, async () => null)).toBeNull()
  })

  it('takes an http homepage as its https address (same host, path and query), without a confirming request', async () => {
    const confirm = vi.fn(async () => null)
    expect(await resolveLiveUrl({ ...base, homepage: 'http://vite.dev' }, confirm)).toEqual({ url: 'https://vite.dev', source: 'homepage' })
    expect(await resolveLiveUrl({ ...base, homepage: 'HTTP://x.example/app/?tab=1#top' }, confirm)).toEqual({
      url: 'https://x.example/app/?tab=1#top',
      source: 'homepage',
    })
    expect(confirm).not.toHaveBeenCalled()
  })

  it('drops credentials from an upgraded http homepage', async () => {
    expect(await resolveLiveUrl({ ...base, homepage: 'http://me:secret@x.example/app' }, async () => null)).toEqual({
      url: 'https://x.example/app',
      source: 'homepage',
    })
  })

  it('is null for a homepage that is not http(s)', async () => {
    for (const homepage of ['javascript:alert(1)', 'ftp://x.example/', 'x.example', 'data:text/html,hi']) {
      expect(await resolveLiveUrl({ ...base, homepage }, async () => null)).toBeNull()
    }
  })
})

describe('confirmLiveUrl', () => {
  it('follows redirects and answers the final URL when it is below 400', async () => {
    msw.use(
      http.get('https://maya.github.io/prompt-gallery/', () => HttpResponse.redirect('https://gallery.example/', 301)),
      http.get('https://gallery.example/', () => new HttpResponse('<html></html>', { headers: { 'Content-Type': 'text/html' } })),
    )
    expect(await confirmLiveUrl('https://maya.github.io/prompt-gallery/')).toBe('https://gallery.example/')
  })

  it('is null for a 404, a network failure or a blocked address', async () => {
    msw.use(
      http.get('https://maya.github.io/missing/', () => new HttpResponse('Not found', { status: 404 })),
      http.get('https://maya.github.io/down/', () => HttpResponse.error()),
    )
    expect(await confirmLiveUrl('https://maya.github.io/missing/')).toBeNull()
    expect(await confirmLiveUrl('https://maya.github.io/down/')).toBeNull()
    expect(await confirmLiveUrl('https://127.0.0.1/')).toBeNull()
  })
})
