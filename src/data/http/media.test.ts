// MediaRepo (PLAN IM.14, IM-spec "Client"): the ticket, the browser's own POST to the bucket (XHR, for progress) and `complete`.
// The bucket is an msw handler on another origin; the app routes are msw handlers too.
import { QueryClient, onlineManager } from '@tanstack/react-query'
import { HttpResponse, delay } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadTicketSchema, type MediaWire } from '@shared/data-api.ts'
import { DataError } from '@shared/domain/errors.ts'
import type { ProcessedImage } from '@/lib/image/types'
import type { DataLayer } from '../repos'
import { createHttpDataLayer } from './layer'
import { mediaExists } from './media-exists'
import { data, failure, server, sessionHandlers } from './test-server'

const processImage = vi.hoisted(() => vi.fn())
vi.mock('@/lib/image/process', () => ({ processImage }))

const BUCKET = 'https://bucket.test/'
const TICKET = { mediaId: 'm1', upload: { url: BUCKET, fields: { key: 'uploads/m1', 'Content-Type': 'image/webp', tagging: '<Tagging/>' } } }
const READY: MediaWire = { id: 'm1', kind: 'post', mime: 'image/webp', width: 40, height: 30, bytes: 2048 }

const IMAGE: ProcessedImage = { blob: new Blob([new Uint8Array(2048)], { type: 'image/webp' }), mime: 'image/webp', width: 40, height: 30 }

/** The bucket's CORS (infra/s3): a browser sends a preflight because the upload reports progress. */
const cors = (request: Request) => ({
  'Access-Control-Allow-Origin': request.headers.get('Origin') ?? '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': '*',
})

let queryClient: QueryClient
let layer: DataLayer
/** What reached the app routes and the bucket, in order. */
let calls: string[]
let ticketBody: unknown
let bucketFields: [string, string][]
let completeStatuses: Array<() => Response>
/** Ids the browser asked the server to discard. */
let discarded: string[]

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient, demoEnabled: false, uploadRetryMs: 1 })
  calls = []
  ticketBody = undefined
  bucketFields = []
  completeStatuses = [() => data(READY)]
  discarded = []
  server.use(
    ...sessionHandlers(),
    http.post('*/api/data/media/uploads', async ({ request }) => {
      calls.push('ticket')
      ticketBody = await request.json()
      return data(TICKET)
    }),
    http.options(BUCKET, ({ request }) => new HttpResponse(null, { status: 204, headers: cors(request) })),
    http.post(BUCKET, async ({ request }) => {
      calls.push('bucket')
      // Read as text: undici's formData() cannot parse a body that jsdom's FormData built. Each part is `name="..."`, a blank line, the value.
      const text = await request.text()
      bucketFields = [...text.matchAll(/name="([^"]+)"(?:; filename="[^"]*")?\r\n(?:[^\r\n]+\r\n)*\r\n([^\r]*)/g)].map(([, name, value]) => [name!, name === 'file' ? 'file' : value!])
      return new HttpResponse(null, { status: 204, headers: cors(request) })
    }),
    http.delete('*/api/data/media/:id', ({ params }) => (discarded.push(String(params.id)), data({ ok: true }))),
    http.post('*/api/data/media/:id/complete', () => {
      calls.push('complete')
      const next = completeStatuses.length > 1 ? completeStatuses.shift()! : completeStatuses[0]!
      return next()
    }),
  )
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  processImage.mockReset()
})

const upload = (onProgress: (f: number) => void = () => {}, signal?: AbortSignal) => layer.media.upload(IMAGE, 'post', onProgress, signal)
const failureOf = async (promise: Promise<unknown>) => (await promise.then(() => undefined, (error: unknown) => error)) as DataError

