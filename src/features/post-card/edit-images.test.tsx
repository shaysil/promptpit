// The edit dialog and the images it uploads (PLAN IM.17): what a close does to uploads that are not on the post yet.
// The device pipeline and the bucket are faked at `data.media`; the session and post routes are the mock server.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaWire } from '@shared/data-api.ts'
import { createHttpDataLayer, DataProvider, type DataLayer } from '@/data'
import { PATHS, data, failure, post, server, sessionHandlers } from '@/data/http/test-server'
import type { MediaRepo } from '@/data'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { EditPostDialog } from './EditPostDialog'

type FakeMedia = { [K in keyof MediaRepo]: MediaRepo[K] & ReturnType<typeof vi.fn> }

const stored = (mediaId: string) => ({ mediaId, width: 80, height: 60, mime: 'image/webp', thumbReady: true })
const wire = (id: string): MediaWire => ({ id, kind: 'post', mime: 'image/webp', width: 100, height: 80, bytes: 10 })
let media: FakeMedia
let release: (() => void) | undefined

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  release = undefined
  media = {
    process: vi.fn(async () => ({ blob: new Blob(['x'], { type: 'image/webp' }), mime: 'image/webp', width: 100, height: 80 })),
    upload: vi.fn(async (_i: unknown, _k: unknown, onProgress: (f: number) => void) => (onProgress(1), wire('new1'))),
    remove: vi.fn(async () => undefined),
    urlFor: vi.fn((id: string) => `https://img.test/${id}`),
    usage: vi.fn(async () => ({ usedBytes: 0, quota: 1 })),
  } as FakeMedia
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.post}`, () =>
      data({ ...post('p1', { type: 'image', caption: 'Words', images: [stored('m1')] } as never), latestLiker: {} } as never),
    ),
  )
})
afterEach(() => {
  server.resetHandlers()
  onlineManager.setOnline(true)
})

function open() {
  const queryClient = new QueryClient()
  const base = createHttpDataLayer({ queryClient })
  const layer: DataLayer = { ...base, media }
  const onClose = vi.fn()
  const shown = render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <EditPostDialog overlay={{ view: 'edit', postId: 'p1' }} onClose={onClose} />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return { ...shown, onClose }
}

async function addOne() {
  const dialog = await screen.findByRole('dialog', { name: en.post.edit })
  await waitFor(() => expect(within(dialog).getAllByRole('listitem')).toHaveLength(1))
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
  await userEvent.setup({ applyAccept: false }).upload(input, new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
  await waitFor(() => expect(within(dialog).getAllByRole('listitem')).toHaveLength(2))
  await waitFor(() => expect(media.upload).toHaveBeenCalledTimes(1))
  const save = within(dialog).getByRole('button', { name: en.common.save })
  await waitFor(() => expect(save).toBeEnabled())
  return { dialog, save }
}

describe('images uploaded while editing', () => {
  it('deletes them when the dialog closes without a save', async () => {
    const view = open()
    await addOne()
    view.unmount()
    expect(media.remove).toHaveBeenCalledTimes(1)
    expect(media.remove).toHaveBeenCalledWith('new1')
  })

  it('keeps them when the dialog is closed (Back) while the save is still on its way and then succeeds', async () => {
    server.use(
      http.patch(`*${PATHS.post}`, async () => {
        await new Promise<void>((resolve) => (release = resolve))
        return data(post('p1', { type: 'image', caption: 'Words', images: [stored('m1'), stored('new1')] } as never) as never)
      }),
    )
    const view = open()
    const { save } = await addOne()
    await userEvent.click(save)
    await waitFor(() => expect(release).toBeDefined())
    view.unmount()
    release!()
    // The save finished: the images are on the post, so nothing is deleted.
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(media.remove).not.toHaveBeenCalled()
  })

  it('deletes them when the save that was on its way fails', async () => {
    server.use(
      http.patch(`*${PATHS.post}`, async () => {
        await new Promise<void>((resolve) => (release = resolve))
        return failure(500, 'server')
      }),
    )
    const view = open()
    const { save } = await addOne()
    await userEvent.click(save)
    await waitFor(() => expect(release).toBeDefined())
    view.unmount()
    expect(media.remove).not.toHaveBeenCalled() // not before the answer
    release!()
    await waitFor(() => expect(media.remove).toHaveBeenCalledWith('new1'))
  })

  it('keeps them after a save that closed the dialog itself', async () => {
    server.use(
      http.patch(`*${PATHS.post}`, () =>
        HttpResponse.json({ data: post('p1', { type: 'image', caption: 'Words', images: [stored('m1'), stored('new1')] } as never) }),
      ),
    )
    const view = open()
    const { save } = await addOne()
    await userEvent.click(save)
    await waitFor(() => expect(view.onClose).toHaveBeenCalled())
    view.unmount()
    expect(media.remove).not.toHaveBeenCalled()
  })
})

