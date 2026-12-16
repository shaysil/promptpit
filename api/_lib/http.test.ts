import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { DataError } from '../../shared/domain/errors.ts'
import { apiError, handle, InvalidInputError, json, parseBody, parseOptionalBody, parseQuery, sameOrigin } from './http.ts'

const post = (body: string | null, headers: Record<string, string> = {}) =>
  new Request('http://app.test/api/data/x', { method: 'POST', body, headers })

describe('json', () => {
  it('wraps data and defaults to 200 with no Cache-Control', async () => {
    const res = json({ a: 1 })
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('application/json')
    expect(res.headers.get('Cache-Control')).toBeNull()
    expect(await res.json()).toEqual({ data: { a: 1 } })
  })

  it('sets Cache-Control for each option', () => {
    expect(json(1, { sMaxAge: 600, swr: 86400 }).headers.get('Cache-Control')).toBe(
      'public, s-maxage=600, stale-while-revalidate=86400',
    )
    expect(json(1, { sMaxAge: 600 }).headers.get('Cache-Control')).toBe('public, s-maxage=600')
    expect(json(1, { maxAge: 600 }).headers.get('Cache-Control')).toBe('private, max-age=600')
    expect(json(1, { noStore: true }).headers.get('Cache-Control')).toBe('no-store')
  })

  it('passes the status through', () => {
    expect(json({}, { status: 201 }).status).toBe(201)
  })
})

describe('apiError', () => {
  it('has the { error: { code, message } } body, plus reason when given', async () => {
    const plain = apiError('not_found', 'Nope', 404)
    expect(plain.status).toBe(404)
    expect(await plain.json()).toEqual({ error: { code: 'not_found', message: 'Nope' } })
    const withReason = apiError('forbidden', 'No', 403, 'bad_origin')
    expect(await withReason.json()).toEqual({ error: { code: 'forbidden', message: 'No', reason: 'bad_origin' } })
  })
})

describe('handle', () => {
  it('passes a response through', async () => {
    const res = await handle(async () => json(1))(post(null))
    expect(res.status).toBe(200)
  })

  it('maps a DataError with its reason', async () => {
    const res = await handle(async () => {
      throw new DataError('forbidden', 'x', 'bad_origin')
    })(post(null))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: { code: 'forbidden', message: 'x', reason: 'bad_origin' } })
  })

  it.each([
    ['not_found', 404],
    ['invalid', 400],
    ['conflict', 409],
    ['unauthenticated', 401],
    ['rate_limited', 429],
  ] as const)('maps DataError %s to %i', async (code, status) => {
    const res = await handle(async () => {
      throw new DataError(code)
    })(post(null))
    expect(res.status).toBe(status)
  })

  it('maps InvalidInputError to 400 invalid_input', async () => {
    const res = await handle(async () => {
      throw new InvalidInputError('bad')
    })(post(null))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: { code: 'invalid_input', message: 'bad' } })
  })

  it('hides an unknown error behind a 500 and logs only its name', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await handle(async () => {
      throw new Error('select * from "user" where password = $1')
    })(post(null))
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain('select')
    expect(JSON.parse(text)).toEqual({ error: { code: 'server_error', message: 'Something went wrong' } })
    expect(JSON.stringify(log.mock.calls)).not.toContain('select')
    expect(JSON.stringify(log.mock.calls)).toContain('Error')
    log.mockRestore()
  })

  it('hides the message of a server-class DataError', async () => {
    const res = await handle(async () => {
      throw new DataError('server', 'relation "x" does not exist')
    })(post(null))
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('relation')
  })
})

describe('parseBody', () => {
  const schema = z.object({ n: z.number() })

  it('parses a valid body', async () => {
    expect(await parseBody(post('{"n":1}'), schema)).toEqual({ n: 1 })
  })

  it('rejects non-JSON, an empty body and a schema mismatch', async () => {
    await expect(parseBody(post('nope'), schema)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(parseBody(post(null), schema)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(parseBody(post('{"n":"x"}'), schema)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('rejects a 300 KB body, by content-length and while streaming', async () => {
    const big = JSON.stringify({ n: 1, pad: 'x'.repeat(300_000) })
    await expect(parseBody(post(big), schema)).rejects.toBeInstanceOf(InvalidInputError)
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big))
        controller.close()
      },
    })
    const streamed = new Request('http://app.test/x', { method: 'POST', body: stream, duplex: 'half' } as RequestInit)
    await expect(parseBody(streamed, schema)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('honours a custom limit', async () => {
    await expect(parseBody(post('{"n":1}'), schema, 3)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('does not echo the input in the error message', async () => {
    await expect(parseBody(post('{"n":"hunter2"}'), schema)).rejects.toThrow(/^(?!.*hunter2)/)
  })
})

describe('parseOptionalBody', () => {
  const schema = z.strictObject({ n: z.number().optional() })
  it('reads no body and a blank body as the fallback, and a JSON body as itself', async () => {
    expect(await parseOptionalBody(post(null), schema, {})).toEqual({})
    expect(await parseOptionalBody(post('  '), schema, {})).toEqual({})
    expect(await parseOptionalBody(post('{"n":2}'), schema, {})).toEqual({ n: 2 })
  })
  it('still refuses non-JSON, a schema mismatch and a body over the limit', async () => {
    await expect(parseOptionalBody(post('nope'), schema, {})).rejects.toBeInstanceOf(InvalidInputError)
    await expect(parseOptionalBody(post('{"x":1}'), schema, {})).rejects.toBeInstanceOf(InvalidInputError)
    await expect(parseOptionalBody(post('{"n":1}'), schema, {}, 3)).rejects.toBeInstanceOf(InvalidInputError)
  })
})

describe('parseQuery', () => {
  const schema = z.object({ q: z.string().min(1), n: z.coerce.number().optional() })

  it('parses and coerces', () => {
    expect(parseQuery(new Request('http://app.test/x?q=a&n=2'), schema)).toEqual({ q: 'a', n: 2 })
  })

  it('throws InvalidInputError on a mismatch', () => {
    expect(() => parseQuery(new Request('http://app.test/x'), schema)).toThrow(InvalidInputError)
  })

  it('ignores the router rewrite parameter even for a strict schema', () => {
    const strict = z.strictObject({ q: z.string() })
    expect(parseQuery(new Request('http://app.test/api/data?__path=posts&q=a'), strict)).toEqual({ q: 'a' })
  })
})

describe('sameOrigin', () => {
  const req = (origin?: string) =>
    new Request('https://app.test/api/data/x', { method: 'POST', headers: origin ? { origin } : {} })

  it('accepts the request origin and allowed origins, nothing else', () => {
    expect(sameOrigin(req('https://app.test'), [])).toBe(true)
    expect(sameOrigin(req('https://other.test'), ['https://other.test/'])).toBe(true)
    expect(sameOrigin(req('https://evil.test'), ['https://other.test'])).toBe(false)
    expect(sameOrigin(req('http://app.test'), [])).toBe(false)
    expect(sameOrigin(req(), ['https://app.test'])).toBe(false)
    expect(sameOrigin(req('null'), [''])).toBe(false)
  })
})

describe('json with a bodiless status', () => {
  it.each([204, 304])('sends a null body for %i instead of throwing', async (status) => {
    const res = json({ a: 1 }, { status })
    expect(res.status).toBe(status)
    expect(await res.text()).toBe('')
  })
})
