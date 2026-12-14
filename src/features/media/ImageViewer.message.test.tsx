// The image viewer on a chat message (PLAN RC.15, RC-spec §4): `?view=image&msg=<id>` in a thread's route.
import { screen } from '@testing-library/react'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CHAT_ROUTES, type MessageWire } from '@shared/chat-api.ts'
import { createHttpDataLayer } from '@/data'
import { data, failure, PATHS, server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import { mountWith, OMAR, wireMessage } from '@/test/thread-test-kit'
import { ImageViewer } from './ImageViewer'

let messages: MessageWire[]
let status = 200

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  status = 200
  messages = []
  server.use(
    ...sessionHandlers(),
    http.get(`*${CHAT_ROUTES.messages('c1')}`, () => (status === 200 ? data({ items: messages, hasMore: false } as never) : failure(status, status === 404 ? 'not_found' : 'server'))),
    http.get(`*${PATHS.user}`, () => data(OMAR as never)),
  )
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
})

const view = (messageId: string, index = 0) =>
  mountWith(<ImageViewer overlay={{ view: 'image', messageId, index }} onClose={() => {}} />, '/messages/c1', '/messages/:conversationId', (queryClient) => createHttpDataLayer({ queryClient }))
const pictures = [
  { mediaId: 'a', width: 40, height: 30, mime: 'image/webp' as const },
  { mediaId: 'b', width: 40, height: 30, mime: 'image/webp' as const },
]

describe('the viewer on a chat message', () => {
  it("shows the message's images, named for their author, starting at the one asked for", async () => {
    messages = [wireMessage({ id: 'm001', images: pictures })]
    view('m001', 1)
    expect(await screen.findByAltText('Image 2 of 2, by Omar Haddad')).toBeInTheDocument()
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
  })

  it('finds the conversation from the overlay when the page is not the thread (a dock window, RC.19)', async () => {
    messages = [wireMessage({ id: 'm001', images: pictures })]
    mountWith(<ImageViewer overlay={{ view: 'image', messageId: 'm001', conversationId: 'c1', index: 0 }} onClose={() => {}} />, '/people', '/people', (queryClient) => createHttpDataLayer({ queryClient }))
    expect(await screen.findByAltText('Image 1 of 2, by Omar Haddad')).toBeInTheDocument()
  })

  it('says it is unavailable for a message that is not there', async () => {
    messages = [wireMessage({ id: 'm001', images: pictures })]
    view('nope')
    expect(await screen.findByRole('alert')).toHaveTextContent('This image is not available.')
  })

  it('says it is unavailable for a deleted message, whose images are gone', async () => {
    messages = [wireMessage({ id: 'm001', body: undefined, images: [], deletedAt: new Date().toISOString() })]
    view('m001')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('says it is unavailable for a conversation the person is not in', async () => {
    status = 404
    view('m001')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