describe('media.upload', () => {
  it('asks for a ticket, sends the fields then the file to the bucket, then completes; progress runs from 0 to 1', async () => {
    const progress: number[] = []
    const result = await upload((f) => progress.push(f))
    expect(result).toEqual(READY)
    expect(ticketBody).toEqual({ kind: 'post', mime: 'image/webp', bytes: 2048, width: 40, height: 30 })
    expect(calls).toEqual(['ticket', 'bucket', 'complete'])
    // The policy's fields in the ticket's order, and `file` is the last part.
    expect(bucketFields).toEqual([['key', 'uploads/m1'], ['Content-Type', 'image/webp'], ['tagging', '<Tagging/>'], ['file', 'file']])
    expect(progress[0]).toBe(0)
    expect(progress.at(-1)).toBe(1)
    expect(progress.every((f) => f >= 0 && f <= 1)).toBe(true)
    expect([...progress].sort((a, b) => a - b)).toEqual(progress)
  })

  it('takes a message image: the ticket asks for kind "message"', async () => {
    const result = await layer.media.upload(IMAGE, 'message', () => {})
    expect(result).toEqual(READY)
    expect(ticketBody).toMatchObject({ kind: 'message' })
    processImage.mockResolvedValue(IMAGE)
    await layer.media.process(new Blob(['x']), 'message')
    expect(processImage).toHaveBeenCalledWith(expect.anything(), 'message', undefined)
  })

  it('rejects upload_failed when the bucket refuses (403) and never calls complete', async () => {
    server.use(http.post(BUCKET, ({ request }) => new HttpResponse('<Error/>', { status: 403, headers: cors(request) })))
    const error = await failureOf(upload())
    expect(error).toBeInstanceOf(DataError)
    expect(error).toMatchObject({ code: 'server', reason: 'upload_failed' })
    expect(calls).toEqual(['ticket'])
  })

  it('rejects upload_failed when the bucket cannot be reached', async () => {
    server.use(http.post(BUCKET, () => HttpResponse.error()))
    expect(await failureOf(upload())).toMatchObject({ reason: 'upload_failed' })
    expect(calls).toEqual(['ticket'])
  })

  it('rejects offline, with no request, when the browser is offline', async () => {
    onlineManager.setOnline(false)
    expect(await failureOf(upload())).toMatchObject({ code: 'offline' })
    expect(calls).toEqual([])
  })

  it.each([
    ['quota_exceeded', 409, 'conflict'],
    ['uploads_paused', 409, 'conflict'],
    ['media_invalid', 400, 'invalid_input'],
  ])('passes the ticket refusal %s through and sends nothing to the bucket', async (reason, status, code) => {
    server.use(http.post('*/api/data/media/uploads', () => failure(status, code, reason)))
    expect(await failureOf(upload())).toMatchObject({ reason })
    expect(calls).toEqual([])
  })

  it('tries complete again after a media_invalid (not arrived yet) and after a retryable conflict', async () => {
    completeStatuses = [() => failure(400, 'invalid_input', 'media_invalid'), () => failure(409, 'conflict'), () => data(READY)]
    expect(await upload()).toEqual(READY)
    expect(calls).toEqual(['ticket', 'bucket', 'complete', 'complete', 'complete'])
  })

  it('gives upload_failed when the image never arrives: 3 tries and one more look that is not a refusal', async () => {
    completeStatuses = [() => failure(400, 'invalid_input', 'media_invalid')]
    expect(await failureOf(upload())).toMatchObject({ reason: 'upload_failed' })
    expect(calls.filter((c) => c === 'complete')).toHaveLength(4)
  })

  it('a refusal (media_invalid, then not_found because the row is gone) is media_invalid, not a retry loop', async () => {
    completeStatuses = [() => failure(400, 'invalid_input', 'media_invalid'), () => failure(404, 'not_found')]
    expect(await failureOf(upload())).toMatchObject({ code: 'invalid', reason: 'media_invalid' })
    expect(calls.filter((c) => c === 'complete')).toHaveLength(2)
    expect(discarded).toEqual([]) // the row is already gone
  })

  it('a refusal on the last try is told from "never arrived" by one more call: not_found there is media_invalid', async () => {
    completeStatuses = [
      () => failure(400, 'invalid_input', 'media_invalid'),
      () => failure(400, 'invalid_input', 'media_invalid'),
      () => failure(400, 'invalid_input', 'media_invalid'),
      () => failure(404, 'not_found'),
    ]
    expect(await failureOf(upload())).toMatchObject({ code: 'invalid', reason: 'media_invalid' })
    expect(calls.filter((c) => c === 'complete')).toHaveLength(4)
  })

  it('does not retry other complete errors', async () => {
    completeStatuses = [() => failure(404, 'not_found')]
    expect(await failureOf(upload())).toMatchObject({ code: 'not_found' })
    expect(calls.filter((c) => c === 'complete')).toHaveLength(1)
  })

  it('stops with the signal: rejects AbortError, completes nothing', async () => {
    server.use(
      http.post(BUCKET, async ({ request }) => {
        calls.push('bucket')
        await delay(200)
        return new HttpResponse(null, { status: 204, headers: cors(request) })
      }),
    )
    const controller = new AbortController()
    const pending = failureOf(upload(() => {}, controller.signal))
    await vi.waitFor(() => expect(calls).toContain('bucket'))
    controller.abort()
    expect(await pending).toMatchObject({ name: 'AbortError' })
    expect(calls).not.toContain('complete')
  })

  it('discards the pending row when the bucket refuses, and refreshes the usage', async () => {
    server.use(http.post(BUCKET, ({ request }) => new HttpResponse('<Error/>', { status: 403, headers: cors(request) })))
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    expect(await failureOf(upload())).toMatchObject({ reason: 'upload_failed' })
    await vi.waitFor(() => expect(discarded).toEqual(['m1']))
    expect(spy).toHaveBeenCalledWith({ queryKey: ['mediaUsage'] })
    expect(spy).toHaveBeenCalledWith({ queryKey: ['mediaCohort'] })
  })

  it('a failing discard does not change the error of a stopped upload', async () => {
    server.use(
      http.post(BUCKET, async ({ request }) => {
        calls.push('bucket')
        await delay(200)
        return new HttpResponse(null, { status: 204, headers: cors(request) })
      }),
      http.delete('*/api/data/media/:id', () => failure(500, 'server_error')),
    )
    const controller = new AbortController()
    const pending = failureOf(upload(() => {}, controller.signal))
    await vi.waitFor(() => expect(calls).toContain('bucket'))
    controller.abort()
    expect(await pending).toMatchObject({ name: 'AbortError' })
  })

  it('discards the pending row when the upload is stopped', async () => {
    server.use(
      http.post(BUCKET, async ({ request }) => {
        calls.push('bucket')
        await delay(200)
        return new HttpResponse(null, { status: 204, headers: cors(request) })
      }),
    )
    const controller = new AbortController()
    const pending = failureOf(upload(() => {}, controller.signal))
    await vi.waitFor(() => expect(calls).toContain('bucket'))
    controller.abort()
    expect(await pending).toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(discarded).toEqual(['m1']))
  })

  it('an abort while complete is running ends in AbortError and discards the image that became ready', async () => {
    const controller = new AbortController()
    server.use(
      http.post('*/api/data/media/:id/complete', async () => {
        calls.push('complete')
        await delay(100)
        controller.abort()
        return data(READY)
      }),
    )
    expect(await failureOf(upload(() => {}, controller.signal))).toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(discarded).toEqual(['m1']))
  })

  it('does not discard after a refusal of the complete call (the row is gone), nor after a ticket refusal', async () => {
    completeStatuses = [() => failure(400, 'invalid_input', 'media_invalid'), () => failure(404, 'not_found')]
    await failureOf(upload())
    server.use(http.post('*/api/data/media/uploads', () => failure(409, 'conflict', 'quota_exceeded')))
    await failureOf(upload())
    expect(discarded).toEqual([])
  })

  it('discards after other complete failures (the row may still be pending)', async () => {
    completeStatuses = [() => failure(500, 'server_error')]
    await failureOf(upload())
    await vi.waitFor(() => expect(discarded).toEqual(['m1']))
  })

  it('refuses a ticket whose upload URL is not https (http only for localhost and 127.0.0.1)', async () => {
    const ticket = (url: string) => ({ ...TICKET, upload: { ...TICKET.upload, url } })
    for (const url of ['http://evil.test/', 'javascript:alert(1)', 'ftp://bucket.test/', 'not a url', '//bucket.test/']) {
      expect(uploadTicketSchema.safeParse(ticket(url)).success, url).toBe(false)
    }
    for (const url of ['https://bucket.test/', 'https://b.s3.eu-north-1.amazonaws.com/', 'http://localhost:9000/b', 'http://127.0.0.1:9000/b']) {
      expect(uploadTicketSchema.safeParse(ticket(url)).success, url).toBe(true)
    }
    server.use(http.post('*/api/data/media/uploads', () => data(ticket('http://evil.test/'))))
    expect(await failureOf(upload())).toMatchObject({ code: 'server' })
    expect(calls).not.toContain('bucket')
  })

  it('accepts exactly this server\'s upload URL of the database store, and no other relative URL', () => {
    const ticket = (url: string) => ({ ...TICKET, upload: { ...TICKET.upload, url } })
    const own = '/api/data/media/blob/uploads/01J-abc?mime=image%2Fwebp&max=1572864&exp=1790000000&sig=Zm9v-_9'
    expect(uploadTicketSchema.parse(ticket(own)).upload.url).toBe(own)
    for (const url of [
      '/api/data/media/blob/media/abc?mime=x&max=1&exp=1&sig=x',
      '/api/data/media/blob/uploads/abc/def?sig=x',
      '/api/data/media/blob/uploads/abc',
      '/api/data/media/blob/uploads/abc?x=<script>',
      '/api/data/media/uploads',
      '/api/data/media/blob/uploads/../../auth?sig=x',
      '//evil.test/api/data/media/blob/uploads/abc?sig=x',
      'api/data/media/blob/uploads/abc?sig=x',
    ]) {
      expect(uploadTicketSchema.safeParse(ticket(url)).success, url).toBe(false)
    }
  })

  it('posts to a relative ticket URL on this server (the database store) and completes', async () => {
    const own = '/api/data/media/blob/uploads/m1?mime=image%2Fwebp&max=1572864&exp=1790000000&sig=abc'
    let reached = ''
    server.use(
      http.post('*/api/data/media/uploads', () => (calls.push('ticket'), data({ ...TICKET, upload: { ...TICKET.upload, url: own } }))),
      http.post('*/api/data/media/blob/uploads/m1', ({ request }) => {
        calls.push('blob')
        reached = new URL(request.url).search
        return new HttpResponse(null, { status: 204 })
      }),
    )
    expect(await upload()).toEqual(READY)
    expect(calls).toEqual(['ticket', 'blob', 'complete'])
    expect(reached).toBe('?mime=image%2Fwebp&max=1572864&exp=1790000000&sig=abc')
  })

  it('refreshes the usage after a completed upload', async () => {
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    await upload()
    expect(spy).toHaveBeenCalledWith({ queryKey: ['mediaUsage'] })
    expect(spy).toHaveBeenCalledWith({ queryKey: ['mediaCohort'] }) // the admin's cohort total changes with it
  })
})

describe('mediaExists in a browser', () => {
  const answering = (response: object) => mediaExists((async () => response) as unknown as typeof fetch)
  it('an unfollowed redirect (opaqueredirect, status 0) means the image is there', async () => {
    expect(await answering({ type: 'opaqueredirect', status: 0, ok: false })('x')).toBe(true)
  })
  it('404 means gone; 401 and 500 say nothing', async () => {
    expect(await answering({ type: 'basic', status: 404, ok: false })('x')).toBe(false)
    expect(await answering({ type: 'basic', status: 401, ok: false })('x')).toBeUndefined()
    expect(await answering({ type: 'basic', status: 500, ok: false })('x')).toBeUndefined()
  })
})

describe('media.process, urlFor, remove, usage', () => {
  it('process hands the file, kind and crop to the device pipeline', async () => {
    processImage.mockResolvedValue(IMAGE)
    const file = new File(['x'], 'a.png')
    expect(await layer.media.process(file, 'avatar', { x: 1, y: 2, size: 3 })).toBe(IMAGE)
    expect(processImage).toHaveBeenCalledWith(file, 'avatar', { x: 1, y: 2, size: 3 })
  })

  it('urlFor builds the redirecting read URL without a request', () => {
    expect(layer.media.urlFor('x')).toBe('/api/data/media/x')
    expect(layer.media.urlFor('x', 'thumb')).toBe('/api/data/media/x?v=thumb')
    expect(layer.media.urlFor('a/b')).toBe('/api/data/media/a%2Fb')
    expect(calls).toEqual([])
  })

  it('remove sends DELETE, treats a missing image as removed and passes other errors on', async () => {
    const seen: string[] = []
    server.use(http.delete('*/api/data/media/:id', ({ params }) => (seen.push(String(params.id)), data({ ok: true }))))
    await layer.media.remove('m1')
    expect(seen).toEqual(['m1'])
    server.use(http.delete('*/api/data/media/:id', () => failure(404, 'not_found')))
    await expect(layer.media.remove('m1')).resolves.toBeUndefined()
    server.use(http.delete('*/api/data/media/:id', () => failure(409, 'conflict')))
    await expect(layer.media.remove('m1')).rejects.toMatchObject({ code: 'conflict' })
  })

  it('usage reads GET /media/usage', async () => {
    server.use(http.get('*/api/data/media/usage', () => data({ usedBytes: 100, quota: 41943040 })))
    expect(await layer.media.usage()).toEqual({ usedBytes: 100, quota: 41943040 })
  })
})
